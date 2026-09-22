const mongoose = require('mongoose');
const Conversation = require('../models/Conversation');
const Message = require('../models/Message');
const ChatReport = require('../models/ChatReport');
const ChatAttachment = require('../models/ChatAttachment');
const asyncErrorHandler = require('../middlewares/asyncErrorHandler');
const ErrorHandler = require('../utils/errorHandler');
const { publishMessage, publishMessageUpdate, publishReceipt, publishTyping } = require('../realtime/chatEvents');
const { notifyOnNewMessage } = require('../utils/chatNotify');
const { fetchLinkPreview } = require('../utils/linkPreview');
const store = require('../config/chatAttachmentStore');
const {
    validateUpload,
    enforceSizeCap,
    sanitizeFilename,
    probeDimensions,
} = require('../utils/chatAttachmentValidation');

// F9 real-time chat — the customer<->shared-Support live-chat controller. Implements
// the FROZEN api contract (docs/F9-chat-api-contract.md) verbatim. Mirrors
// supportController's discipline: `str()` input coercion, owner-scoped queries with
// NO existence leak (foreign/missing/invalid id -> 404, never 403/400 on a lookup),
// the `{ success, ... }` envelope, and ErrorHandler/asyncErrorHandler usage.
//
// Serialization is fixed by the frozen schema: Conversation.serialize(viewerId) and
// Message.serialize() are used verbatim — the canonical Message.serialize() is the one
// shape both REST and the SSE `message` frame emit (byte-identical). The shared-Support
// party has user:null, so admin responses overwrite the top-level unreadCount via
// serializeForSupport (api §9-C). Per-message publishes are post-commit hints (never
// gates) and route through realtime/chatEvents.js, the one place channel strings live.
//
// P1-A (attachments) is layered additively (api §P1-A): two upload handlers + one
// IDOR-gated serve handler, plus the send handlers gain an optional `attachments:[id]`
// body. The backing store is hidden behind the swappable config/chatAttachmentStore.js
// adapter (GridFS); this controller touches ONLY that adapter + the ChatAttachment model.

// Coerce ONLY genuine strings; arrays/objects become '' (injection guard) — exactly
// supportController.str so body fields cannot smuggle query operators.
const str = (v) => (typeof v === 'string' ? v.trim() : '');

const MAX_BODY_LEN = 5000;        // schema cap (differs from the ticket 2000 cap — api §9-D)
const MAX_DETAILS_LEN = 2000;     // ChatReport.details cap (api §3.8)
const MAX_SUBJECT_LEN = 150;      // Conversation.subject cap
const MAX_ATTACHMENTS = 10;       // per-message attachment cap (api §P1-A.3; schema §3B backstop)
const REPLY_PREVIEW_LEN = 160;    // P1-C quote-reply denormalized body-snippet cap
// P2 edit window: a sent message is editable only for a short period (audit guardrail —
// editing support transcripts long after the fact can hide evidence; schema keeps only the
// `editedAt` marker, NOT an unbounded edit history, so we bound WHEN instead).
const EDIT_WINDOW_MS = (parseInt(process.env.CHAT_EDIT_WINDOW_MIN, 10) || 15) * 60 * 1000;
const MSG_SEARCH_DEFAULT_LIMIT = 20;
const MSG_SEARCH_MAX_LIMIT = 50;

const CONV_STATUSES = ['open', 'closed'];
const REPORT_REASONS = ['spam', 'abuse', 'harassment', 'other'];
// P2 reactions allowlist (the common six). A reaction is a constrained signal, NOT free
// text — anything off this list is a 400 (keeps the embedded array tidy and storage-safe).
const REACTION_EMOJIS = ['👍', '❤️', '😂', '😮', '😢', '🙏'];

const MSG_DEFAULT_LIMIT = 30;     // message history (api §2)
const MSG_MAX_LIMIT = 50;
const CONV_DEFAULT_LIMIT = 20;    // conversation list / inbox (api §2)
const CONV_MAX_LIMIT = 50;

// ----------------------------------------------------------------------------
// Helpers
// ----------------------------------------------------------------------------

// Support-side serialize: serialize(null) (the shared-Support party has user:null and
// can never match the viewer), then overwrite the top-level unreadCount with the
// support participant's count (api §9-C). No change to the frozen serialize(); the key
// stays `unreadCount`.
// `viewerUserId` is the admin's User id (P2 admin pin/archive): serialize() computes the
// per-viewer `pinned`/`archived` flags against it (the admin manages the inbox per their own
// account). The admin is NOT a chat participant, so serialize()'s participant-derived
// unreadCount is 0 and `muted` is false — we then overwrite unreadCount with the SUPPORT
// party's count (api §9-C). Passing null (the prior default) keeps the flags false.
const serializeForSupport = (conv, viewerUserId = null) => {
    const out = conv.serialize(viewerUserId);
    const support = conv.participants.find((p) => p.role === 'support');
    out.unreadCount = support ? support.unreadCount : 0;
    return out;
};

// Opaque conversation-list cursor: base64 of { lastMessageAt-as-epoch | null, id }.
// Sort is { lastMessageAt: -1, _id: -1 } (api §2); the cursor encodes the last row.
const encodeCursor = (lastMessageAt, id) =>
    Buffer.from(JSON.stringify({
        t: lastMessageAt ? new Date(lastMessageAt).getTime() : null,
        id: id.toString(),
    })).toString('base64');

const decodeCursor = (raw) => {
    try {
        const obj = JSON.parse(Buffer.from(raw, 'base64').toString('utf8'));
        if (!obj || typeof obj.id !== 'string' || !mongoose.isValidObjectId(obj.id)) return null;
        return { t: obj.t === null || obj.t === undefined ? null : new Date(obj.t), id: obj.id };
    } catch (_) {
        return null; // malformed cursor -> treat as first page (lists are self-healing)
    }
};

// Shared conversation-list / inbox query (customer scope or admin inbox). Applies the
// optional status filter, text search, and the opaque keyset cursor over the
// { lastMessageAt: -1, _id: -1 } sort. Throws 400 on an invalid status (caught by
// asyncErrorHandler -> error middleware).
async function queryConversationList(req, baseFilter) {
    let limit = Number(req.query.limit) || CONV_DEFAULT_LIMIT;
    if (!Number.isFinite(limit) || limit < 1) limit = CONV_DEFAULT_LIMIT;
    if (limit > CONV_MAX_LIMIT) limit = CONV_MAX_LIMIT; // clamp, don't reject

    const filter = { ...baseFilter };

    if (req.query.status !== undefined && req.query.status !== '') {
        const status = str(req.query.status);
        if (!CONV_STATUSES.includes(status)) {
            throw new ErrorHandler('Invalid status filter', 400);
        }
        filter.status = status;
    }

    const search = str(req.query.search);
    if (search) filter.$text = { $search: search };

    if (req.query.cursor) {
        const c = decodeCursor(str(req.query.cursor));
        if (c) {
            if (c.t === null) {
                // Past the activity-bearing rows: only null-lastMessageAt rows remain,
                // tie-broken by _id desc.
                filter.lastMessageAt = null;
                filter._id = { $lt: c.id };
            } else {
                filter.$or = [
                    { lastMessageAt: { $lt: c.t } },
                    { lastMessageAt: c.t, _id: { $lt: c.id } },
                ];
            }
        }
    }

    const rows = await Conversation.find(filter)
        .sort({ lastMessageAt: -1, _id: -1 })
        .limit(limit + 1);

    const hasMore = rows.length > limit;
    const items = hasMore ? rows.slice(0, limit) : rows;
    const last = items[items.length - 1];
    const nextCursor = hasMore && last ? encodeCursor(last.lastMessageAt, last._id) : null;
    return { items, hasMore, nextCursor };
}

// Shared message-history query (newest-first, _id cursor). viewerId scopes the
// deletedFor exclusion (internal; never serialized). Throws 400 on a bad cursor.
async function queryMessageHistory(req, conversationId, viewerId) {
    let limit = Number(req.query.limit) || MSG_DEFAULT_LIMIT;
    if (!Number.isFinite(limit) || limit < 1) limit = MSG_DEFAULT_LIMIT;
    if (limit > MSG_MAX_LIMIT) limit = MSG_MAX_LIMIT; // clamp, don't reject

    const filter = { conversation: conversationId, deletedFor: { $ne: viewerId } };

    if (req.query.cursor !== undefined && req.query.cursor !== '') {
        const cursor = str(req.query.cursor);
        if (!mongoose.isValidObjectId(cursor)) {
            // A bad id in a QUERY field is 400 (the no-leak 404 rule is for the :id
            // resource lookup only — api §7).
            throw new ErrorHandler('Invalid cursor', 400);
        }
        filter._id = { $lt: cursor };
    }

    const rows = await Message.find(filter)
        .sort({ _id: -1 })
        .limit(limit + 1);

    const hasMore = rows.length > limit;
    const items = hasMore ? rows.slice(0, limit) : rows;
    // newest-first list -> the oldest row is the last element; its _id is the cursor
    // to load older messages.
    const oldest = items[items.length - 1];
    const nextCursor = hasMore && oldest ? oldest._id.toString() : null;
    return { items, hasMore, nextCursor };
}

// Build the immutable embedded PUBLIC SNAPSHOT for Message.attachments[] from a
// ChatAttachment doc (schema §3B). These STORED fields, run back through
// Message.serialize(), produce an object byte-identical to ChatAttachment.serialize()
// (the "one serialize shape" guarantee). storageKey / uploader / bind-state are NEVER
// copied here — they stay internal on ChatAttachment.
const attachmentSnapshot = (att) => ({
    attachment: att._id,
    type: att.type,
    filename: att.filename,
    mimeType: att.mimeType,
    size: att.size,
    width: att.width != null ? att.width : null,
    height: att.height != null ? att.height : null,
});

// Bind each referenced attachment to the just-inserted message (part of the send write,
// schema §3C / api §P1-A.3 #7). The `boundAt: null` in the filter makes the bind ITSELF
// the replay guard (a concurrent double-send of the same id binds at most once). Mongo
// does not cascade or enforce this — it is the controller's invariant.
async function bindAttachments(docs, conversation, message) {
    if (!docs.length) return;
    await ChatAttachment.updateMany(
        { _id: { $in: docs.map((d) => d._id) }, boundAt: null },
        { $set: { conversation: conversation._id, message: message._id, boundAt: new Date() } },
    );
}

// Validate + resolve the send payload shared by §3.5 / §4.4 (api §P1-A.3). Returns
// { body, type, attachmentDocs } or throws ErrorHandler(400). Runs the entire 400 stage
// including the IDOR-critical bind-time ownership check; the caller then applies the
// frozen 404/403/409 preconditions and persists. `senderRole` is 'customer' | 'support'.
async function resolveSendPayload(req, senderRole) {
    const body = str(req.body.body);

    // replyTo: optional quote-reply target id. Only its FORMAT is validated here (400
    // before any ownership lookup); same-conversation membership is checked after the
    // conversation is loaded (resolveReplyTo) since it needs the conversation id.
    let replyToId = null;
    if (req.body.replyTo !== undefined && req.body.replyTo !== null && req.body.replyTo !== '') {
        const candidate = str(req.body.replyTo);
        if (!mongoose.isValidObjectId(candidate)) {
            throw new ErrorHandler('Invalid replyTo', 400);
        }
        replyToId = candidate;
    }

    // attachments: optional array of ChatAttachment ids, max MAX_ATTACHMENTS.
    let attachmentIds = [];
    if (req.body.attachments !== undefined && req.body.attachments !== null) {
        if (!Array.isArray(req.body.attachments)) {
            throw new ErrorHandler('attachments must be an array', 400);
        }
        attachmentIds = req.body.attachments;
    }
    if (attachmentIds.length > MAX_ATTACHMENTS) {
        throw new ErrorHandler(`A message cannot carry more than ${MAX_ATTACHMENTS} attachments`, 400);
    }
    const hasAttachments = attachmentIds.length > 0;

    // The ONE relaxation (api §P1-A.3 #1): valid iff body non-empty OR >=1 attachment.
    if (!body && !hasAttachments) {
        throw new ErrorHandler('Please enter a message or attach a file', 400);
    }
    if (body.length > MAX_BODY_LEN) {
        throw new ErrorHandler(`Message cannot exceed ${MAX_BODY_LEN} characters`, 400);
    }

    // No attachments -> frozen MVP rule: `type` must be 'text' (or absent) -> else 400.
    if (!hasAttachments) {
        if (req.body.type !== undefined && req.body.type !== null && str(req.body.type) !== 'text') {
            throw new ErrorHandler('Only text messages are supported', 400);
        }
        return { body, type: 'text', attachmentDocs: [], replyToId };
    }

    // Bind-time ownership/replay check (IDOR-critical, api §P1-A.3 #5). ONE generic 400
    // for every failure (bad id / missing / not yours / already bound) so an attacker
    // learns nothing — same no-leak discipline as the 404 resource rule. Blocks attaching
    // someone else's upload or replaying a bound attachment onto a second message.
    const docs = [];
    for (const rawId of attachmentIds) {
        if (typeof rawId !== 'string' || !mongoose.isValidObjectId(rawId)) {
            throw new ErrorHandler('One or more attachments are invalid', 400);
        }
        const att = await ChatAttachment.findById(rawId);
        if (!att) {
            throw new ErrorHandler('One or more attachments are invalid', 400);
        }
        const ownedBySender = senderRole === 'support'
            ? att.uploaderRole === 'support'
            : (att.uploaderUser && att.uploaderUser.toString() === req.user._id.toString());
        if (!ownedBySender || att.boundAt !== null) {
            throw new ErrorHandler('One or more attachments are invalid', 400);
        }
        docs.push(att);
    }

    // Server-DERIVED message type (api §P1-A.3 #4): all-image -> 'image', all-video ->
    // 'video' (P2-D), anything mixed/other -> 'file'. The client-sent `type` is ignored.
    // eslint-disable-next-line no-nested-ternary
    const type = docs.every((d) => d.type === 'image') ? 'image'
        // eslint-disable-next-line no-nested-ternary
        : docs.every((d) => d.type === 'video') ? 'video'
            : docs.every((d) => d.type === 'audio') ? 'audio' // P3 voice
                : 'file';
    return { body, type, attachmentDocs: docs, replyToId };
}

// P1-C — resolve an optional quote-reply target to its stored ref + denormalized preview.
// The replied-to message MUST belong to THIS conversation (a cross-conversation or missing
// replyTo is a 400 — checked here because it needs the loaded conversation id). Returns
// { replyTo, replyPreview } (both null when there is no replyTo). The preview is a bounded
// snapshot embedded on the new message so history renders the quote join-free.
async function resolveReplyTo(replyToId, conversationId) {
    if (!replyToId) return { replyTo: null, replyPreview: null };
    const target = await Message.findOne({ _id: replyToId, conversation: conversationId });
    if (!target) {
        throw new ErrorHandler('Cannot reply to that message', 400);
    }
    return {
        replyTo: target._id,
        replyPreview: {
            senderRole: target.senderRole,
            type: target.type,
            // short plain-text snippet; attachment-only targets have an empty body and the
            // client renders a kind label off `type` instead.
            body: (target.body || '').slice(0, REPLY_PREVIEW_LEN),
        },
    };
}

// P2 — toggle the caller's reaction on a message (ONE reaction per party). Same-party
// logic: the same emoji again removes it (toggle off); a different emoji replaces it; none
// adds. The pull-then-push pair targets ONLY this party's array element ($pull by role+user,
// null-user matching the shared-support element), so concurrent reactions from the two
// parties never clobber each other — no whole-document save. `userId` is the customer id or
// null (shared support). Re-fetches and publishes a `message_update` (NOT a list bump).
async function applyReaction(conversation, message, role, userId, emoji) {
    const sameParty = (r) => r.role === role && String(r.user || '') === String(userId || '');
    const existing = (message.reactions || []).find(sameParty);
    const toggleOff = existing && existing.emoji === emoji;

    await Message.updateOne({ _id: message._id }, { $pull: { reactions: { role, user: userId } } });
    if (!toggleOff) {
        await Message.updateOne(
            { _id: message._id },
            { $push: { reactions: { role, user: userId, emoji, at: new Date() } } },
        );
    }

    const fresh = await Message.findById(message._id);
    publishMessageUpdate(conversation, fresh); // post-commit live update (no list/unread bump)
    return fresh;
}

// Shared §reactions handler for the customer + admin endpoints. Precedence: 400 (bad emoji)
// -> 404 (conversation/message not found, no-leak) -> apply. `scopeAdmin` switches the
// conversation lookup (owner-scoped vs any) and the reactor identity (customer id vs null).
async function reactionEndpoint(req, res, next, { role, scopeAdmin }) {
    const emoji = str(req.body.emoji);
    if (!REACTION_EMOJIS.includes(emoji)) {
        return next(new ErrorHandler('Invalid reaction', 400));
    }
    if (!mongoose.isValidObjectId(req.params.id) || !mongoose.isValidObjectId(req.params.messageId)) {
        return next(new ErrorHandler('Message not found', 404));
    }
    const conversation = scopeAdmin
        ? await Conversation.findById(req.params.id)
        : await Conversation.findOne({ _id: req.params.id, customer: req.user._id });
    if (!conversation) {
        return next(new ErrorHandler('Message not found', 404)); // no-leak (hide the conversation too)
    }
    const message = await Message.findOne({ _id: req.params.messageId, conversation: conversation._id });
    if (!message) {
        return next(new ErrorHandler('Message not found', 404));
    }
    const fresh = await applyReaction(conversation, message, role, scopeAdmin ? null : req.user._id, emoji);
    res.status(200).json({ success: true, message: fresh.serialize() });
}

// Load the (conversation, message) pair for a per-message P2 op (edit/delete/react),
// applying the no-leak 404 discipline: bad ids, a foreign/missing conversation, or a
// message not in it ALL surface 404. `scopeAdmin` switches the conversation lookup.
async function loadConversationMessage(req, scopeAdmin) {
    if (!mongoose.isValidObjectId(req.params.id) || !mongoose.isValidObjectId(req.params.messageId)) {
        return { error: new ErrorHandler('Message not found', 404) };
    }
    const conversation = scopeAdmin
        ? await Conversation.findById(req.params.id)
        : await Conversation.findOne({ _id: req.params.id, customer: req.user._id });
    if (!conversation) return { error: new ErrorHandler('Message not found', 404) };
    const message = await Message.findOne({ _id: req.params.messageId, conversation: conversation._id });
    if (!message) return { error: new ErrorHandler('Message not found', 404) };
    return { conversation, message };
}

// Keep the conversation's denormalized lastMessage in sync when ITS last message is edited
// or retracted (so the list preview never shows stale/deleted content). No-op otherwise.
async function syncLastMessageSnapshot(conversation, message, patch) {
    const lm = conversation.lastMessage;
    if (!lm || !lm.messageId || lm.messageId.toString() !== message._id.toString()) return;
    await Conversation.updateOne({ _id: conversation._id }, { $set: patch });
}

// True iff the caller may edit/retract this message. Customer: only their OWN message.
// Admin (shared support): own-side ('support') for edit; ANY message for delete (moderation).
const ownsMessage = (req, message, scopeAdmin) =>
    (scopeAdmin
        ? message.senderRole === 'support'
        : message.senderRole === 'customer'
            && message.senderUser && message.senderUser.toString() === req.user._id.toString());

// P2 — EDIT a message (sender-only, within the audit window). Atomic $set of body+editedAt
// (not a whole-doc save) so a concurrent reaction is not clobbered. Precedence:
// 400 (body too long / empty-without-attachments / system) -> 404 (no-leak) -> 403 (not
// yours) -> 409 (deleted / window passed). Publishes a message_update.
async function editEndpoint(req, res, next, { scopeAdmin }) {
    const body = str(req.body.body);
    if (body.length > MAX_BODY_LEN) {
        return next(new ErrorHandler(`Message cannot exceed ${MAX_BODY_LEN} characters`, 400));
    }
    const { error, conversation, message } = await loadConversationMessage(req, scopeAdmin);
    if (error) return next(error);

    if (message.type === 'system') {
        return next(new ErrorHandler('This message cannot be edited', 400));
    }
    if (!ownsMessage(req, message, scopeAdmin)) {
        return next(new ErrorHandler('You can only edit your own messages', 403));
    }
    if (message.deletedForEveryone) {
        return next(new ErrorHandler('This message has been deleted', 409));
    }
    // An empty body is allowed ONLY when the message still carries attachments (caption edit).
    if (!body && (!message.attachments || message.attachments.length === 0)) {
        return next(new ErrorHandler('Message cannot be empty', 400));
    }
    if (Date.now() - new Date(message.createdAt).getTime() > EDIT_WINDOW_MS) {
        return next(new ErrorHandler('The edit window for this message has passed', 409));
    }

    await Message.updateOne({ _id: message._id }, { $set: { body, editedAt: new Date() } });
    await syncLastMessageSnapshot(conversation, message, { 'lastMessage.body': body });
    const fresh = await Message.findById(message._id);
    publishMessageUpdate(conversation, fresh);
    res.status(200).json({ success: true, message: fresh.serialize() });
}

// P2 — DELETE-FOR-EVERYONE (retract). TOMBSTONE: the row + original content are RETAINED for
// audit (never purged); serialize() masks them. Customer may retract only their OWN message;
// admin may moderate ANY message. Idempotent (a second delete is a no-op 200). Publishes a
// message_update; if it was the conversation's last message, the list preview is tombstoned.
async function deleteMessageEndpoint(req, res, next, { scopeAdmin }) {
    const { error, conversation, message } = await loadConversationMessage(req, scopeAdmin);
    if (error) return next(error);

    if (message.type === 'system') {
        return next(new ErrorHandler('This message cannot be deleted', 400));
    }
    if (!scopeAdmin && !ownsMessage(req, message, false)) {
        return next(new ErrorHandler('You can only delete your own messages', 403));
    }

    if (!message.deletedForEveryone) {
        await Message.updateOne(
            { _id: message._id },
            { $set: { deletedForEveryone: true, deletedAt: new Date() } },
        );
        await syncLastMessageSnapshot(conversation, message, { 'lastMessage.deleted': true });
    }
    const fresh = await Message.findById(message._id);
    publishMessageUpdate(conversation, fresh);
    res.status(200).json({ success: true, message: fresh.serialize() });
}

// P2-A — full-text SEARCH within a conversation's messages. Owner-scoped (customer) or any
// (admin). Excludes the viewer's deleted-for-me and any retracted (deleted-for-everyone)
// messages. Newest-first, capped. `q` required (400). 404 no-leak on a foreign conversation.
async function searchEndpoint(req, res, next, { scopeAdmin }) {
    const q = str(req.query.q);
    if (!q) return next(new ErrorHandler('Search query (q) is required', 400));
    if (!mongoose.isValidObjectId(req.params.id)) {
        return next(new ErrorHandler('Conversation not found', 404));
    }
    const conversation = scopeAdmin
        ? await Conversation.findById(req.params.id)
        : await Conversation.findOne({ _id: req.params.id, customer: req.user._id });
    if (!conversation) {
        return next(new ErrorHandler('Conversation not found', 404));
    }

    let limit = Number(req.query.limit) || MSG_SEARCH_DEFAULT_LIMIT;
    if (!Number.isFinite(limit) || limit < 1) limit = MSG_SEARCH_DEFAULT_LIMIT;
    if (limit > MSG_SEARCH_MAX_LIMIT) limit = MSG_SEARCH_MAX_LIMIT;

    const rows = await Message.find({
        conversation: conversation._id,
        $text: { $search: q },
        deletedFor: { $ne: req.user._id },
        deletedForEveryone: { $ne: true },
    }).sort({ _id: -1 }).limit(limit);

    res.status(200).json({ success: true, count: rows.length, messages: rows.map((m) => m.serialize()) });
}

// P2-C — FORWARD a message's content (body + attachment snapshots) into a TARGET
// conversation as a new message flagged `forwarded`. PRIVACY GUARD: source and target must
// belong to the SAME customer (customer: both are theirs; admin: target.customer ===
// source.customer) — this is what makes cross-thread forwarding safe in a 1:1 support model
// (forward from an old/closed thread into the current one) without leaking one customer's
// content to another. The attachment SNAPSHOTS are copied but the ChatAttachment stays bound
// to its ORIGINAL message/conversation; since the same customer owns that conversation, the
// serve IDOR gate (rule 3 / rule 2) still authorizes the forwarded view.
async function forwardEndpoint(req, res, next, { scopeAdmin }) {
    const toId = str(req.body.toConversationId);
    if (!mongoose.isValidObjectId(toId)) {
        return next(new ErrorHandler('Invalid toConversationId', 400));
    }
    const { error, conversation: source, message } = await loadConversationMessage(req, scopeAdmin);
    if (error) return next(error);
    if (message.deletedForEveryone) {
        return next(new ErrorHandler('This message cannot be forwarded', 400));
    }
    const hasAttachments = message.attachments && message.attachments.length > 0;
    if (!message.body && !hasAttachments) {
        return next(new ErrorHandler('Nothing to forward', 400));
    }

    // Resolve the target with the same-customer guard (no-leak 404 on a mismatch).
    let target;
    if (scopeAdmin) {
        target = await Conversation.findById(toId);
        if (!target || target.customer.toString() !== source.customer.toString()) {
            return next(new ErrorHandler('Conversation not found', 404));
        }
    } else {
        target = await Conversation.findOne({ _id: toId, customer: req.user._id });
        if (!target) return next(new ErrorHandler('Conversation not found', 404));
    }

    // The forward is a SEND into the target, so it honors the same target preconditions.
    if (!scopeAdmin && target.blocked === true) {
        return next(new ErrorHandler('This conversation has been blocked', 403));
    }
    if (target.status === 'closed') {
        return next(new ErrorHandler('This conversation is closed', 409));
    }

    const senderRole = scopeAdmin ? 'support' : 'customer';
    const senderUser = scopeAdmin ? null : req.user._id;
    const fwd = await Message.create({
        conversation: target._id,
        senderRole,
        senderUser,
        type: message.type,
        body: message.body,
        status: 'sent',
        attachments: (message.attachments || []).map((a) => ({
            attachment: a.attachment,
            type: a.type,
            filename: a.filename,
            mimeType: a.mimeType,
            size: a.size,
            width: a.width != null ? a.width : null,
            height: a.height != null ? a.height : null,
        })),
        forwarded: true,
    });

    const otherRole = senderRole === 'customer' ? 'support' : 'customer';
    await applySendToConversation(target, otherRole, fwd);
    publishMessage(target, fwd);
    await notifyOnNewMessage(target, fwd);
    res.status(201).json({ success: true, message: fwd.serialize() });
}

// Validate the report body shared by §3.8 / §4.8. Returns { reason, details } or throws.
const validateReportBody = (req) => {
    const reason = str(req.body.reason);
    if (!reason || !REPORT_REASONS.includes(reason)) {
        throw new ErrorHandler(`reason must be one of: ${REPORT_REASONS.join(', ')}`, 400);
    }
    const details = str(req.body.details);
    if (details.length > MAX_DETAILS_LEN) {
        throw new ErrorHandler(`details cannot exceed ${MAX_DETAILS_LEN} characters`, 400);
    }
    return { reason, details };
};

// Build the denormalized lastMessage snapshot from a freshly-inserted message.
// For an attachment-only message `body` is '' and `type` is 'image'/'file' (the list UI
// renders a "Photo"/"Attachment" affordance off `type` — schema §2 LastMessage note).
const lastMessageSnapshot = (message) => ({
    messageId: message._id,
    body: message.body,
    type: message.type,
    senderRole: message.senderRole,
    senderUser: message.senderUser,
    at: message.createdAt,
});

// Post-send conversation update (§3.5 / §4.4). ATOMIC, positional, NOT conversation.save()
// (M2 lost-update fix). The NON-sender party's `unreadCount` is bumped with `$inc` on the
// matched array element and the denormalized `lastMessage`/`lastMessageAt` are `$set`
// together — so this write touches ONLY the other party's counter and the snapshot. A
// full-document `save()` here would re-serialize the WHOLE participants[] array from a
// doc loaded BEFORE this send, silently clobbering a concurrent mark-read that reset the
// other party's watermark (and vice-versa). `$inc`/`$set` on the single matched element is
// commutative across concurrent sends, so N concurrent sends produce exactly N increments.
// `otherRole` is the recipient ('support' for a customer send, 'customer' for an admin reply).
async function applySendToConversation(conversation, otherRole, message) {
    await Conversation.updateOne(
        { _id: conversation._id, 'participants.role': otherRole },
        {
            $inc: { 'participants.$.unreadCount': 1 },
            $set: {
                lastMessage: lastMessageSnapshot(message),
                lastMessageAt: message.createdAt,
            },
        },
    );
}

// Mark the conversation read for `actorRole`: flip the OTHER party's unread messages
// (sent|delivered -> read) and reset the actor's watermark. Single-document reset +
// one updateMany over the { conversation, senderRole, status } index (api §3.6/§4.5,
// schema #4/#5). Returns the lastReadMessageId watermark. `actorUserId` is the customer
// id (customer side) or null (shared support).
async function markConversationRead(conversation, actorRole, actorUserId, upToMessageId) {
    const otherRole = actorRole === 'customer' ? 'support' : 'customer';
    const now = new Date();

    // Resolve the watermark: the supplied id, else the newest message in the thread.
    let watermark = upToMessageId || null;
    if (!watermark) {
        const newest = await Message.findOne({ conversation: conversation._id })
            .sort({ _id: -1 })
            .select('_id');
        watermark = newest ? newest._id : null;
    }

    // Flip the OTHER party's not-yet-read messages -> read (+ receipt). Idempotent:
    // with nothing unread this matches zero docs.
    const flipFilter = {
        conversation: conversation._id,
        senderRole: otherRole,
        status: { $ne: 'read' },
    };
    if (watermark) flipFilter._id = { $lte: watermark };
    await Message.updateMany(flipFilter, {
        $set: { status: 'read', readAt: now },
        $push: { receipts: { role: actorRole, user: actorUserId, at: now } },
    });

    // Reset the actor's participant watermark. Persisted as a POSITIONAL atomic update
    // (NOT conversation.save(): M2 lost-update fix). A full save() would rewrite the whole
    // participants[] array from the doc loaded before this read, clobbering a CONCURRENT
    // send's `$inc` on the OTHER party. The in-memory doc is updated in lockstep so the
    // caller's serialize() reflects the reset. Keep the prior lastReadMessageId when there
    // is nothing newer (idempotent no-op preserves it).
    const actorParty = conversation.participants.find((p) => p.role === actorRole);
    if (actorParty) {
        actorParty.unreadCount = 0;
        if (watermark) actorParty.lastReadMessageId = watermark;
        actorParty.lastReadAt = now;

        const set = {
            'participants.$.unreadCount': 0,
            'participants.$.lastReadAt': now,
        };
        if (watermark) set['participants.$.lastReadMessageId'] = watermark;
        await Conversation.updateOne(
            { _id: conversation._id, 'participants.role': actorRole },
            { $set: set },
        );
    }

    return actorParty && actorParty.lastReadMessageId ? actorParty.lastReadMessageId : null;
}

// ============================================================================
// CUSTOMER endpoints (isAuthenticatedUser; owner-scoped via req.user._id)
// ============================================================================

// POST /api/v1/chat/conversations — find-or-create my open conversation. §3.1
exports.findOrCreateConversation = asyncErrorHandler(async (req, res, next) => {
    const subject = str(req.body.subject);
    if (subject.length > MAX_SUBJECT_LEN) {
        return next(new ErrorHandler(`subject cannot exceed ${MAX_SUBJECT_LEN} characters`, 400));
    }

    let relatedTicket = null;
    if (req.body.relatedTicket !== undefined && req.body.relatedTicket !== null && req.body.relatedTicket !== '') {
        const candidate = str(req.body.relatedTicket);
        if (!mongoose.isValidObjectId(candidate)) {
            // Coexist-only back-link: existence of the ticket is NOT verified (api §3.1).
            return next(new ErrorHandler('Invalid relatedTicket', 400));
        }
        relatedTicket = candidate;
    }

    // ≤1 open conversation per customer (partial-unique guard). Return the existing one.
    let conversation = await Conversation.findOne({ customer: req.user._id, status: 'open' });
    if (conversation) {
        return res.status(200).json({ success: true, conversation: conversation.serialize(req.user._id) });
    }

    try {
        conversation = await Conversation.create({
            customer: req.user._id,
            participants: [
                { role: 'customer', user: req.user._id },
                { role: 'support', user: null },
            ],
            subject: subject || null,
            relatedTicket,
            status: 'open',
            // Stamp activity time at creation so a never-messaged conversation is NOT a
            // null-lastMessageAt row. MongoDB's type-bracketed `$lt:<Date>` keyset cursor
            // (queryConversationList) silently excludes null rows, which would make a
            // created-but-unmessaged conversation unreachable in the admin inbox once the
            // dated rows exceed one page. Bumped to the message time on first send.
            lastMessageAt: new Date(),
        });
    } catch (err) {
        // Create race: another request created the open conversation first. Re-fetch it
        // and return 200 (idempotent find-or-create).
        if (err && err.code === 11000) {
            conversation = await Conversation.findOne({ customer: req.user._id, status: 'open' });
            if (!conversation) return next(err);
            return res.status(200).json({ success: true, conversation: conversation.serialize(req.user._id) });
        }
        return next(err);
    }

    res.status(201).json({ success: true, conversation: conversation.serialize(req.user._id) });
});

// GET /api/v1/chat/conversations — list my conversations (+ search). §3.2 (+ P1-D)
exports.listConversations = asyncErrorHandler(async (req, res, next) => {
    // P1-D: never list a conversation the viewer has deleted-for-me. The `archived` view
    // toggle defaults to HIDING archived threads; `?archived=true` returns ONLY archived
    // ones (the "Archived" tab). Both are per-user array membership tests on the viewer id.
    const baseFilter = { customer: req.user._id, deletedFor: { $ne: req.user._id } };
    if (str(req.query.archived) === 'true') {
        baseFilter.archivedFor = req.user._id;
    } else {
        baseFilter.archivedFor = { $ne: req.user._id };
    }
    const { items, hasMore, nextCursor } = await queryConversationList(req, baseFilter);

    res.status(200).json({
        success: true,
        count: items.length,
        conversations: items.map((c) => c.serialize(req.user._id)),
        nextCursor,
        hasMore,
    });
});

// GET /api/v1/chat/conversations/:id — get one (owner-only, 404 no-leak). §3.3
exports.getConversation = asyncErrorHandler(async (req, res, next) => {
    if (!mongoose.isValidObjectId(req.params.id)) {
        return next(new ErrorHandler('Conversation not found', 404));
    }
    const conversation = await Conversation.findOne({ _id: req.params.id, customer: req.user._id });
    if (!conversation) {
        return next(new ErrorHandler('Conversation not found', 404));
    }
    res.status(200).json({ success: true, conversation: conversation.serialize(req.user._id) });
});

// GET /api/v1/chat/conversations/:id/messages — paginated history. §3.4
exports.getMessages = asyncErrorHandler(async (req, res, next) => {
    if (!mongoose.isValidObjectId(req.params.id)) {
        return next(new ErrorHandler('Conversation not found', 404));
    }
    // Ownership verified on the parent FIRST (foreign/missing -> 404), THEN the query.
    const conversation = await Conversation.findOne({ _id: req.params.id, customer: req.user._id });
    if (!conversation) {
        return next(new ErrorHandler('Conversation not found', 404));
    }

    const { items, hasMore, nextCursor } = await queryMessageHistory(req, conversation._id, req.user._id);

    res.status(200).json({
        success: true,
        count: items.length,
        messages: items.map((m) => m.serialize()),
        nextCursor,
        hasMore,
    });
});

// POST /api/v1/chat/conversations/:id/messages — send a message. §3.5 (+ §P1-A.3)
// Precedence: 400 body/attachments+bind-check -> 404 ownership -> 403 blocked -> 409
// closed. (429 is the chatSendLimiter at the route, before this handler.)
exports.sendMessage = asyncErrorHandler(async (req, res, next) => {
    // 400 stage (incl. the IDOR bind-check) runs before any ownership lookup.
    const { body, type, attachmentDocs, replyToId } = await resolveSendPayload(req, 'customer');

    if (!mongoose.isValidObjectId(req.params.id)) {
        return next(new ErrorHandler('Conversation not found', 404));
    }
    const conversation = await Conversation.findOne({ _id: req.params.id, customer: req.user._id });
    if (!conversation) {
        return next(new ErrorHandler('Conversation not found', 404));
    }

    // The owner-blocked 403 is intentional and not a leak — the caller owns the row
    // (api §3.5/§9-B). Checked as a single-document precondition (no ChatReport join).
    if (conversation.blocked === true) {
        return next(new ErrorHandler('This conversation has been blocked', 403));
    }
    if (conversation.status === 'closed') {
        return next(new ErrorHandler('This conversation is closed', 409));
    }

    // P1-C: resolve the optional quote-reply target within THIS conversation (400 if foreign).
    const { replyTo, replyPreview } = await resolveReplyTo(replyToId, conversation._id);

    // Message FIRST (schema §6), with the embedded attachment snapshots; THEN bind each
    // ChatAttachment; THEN the Conversation update. The publish is a post-commit hint.
    const message = await Message.create({
        conversation: conversation._id,
        senderRole: 'customer',
        senderUser: req.user._id,
        type,
        body,
        status: 'sent',
        attachments: attachmentDocs.map(attachmentSnapshot),
        replyTo,
        replyPreview,
    });

    await bindAttachments(attachmentDocs, conversation, message);

    // Atomic positional bump of the NON-sender (support) unread + denormalized snapshot.
    await applySendToConversation(conversation, 'support', message);

    publishMessage(conversation, message); // post-commit: user:<cust> + support:inbox
    await notifyOnNewMessage(conversation, message); // P1-B offline email (best-effort)

    res.status(201).json({ success: true, message: message.serialize() });
});

// POST /api/v1/chat/conversations/:id/read — mark read (drives read receipts). §3.6
exports.markRead = asyncErrorHandler(async (req, res, next) => {
    let upToMessageId = null;
    if (req.body.upToMessageId !== undefined && req.body.upToMessageId !== null && req.body.upToMessageId !== '') {
        const candidate = str(req.body.upToMessageId);
        if (!mongoose.isValidObjectId(candidate)) {
            return next(new ErrorHandler('Invalid upToMessageId', 400));
        }
        upToMessageId = candidate;
    }

    if (!mongoose.isValidObjectId(req.params.id)) {
        return next(new ErrorHandler('Conversation not found', 404));
    }
    const conversation = await Conversation.findOne({ _id: req.params.id, customer: req.user._id });
    if (!conversation) {
        return next(new ErrorHandler('Conversation not found', 404));
    }

    const lastReadMessageId = await markConversationRead(conversation, 'customer', req.user._id, upToMessageId);

    // ONE watermark receipt to the support channel (the sender of the read messages).
    // The REST response returns the SAME lastReadMessageId so REST and SSE agree (R4).
    publishReceipt(conversation, { messageId: lastReadMessageId, status: 'read', actorRole: 'customer' });

    res.status(200).json({
        success: true,
        conversation: conversation.serialize(req.user._id),
        unreadCount: 0,
        lastReadMessageId: lastReadMessageId ? lastReadMessageId.toString() : null,
    });
});

// POST /api/v1/chat/conversations/:id/typing — typing ping (ephemeral). §3.7
exports.typing = asyncErrorHandler(async (req, res, next) => {
    if (typeof req.body.isTyping !== 'boolean') {
        return next(new ErrorHandler('isTyping must be a boolean', 400));
    }

    if (!mongoose.isValidObjectId(req.params.id)) {
        return next(new ErrorHandler('Conversation not found', 404));
    }
    const conversation = await Conversation.findOne({ _id: req.params.id, customer: req.user._id });
    if (!conversation) {
        return next(new ErrorHandler('Conversation not found', 404));
    }

    // WAVE-4 hardening (auth-audit LOW #2): customer typing follows the SAME gates as
    // §3.5 send (same precedence/messages) — a blocked customer must be fully silenced
    // (no typing pings leaking to support:inbox; otherwise block is bypassable for the
    // typing channel), and a closed thread accepts neither send nor typing. Admin typing
    // (§4.6) is intentionally NOT gated, mirroring the un-gated admin send. This adds a
    // 403/409 to the §3.7 contract's documented error set (was 400/404/429/401) — recorded
    // for amendment; test-engineer asserts the FINAL behavior.
    if (conversation.blocked === true) {
        return next(new ErrorHandler('This conversation has been blocked', 403));
    }
    if (conversation.status === 'closed') {
        return next(new ErrorHandler('This conversation is closed', 409));
    }

    // Ephemeral: nothing persisted. Server derives senderRole/userId/conversationId; the
    // body carried only { isTyping } (R8). The per-(user,conversation) publish collapse
    // is realtime-engineer's WAVE 2 throttle (realtime §4); chatTypingLimiter is at the route.
    publishTyping(conversation, { senderRole: 'customer', isTyping: req.body.isTyping });

    res.status(202).json({ success: true });
});

// POST /api/v1/chat/conversations/:id/report — report (trust & safety). §3.8
exports.reportConversation = asyncErrorHandler(async (req, res, next) => {
    const { reason, details } = validateReportBody(req); // 400 before lookup

    if (!mongoose.isValidObjectId(req.params.id)) {
        return next(new ErrorHandler('Conversation not found', 404));
    }
    // Owner-scoped; no status precondition (a closed conversation can still be reported).
    const conversation = await Conversation.findOne({ _id: req.params.id, customer: req.user._id });
    if (!conversation) {
        return next(new ErrorHandler('Conversation not found', 404));
    }

    // A customer reports the SUPPORT side. The ChatReport model is reported-party-centric
    // (reportedRole = which side is reported; reporter = who filed it) — see the
    // contract-ambiguity note in the handoff. Reporting does NOT mutate the conversation.
    await ChatReport.create({
        conversation: conversation._id,
        reportedRole: 'support',
        reportedUser: null,
        reporter: req.user._id,
        reason,
        details,
        status: 'open',
    });

    res.status(201).json({ success: true });
});

// POST /api/v1/chat/conversations/:id/messages/:messageId/reactions — toggle my reaction. P2
exports.reactToMessage = asyncErrorHandler((req, res, next) =>
    reactionEndpoint(req, res, next, { role: 'customer', scopeAdmin: false }));

// PATCH /api/v1/chat/conversations/:id/messages/:messageId — edit my message. P2
exports.editMessage = asyncErrorHandler((req, res, next) => editEndpoint(req, res, next, { scopeAdmin: false }));
// DELETE /api/v1/chat/conversations/:id/messages/:messageId — delete-for-everyone. P2
exports.deleteMessage = asyncErrorHandler((req, res, next) => deleteMessageEndpoint(req, res, next, { scopeAdmin: false }));
// GET /api/v1/chat/conversations/:id/messages/search?q= — search messages. P2-A
exports.searchMessages = asyncErrorHandler((req, res, next) => searchEndpoint(req, res, next, { scopeAdmin: false }));
// POST /api/v1/chat/conversations/:id/messages/:messageId/forward — forward to another thread. P2-C
exports.forwardMessage = asyncErrorHandler((req, res, next) => forwardEndpoint(req, res, next, { scopeAdmin: false }));

// PATCH /api/v1/chat/conversations/:id/state — per-user pin / archive / mute (P1-D).
// Owner-scoped (404 no-leak). Each flag is applied atomically to the viewer's slot:
// pinnedFor/archivedFor are per-user id arrays ($addToSet/$pull); mute is the customer
// participant's notificationsMuted. Body may carry any subset of { pinned, archived, muted }.
exports.setConversationState = asyncErrorHandler(async (req, res, next) => {
    const readBool = (key) => {
        if (req.body[key] === undefined || req.body[key] === null) return undefined;
        if (typeof req.body[key] !== 'boolean') {
            throw new ErrorHandler(`${key} must be a boolean`, 400);
        }
        return req.body[key];
    };
    const pinned = readBool('pinned');
    const archived = readBool('archived');
    const muted = readBool('muted');
    if (pinned === undefined && archived === undefined && muted === undefined) {
        return next(new ErrorHandler('Provide at least one of: pinned, archived, muted', 400));
    }

    if (!mongoose.isValidObjectId(req.params.id)) {
        return next(new ErrorHandler('Conversation not found', 404));
    }

    const update = {};
    const addOrPull = (flag, field) => {
        if (flag === undefined) return;
        const op = flag ? '$addToSet' : '$pull';
        update[op] = { ...(update[op] || {}), [field]: req.user._id };
    };
    addOrPull(pinned, 'pinnedFor');
    addOrPull(archived, 'archivedFor');
    const options = {};
    if (muted !== undefined) {
        update.$set = { 'participants.$[c].notificationsMuted': muted };
        options.arrayFilters = [{ 'c.role': 'customer' }];
    }

    const result = await Conversation.updateOne(
        { _id: req.params.id, customer: req.user._id },
        update,
        options,
    );
    if (result.matchedCount === 0) {
        return next(new ErrorHandler('Conversation not found', 404)); // no-leak
    }

    const conversation = await Conversation.findById(req.params.id);
    res.status(200).json({ success: true, conversation: conversation.serialize(req.user._id) });
});

// DELETE /api/v1/chat/conversations/:id — delete-for-me (P1-D). SOFT only: adds the viewer
// to deletedFor[] so their list excludes it. A support transcript is an audit record and is
// NEVER hard-deleted (strategy §3 / schema delete-cascade note). Idempotent (404 no-leak on
// a foreign/missing id; a second delete-for-me is a harmless no-op that still 200s).
exports.deleteConversation = asyncErrorHandler(async (req, res, next) => {
    if (!mongoose.isValidObjectId(req.params.id)) {
        return next(new ErrorHandler('Conversation not found', 404));
    }
    const result = await Conversation.updateOne(
        { _id: req.params.id, customer: req.user._id },
        { $addToSet: { deletedFor: req.user._id } },
    );
    if (result.matchedCount === 0) {
        return next(new ErrorHandler('Conversation not found', 404)); // no-leak
    }
    res.status(200).json({ success: true });
});

// PATCH /api/v1/admin/chat/conversations/:id/state — agent inbox pin / archive (P2 admin).
// Per-ADMIN-USER (the management arrays are keyed by user id), applied to ANY conversation.
// NO mute (the admin is not a chat participant — muting would flip the CUSTOMER's flag) and
// NO delete-for-me (a thread must stay visible to the rest of the support team).
exports.adminSetConversationState = asyncErrorHandler(async (req, res, next) => {
    const readBool = (key) => {
        if (req.body[key] === undefined || req.body[key] === null) return undefined;
        if (typeof req.body[key] !== 'boolean') throw new ErrorHandler(`${key} must be a boolean`, 400);
        return req.body[key];
    };
    if (req.body.muted !== undefined) {
        return next(new ErrorHandler('muted is not supported for support agents', 400));
    }
    const pinned = readBool('pinned');
    const archived = readBool('archived');
    if (pinned === undefined && archived === undefined) {
        return next(new ErrorHandler('Provide at least one of: pinned, archived', 400));
    }
    if (!mongoose.isValidObjectId(req.params.id)) {
        return next(new ErrorHandler('Conversation not found', 404));
    }

    const update = {};
    const addOrPull = (flag, field) => {
        if (flag === undefined) return;
        const op = flag ? '$addToSet' : '$pull';
        update[op] = { ...(update[op] || {}), [field]: req.user._id };
    };
    addOrPull(pinned, 'pinnedFor');
    addOrPull(archived, 'archivedFor');

    const result = await Conversation.updateOne({ _id: req.params.id }, update); // any conversation
    if (result.matchedCount === 0) {
        return next(new ErrorHandler('Conversation not found', 404));
    }
    const conversation = await Conversation.findById(req.params.id);
    res.status(200).json({ success: true, conversation: serializeForSupport(conversation, req.user._id) });
});

// GET /api/v1/{,admin/}chat/link-preview?url= — SSRF-guarded OG preview (P3). Shared by both
// scopes (any authenticated user). 400 only on a missing/oversized/non-http(s) url; a blocked
// or unreachable url returns 200 { preview: null } (no oracle — see utils/linkPreview.js).
exports.getLinkPreview = asyncErrorHandler(async (req, res, next) => {
    const url = str(req.query.url);
    if (!url || url.length > 2048 || !/^https?:\/\//i.test(url)) {
        return next(new ErrorHandler('A valid http(s) url is required', 400));
    }
    const preview = await fetchLinkPreview(url);
    res.status(200).json({ success: true, preview });
});

// POST /api/v1/chat/attachments — customer uploads one attachment. §P1-A.1
exports.uploadAttachment = asyncErrorHandler(async (req, res, next) => {
    const attachment = await handleUpload(req, 'customer');
    res.status(201).json({ success: true, attachment: attachment.serialize() });
});

// GET /api/v1/chat/attachments/:id — IDOR-gated stream (customer + admin). §P1-A.6
exports.serveAttachment = asyncErrorHandler(async (req, res, next) => {
    if (!mongoose.isValidObjectId(req.params.id)) {
        return next(new ErrorHandler('Attachment not found', 404)); // no-leak
    }
    const attachment = await ChatAttachment.findById(req.params.id);
    if (!attachment) {
        return next(new ErrorHandler('Attachment not found', 404)); // no-leak
    }

    // IDOR gate (api §P1-A.6.4). Allow IFF any of:
    //  (1) uploader (unbound-preview window): uploaderUser === viewer;
    //  (2) bound && admin (Shared Support sees any bound thread's attachments);
    //  (3) bound && the bound conversation, RE-FETCHED, is owned by this customer
    //      (ownership re-checked in-query — never trust the stored conversation alone).
    // Otherwise 404 (NEVER 403 — an id-iterating attacker cannot tell "exists but not
    // yours" from "not found"). Unbound attachments are visible ONLY to their uploader.
    let allowed = false;
    if (attachment.uploaderUser && attachment.uploaderUser.toString() === req.user._id.toString()) {
        allowed = true; // rule 1
    } else if (attachment.conversation) {
        if (req.user.role === 'admin') {
            allowed = true; // rule 2
        } else {
            const conv = await Conversation.findOne({
                _id: attachment.conversation,
                customer: req.user._id,
            });
            if (conv) allowed = true; // rule 3
        }
    }
    if (!allowed) {
        return next(new ErrorHandler('Attachment not found', 404)); // no-leak
    }

    // Headers (api §P1-A.6): the stored VALIDATED content type only, nosniff always,
    // inline for images / forced attachment for files, per-viewer private cache.
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Type', attachment.mimeType);
    res.setHeader('Content-Length', String(attachment.size));
    res.setHeader('Cache-Control', 'private, max-age=86400');
    res.setHeader(
        'Content-Disposition',
        // image/video/audio render inline (the <img>/<video>/<audio> element streams them);
        // every other file class is forced to download (nosniff + attachment) — the XSS guard.
        ['image', 'video', 'audio'].includes(attachment.type)
            ? 'inline'
            : `attachment; filename="${attachment.filename}"`,
    );

    const stream = store.getStream(attachment.storageKey);
    stream.on('error', (err) => {
        // Bytes missing/unreadable. If nothing flushed yet, surface a no-leak 404;
        // otherwise the body is already mid-stream — tear the socket down.
        if (!res.headersSent) {
            next(new ErrorHandler('Attachment not found', 404));
        } else {
            res.destroy(err);
        }
    });
    stream.pipe(res);
});

// Shared upload pipeline for the customer (§P1-A.1a) + admin (§P1-A.1b) endpoints.
// express-fileupload (mounted ROUTE-LEVEL with a hard fileSize cap in chatRoute.js, NOT
// globally — security F1) delivers the multipart file on req.files.file with the raw
// bytes in `.data`. BYTES-FIRST (schema §3C): write to the store, THEN insert the
// ChatAttachment record pointing at the returned storageKey.
async function handleUpload(req, uploaderRole) {
    let file = req.files && req.files.file;
    if (Array.isArray(file)) file = file[0]; // one attachment per request (api §P1-A.1)
    if (!file || !file.data || file.data.length === 0) {
        throw new ErrorHandler('Please attach a file', 400);
    }

    // 413 (security F1.4): the route-level fileSize cap (the DoS ceiling) truncated the
    // stream — busboy stopped buffering past FILE_MAX_BYTES and flagged `truncated`.
    // Reject BEFORE the magic-byte sniff / GridFS write so an over-cap upload persists
    // NOTHING (no bytes, no record). The per-class enforceSizeCap below still applies the
    // tighter 10MB image cap to files that arrive whole.
    if (file.truncated === true) {
        throw new ErrorHandler('Attachment is too large', 413);
    }

    const buffer = file.data;
    // 415 — magic-byte sniff + allowlist (NOT the client header). 413 — per-class cap.
    const { type, mimeType } = validateUpload(buffer, file.mimetype);
    enforceSizeCap(type, buffer.length);

    const filename = sanitizeFilename(file.name);
    const { width, height } = type === 'image'
        ? probeDimensions(buffer)
        : { width: null, height: null };

    const storageKey = await store.put(buffer, { filename, contentType: mimeType });

    const attachment = await ChatAttachment.create({
        uploaderUser: req.user._id,
        uploaderRole,
        type,
        storageKey,
        mimeType,
        filename,
        size: buffer.length,
        width,
        height,
        conversation: null,
        message: null,
        boundAt: null,
    });

    return attachment;
}

// ============================================================================
// SUPPORT (admin) endpoints — isAuthenticatedUser + authorizeRoles('admin').
// Shared Support identity: no per-row ownership; support party resolved by
// role==='support' (user:null); sent messages persist senderUser:null (api §9-A).
// ============================================================================

// GET /api/v1/admin/chat/conversations — support inbox (+ search). §4.1 (+ P2 admin archive)
exports.adminListConversations = asyncErrorHandler(async (req, res, next) => {
    // The agent inbox hides the admin's own ARCHIVED threads by default; ?archived=true shows
    // only them (the "Archived" tab) — per-admin-user, like the customer list (P1-D).
    const baseFilter = {};
    if (str(req.query.archived) === 'true') {
        baseFilter.archivedFor = req.user._id;
    } else {
        baseFilter.archivedFor = { $ne: req.user._id };
    }
    const { items, hasMore, nextCursor } = await queryConversationList(req, baseFilter);

    res.status(200).json({
        success: true,
        count: items.length,
        conversations: items.map((c) => serializeForSupport(c, req.user._id)),
        nextCursor,
        hasMore,
    });
});

// GET /api/v1/admin/chat/conversations/:id — any conversation. §4.2
exports.adminGetConversation = asyncErrorHandler(async (req, res, next) => {
    if (!mongoose.isValidObjectId(req.params.id)) {
        return next(new ErrorHandler('Conversation not found', 404));
    }
    const conversation = await Conversation.findById(req.params.id);
    if (!conversation) {
        return next(new ErrorHandler('Conversation not found', 404));
    }
    res.status(200).json({ success: true, conversation: serializeForSupport(conversation, req.user._id) });
});

// GET /api/v1/admin/chat/conversations/:id/messages — history. §4.3
exports.adminGetMessages = asyncErrorHandler(async (req, res, next) => {
    if (!mongoose.isValidObjectId(req.params.id)) {
        return next(new ErrorHandler('Conversation not found', 404));
    }
    const conversation = await Conversation.findById(req.params.id);
    if (!conversation) {
        return next(new ErrorHandler('Conversation not found', 404));
    }

    // deletedFor filter uses the admin's id (support context).
    const { items, hasMore, nextCursor } = await queryMessageHistory(req, conversation._id, req.user._id);

    res.status(200).json({
        success: true,
        count: items.length,
        messages: items.map((m) => m.serialize()),
        nextCursor,
        hasMore,
    });
});

// POST /api/v1/admin/chat/conversations/:id/messages — reply as support. §4.4 (+ §P1-A.3)
// NOT blocked-gated (an admin may respond to a blocked thread). 409 if closed.
exports.adminSendMessage = asyncErrorHandler(async (req, res, next) => {
    // 400 stage (incl. the IDOR bind-check; admin may only bind uploaderRole:'support').
    const { body, type, attachmentDocs, replyToId } = await resolveSendPayload(req, 'support');

    if (!mongoose.isValidObjectId(req.params.id)) {
        return next(new ErrorHandler('Conversation not found', 404));
    }
    const conversation = await Conversation.findById(req.params.id);
    if (!conversation) {
        return next(new ErrorHandler('Conversation not found', 404));
    }
    if (conversation.status === 'closed') {
        return next(new ErrorHandler('This conversation is closed', 409));
    }

    // P1-C: resolve the optional quote-reply target within THIS conversation (400 if foreign).
    const { replyTo, replyPreview } = await resolveReplyTo(replyToId, conversation._id);

    // Shared Support identity: senderUser stays null (api §9-A).
    const message = await Message.create({
        conversation: conversation._id,
        senderRole: 'support',
        senderUser: null,
        type,
        body,
        status: 'sent',
        attachments: attachmentDocs.map(attachmentSnapshot),
        replyTo,
        replyPreview,
    });

    await bindAttachments(attachmentDocs, conversation, message);

    // Atomic positional bump of the NON-sender (customer) unread + denormalized snapshot.
    await applySendToConversation(conversation, 'customer', message);

    publishMessage(conversation, message); // post-commit: user:<cust> + support:inbox
    await notifyOnNewMessage(conversation, message); // P1-B offline email (best-effort)

    res.status(201).json({ success: true, message: message.serialize() });
});

// POST /api/v1/admin/chat/conversations/:id/messages/:messageId/reactions — toggle. P2
exports.adminReactToMessage = asyncErrorHandler((req, res, next) =>
    reactionEndpoint(req, res, next, { role: 'support', scopeAdmin: true }));

// PATCH /api/v1/admin/chat/conversations/:id/messages/:messageId — edit a support message. P2
exports.adminEditMessage = asyncErrorHandler((req, res, next) => editEndpoint(req, res, next, { scopeAdmin: true }));
// DELETE /api/v1/admin/chat/conversations/:id/messages/:messageId — moderate (delete any). P2
exports.adminDeleteMessage = asyncErrorHandler((req, res, next) => deleteMessageEndpoint(req, res, next, { scopeAdmin: true }));
// GET /api/v1/admin/chat/conversations/:id/messages/search?q= — search any thread. P2-A
exports.adminSearchMessages = asyncErrorHandler((req, res, next) => searchEndpoint(req, res, next, { scopeAdmin: true }));
// POST /api/v1/admin/chat/conversations/:id/messages/:messageId/forward — forward within a customer's threads. P2-C
exports.adminForwardMessage = asyncErrorHandler((req, res, next) => forwardEndpoint(req, res, next, { scopeAdmin: true }));

// POST /api/v1/admin/chat/attachments — support (admin) uploads one attachment. §P1-A.1
exports.adminUploadAttachment = asyncErrorHandler(async (req, res, next) => {
    const attachment = await handleUpload(req, 'support');
    res.status(201).json({ success: true, attachment: attachment.serialize() });
});

// POST /api/v1/admin/chat/conversations/:id/read — support marks read. §4.5
exports.adminMarkRead = asyncErrorHandler(async (req, res, next) => {
    let upToMessageId = null;
    if (req.body.upToMessageId !== undefined && req.body.upToMessageId !== null && req.body.upToMessageId !== '') {
        const candidate = str(req.body.upToMessageId);
        if (!mongoose.isValidObjectId(candidate)) {
            return next(new ErrorHandler('Invalid upToMessageId', 400));
        }
        upToMessageId = candidate;
    }

    if (!mongoose.isValidObjectId(req.params.id)) {
        return next(new ErrorHandler('Conversation not found', 404));
    }
    const conversation = await Conversation.findById(req.params.id);
    if (!conversation) {
        return next(new ErrorHandler('Conversation not found', 404));
    }

    // Shared Support reads -> actor user is null (api §9-A).
    const lastReadMessageId = await markConversationRead(conversation, 'support', null, upToMessageId);

    // ONE watermark receipt to the customer's channel (the sender of the read messages).
    publishReceipt(conversation, { messageId: lastReadMessageId, status: 'read', actorRole: 'support' });

    res.status(200).json({
        success: true,
        conversation: serializeForSupport(conversation, req.user._id),
        unreadCount: 0,
        lastReadMessageId: lastReadMessageId ? lastReadMessageId.toString() : null,
    });
});

// POST /api/v1/admin/chat/conversations/:id/typing — support typing. §4.6
exports.adminTyping = asyncErrorHandler(async (req, res, next) => {
    if (typeof req.body.isTyping !== 'boolean') {
        return next(new ErrorHandler('isTyping must be a boolean', 400));
    }

    if (!mongoose.isValidObjectId(req.params.id)) {
        return next(new ErrorHandler('Conversation not found', 404));
    }
    const conversation = await Conversation.findById(req.params.id);
    if (!conversation) {
        return next(new ErrorHandler('Conversation not found', 404));
    }

    // Frame: { conversationId, userId:null, senderRole:'support', isTyping } to user:<cust>.
    publishTyping(conversation, { senderRole: 'support', isTyping: req.body.isTyping });

    res.status(202).json({ success: true });
});

// PATCH /api/v1/admin/chat/conversations/:id — close / reopen / block / unblock. §4.7
exports.adminUpdateConversation = asyncErrorHandler(async (req, res, next) => {
    const hasStatus = req.body.status !== undefined && req.body.status !== null && req.body.status !== '';
    const hasBlocked = req.body.blocked !== undefined;

    if (!hasStatus && !hasBlocked) {
        return next(new ErrorHandler('Provide status and/or blocked', 400));
    }

    let status = null;
    if (hasStatus) {
        status = str(req.body.status);
        if (!CONV_STATUSES.includes(status)) {
            return next(new ErrorHandler(`status must be one of: ${CONV_STATUSES.join(', ')}`, 400));
        }
    }
    if (hasBlocked && typeof req.body.blocked !== 'boolean') {
        return next(new ErrorHandler('blocked must be a boolean', 400));
    }

    if (!mongoose.isValidObjectId(req.params.id)) {
        return next(new ErrorHandler('Conversation not found', 404));
    }
    const conversation = await Conversation.findById(req.params.id);
    if (!conversation) {
        return next(new ErrorHandler('Conversation not found', 404));
    }

    if (hasStatus) conversation.status = status;
    if (hasBlocked) {
        conversation.blocked = req.body.blocked;
        // blocked + blockedAt move together (schema §6): set on block, clear on unblock.
        conversation.blockedAt = req.body.blocked ? new Date() : null;
    }

    try {
        await conversation.save();
    } catch (err) {
        // Reopen collides with the { customer } partial-unique index when the customer
        // already has another open conversation (api §4.7).
        if (err && err.code === 11000) {
            return next(new ErrorHandler('Customer already has an open conversation', 409));
        }
        return next(err);
    }

    res.status(200).json({ success: true, conversation: serializeForSupport(conversation, req.user._id) });
});

// POST /api/v1/admin/chat/conversations/:id/report — support files a report. §4.8
exports.adminReportConversation = asyncErrorHandler(async (req, res, next) => {
    const { reason, details } = validateReportBody(req); // 400 before lookup

    if (!mongoose.isValidObjectId(req.params.id)) {
        return next(new ErrorHandler('Conversation not found', 404));
    }
    const conversation = await Conversation.findById(req.params.id);
    if (!conversation) {
        return next(new ErrorHandler('Conversation not found', 404));
    }

    // Support reports the CUSTOMER side. reportedUser = the conversation's customer;
    // reporter = the authenticated admin (api §4.8). Does not auto-block (use §4.7).
    await ChatReport.create({
        conversation: conversation._id,
        reportedRole: 'customer',
        reportedUser: conversation.customer,
        reporter: req.user._id,
        reason,
        details,
        status: 'open',
    });

    res.status(201).json({ success: true });
});

// ----------------------------------------------------------------------------
// DELETE-CASCADE (schema §3C / §6). There is no message- or attachment-delete endpoint
// in the frozen MVP/P1-A surface, so the only live reclamation path is the orphan GC
// sweep of never-bound uploads — IMPLEMENTED in backend/jobs/chatAttachmentSweep.js and
// started from the server bootstrap (security F2). It removes the GridFS bytes via
// store.remove(storageKey) and then deletes the ChatAttachment row. When a future Phase-2
// delete-for-everyone / hard-delete endpoint lands, it MUST likewise call
// store.remove(attachment.storageKey) for each affected bound attachment AFTER the DB
// delete — Mongo does not cascade to the GridFS bytes.
// ----------------------------------------------------------------------------
