const mongoose = require('mongoose');

// F9 real-time chat — the MESSAGE entity. Standalone collection (NOT embedded capped
// subdocs on the conversation), so EVERY message has its own _id. This is the single
// biggest schema fix over SupportTicket.replies[]: per-message _id is what makes read
// receipts, edit, delete-for-everyone, reactions and quote-replies possible, and the
// thread grows without bound (cursor pagination) instead of hitting a 100-message cap
// or the 16MB document ceiling (notificationModel's standalone-collection precedent).

// Per-recipient read receipt. Embedded + bounded by participant count (<= 1 in MVP
// 1:1). This array is the SOURCE OF TRUTH for "who has read this"; the top-level
// `status` is the denormalized rollup derived from it for fast sender-side tick
// rendering. Group conversations (Phase 3) populate one entry per recipient.
const receiptSchema = new mongoose.Schema({
    // null = the shared "Support" identity (MVP). Real agent id when per-agent lands.
    user: { type: mongoose.Schema.ObjectId, ref: 'User', default: null },
    role: { type: String, enum: ['customer', 'support'], required: true },
    at: { type: Date, default: Date.now },
}, { _id: false });

// ATTACHMENT SNAPSHOT — ACTIVATED 2026-06-30 for P1-A (image + file sharing).
// See docs/F9-chat-schema-contract.md §3B and docs/F9-chat-api-contract.md §P1-A.
//
// This is the EMBEDDED, DENORMALIZED PUBLIC SNAPSHOT of a ChatAttachment, captured at
// send time. It is the read-optimization half of a two-collection design:
//   - bytes + uploader + bind-state live ONLY on the standalone `ChatAttachment`
//     collection (backend/models/ChatAttachment.js) — the upload/authz record that must
//     exist BEFORE any message references it (two-phase upload->send flow);
//   - this snapshot embeds only the display fields so message-history reads stay
//     JOIN-FREE on the hot `{ conversation, _id }` pagination path (no per-message
//     populate). Nothing here is mutated after the send.
// `_id:false` — the snapshot has NO id of its own; the public `id` (and the serve
// `:id`) is the referenced ChatAttachment `_id`, stored in `attachment`. The serialized
// `url` is DERIVED from it: /api/v1/chat/attachments/<attachment>. `storageKey` and the
// uploader fields are NEVER duplicated here (they stay internal on ChatAttachment).
const attachmentSnapshotSchema = new mongoose.Schema({
    // Link to the canonical ChatAttachment — this IS the public `id` and the serve `:id`.
    attachment: {
        type: mongoose.Schema.ObjectId,
        ref: 'ChatAttachment',
        required: true,
    },
    type: { type: String, enum: ['image', 'video', 'audio', 'file'], required: true },
    filename: { type: String, required: true, trim: true, maxlength: 255 },
    mimeType: { type: String, required: true },
    size: { type: Number, required: true, min: 0 },
    width: { type: Number, default: null },
    height: { type: Number, default: null },
}, { _id: false });

// Per-message attachment cap. SCHEMA BACKSTOP only — the AUTHORITATIVE limit is the api
// upload contract's `maxItems:10` (api §P1-A.3). Keep in sync; this guards the DB even if
// a caller bypasses the controller, and bounds the array so the Message doc stays far
// below the 16MB ceiling (snapshots are metadata only, no bytes).
const MAX_ATTACHMENTS = 10;
const withinAttachmentCap = (arr) => !Array.isArray(arr) || arr.length <= MAX_ATTACHMENTS;

// P1-C quote-reply DENORMALIZED preview — ACTIVATED 2026-06-30. A bounded snapshot of
// the replied-to message (sender + short body + kind) embedded on the replying message at
// send time, so message history renders the quoted line WITHOUT a populate/join on the hot
// `{ conversation, _id }` pagination path (mirrors the Conversation.lastMessage
// denormalization). The canonical reference lives in `replyTo`; this is the display half.
// `_id:false` — it carries no id of its own. Null when the message is not a reply.
const replyPreviewSchema = new mongoose.Schema({
    senderRole: { type: String, enum: ['customer', 'support'], required: true },
    type: { type: String, enum: ['text', 'image', 'file', 'system'], default: 'text' },
    body: { type: String, default: '', maxlength: 200 },
}, { _id: false });

// Phase 2 reaction. Bounded by participant count. Designed now, unused in MVP.
const reactionSchema = new mongoose.Schema({
    user: { type: mongoose.Schema.ObjectId, ref: 'User', default: null },
    role: { type: String, enum: ['customer', 'support'], required: true },
    emoji: { type: String, required: true },
    at: { type: Date, default: Date.now },
}, { _id: false });

const messageSchema = new mongoose.Schema({
    // Parent conversation. Required; every read is scoped by it. The reference (not an
    // embed) is what keeps the thread unbounded and independently writable.
    conversation: {
        type: mongoose.Schema.ObjectId,
        ref: 'Conversation',
        required: true,
    },
    // WHO sent it. `senderRole` is ALWAYS set. `senderUser` is the customer's id for
    // customer messages and NULL for the shared Support identity in MVP. Per-agent
    // support is a non-breaking upgrade: set senderUser to the agent's User id, role
    // stays 'support'. This split (role + optional identity) is exactly why 'support'
    // can become a specific agent later with no migration.
    senderRole: {
        type: String,
        required: true,
        enum: ['customer', 'support'],
    },
    senderUser: {
        type: mongoose.Schema.ObjectId,
        ref: 'User',
        default: null,
    },
    // Extensible message kind. MVP emits only 'text'; 'system' is for join/close
    // notices. 'image'/'file' are ACTIVATED in P1-A and pair with a non-empty
    // attachments[] — the enum already allowed them (pre-provisioned at MVP), so
    // activation needs NO enum migration. The send controller DERIVES this from the
    // bound attachments (api §P1-A.3 #4): all-image -> 'image', any non-image -> 'file'.
    type: {
        type: String,
        enum: ['text', 'image', 'video', 'audio', 'file', 'system'],
        default: 'text',
    },
    body: {
        type: String,
        trim: true,
        maxlength: 5000,
        default: '',
    },
    // Sender-facing delivery ROLLUP. Single source for the ticks in a 1:1 thread;
    // receipts[] is the per-recipient truth it is derived from. Monotonic forward-only:
    // sent -> delivered -> read.
    status: {
        type: String,
        enum: ['sent', 'delivered', 'read'],
        default: 'sent',
    },
    deliveredAt: { type: Date, default: null },
    readAt: { type: Date, default: null },
    // Per-recipient receipts (group-ready). MVP holds at most one entry.
    receipts: {
        type: [receiptSchema],
        default: [],
    },
    // P1-C quote-reply: reference to another Message in the SAME conversation. The
    // controller enforces same-conversation membership at send time (a cross-conversation
    // replyTo is a 400). `replyPreview` carries the denormalized display snapshot.
    replyTo: {
        type: mongoose.Schema.ObjectId,
        ref: 'Message',
        default: null,
    },
    replyPreview: {
        type: replyPreviewSchema,
        default: null,
    },
    // ACTIVATED P1-A. Embedded immutable PUBLIC SNAPSHOTS of bound ChatAttachments
    // (denormalized for join-free history reads). Bounded by MAX_ATTACHMENTS; metadata
    // only (no bytes), so it never approaches the 16MB ceiling. An attachment message
    // carries type 'image'|'file' and MAY have an empty body (attachment-only).
    attachments: {
        type: [attachmentSnapshotSchema],
        default: [],
        validate: [withinAttachmentCap, `attachments exceeds the ${MAX_ATTACHMENTS}-per-message cap`],
    },
    reactions: { type: [reactionSchema], default: [] },
    // Edit tracking. `editedAt` is set when the body is changed in place (Phase 2
    // edit); MVP never sets it. We deliberately do NOT keep an unbounded edit-history
    // array — only the marker timestamp.
    editedAt: { type: Date, default: null },
    // P2-C — set when this message was created by forwarding another message's content
    // (body + attachment snapshots) into a conversation. Display-only marker.
    forwarded: { type: Boolean, default: false },
    // Soft delete. `deletedFor` = per-user "delete for me" (the history query excludes
    // any message whose deletedFor contains the viewer). `deletedForEveryone` +
    // `deletedAt` = Phase 2 retract. Bounded array (<= participant count).
    deletedFor: {
        type: [mongoose.Schema.ObjectId],
        default: [],
    },
    deletedForEveryone: { type: Boolean, default: false },
    deletedAt: { type: Date, default: null },
}, {
    // Messages are mutable (status transitions, edit, reactions). timestamps gives
    // createdAt + updatedAt with no manual bookkeeping; createdAt is the wall-clock the
    // client renders and _id is the pagination cursor (see index below).
    timestamps: true,
});

// Q5 — paginate a thread, NEWEST FIRST, by cursor. equality conversation -> sort _id
// desc. _id is monotonic (an ObjectId embeds its creation time) so it is BOTH the sort
// key AND the pagination cursor: `find({ conversation, _id: { $lt: cursor } })
// .sort({ _id: -1 }).limit(n)`. No separate createdAt index is needed. THE hot read.
messageSchema.index({ conversation: 1, _id: -1 });

// Q6 — "mark the OTHER party's messages as read" (updateMany) and the unread backstop
// count. equality conversation -> equality senderRole -> equality status, e.g.
// updateMany({ conversation, senderRole: <other>, status: { $ne: 'read' } }, ...).
messageSchema.index({ conversation: 1, senderRole: 1, status: 1 });

// Q7 (P2-A) — full-text search within a conversation's messages. One text index per
// collection (the Conversation text index covers subjects/last-message; this is the
// Message-body counterpart). Always combined with an equality `conversation` filter, so it
// scans only the thread's matches. `deletedForEveryone`/`deletedFor` are applied as
// post-filters on top of the $text match.
messageSchema.index({ body: 'text' });

// NOTE (P1-A): NO index on attachments[] is needed. The attachment download endpoint
// GET /api/v1/chat/attachments/:id resolves the standalone ChatAttachment by its _id
// (findById — default _id index) and authorizes via ChatAttachment.conversation; it
// never scans Message by an embedded attachment id. The embedded snapshot is read-only
// display data carried on the hot `{ conversation, _id }` path.

// Single public JSON shape — the ONLY shape sent to the client, and the SAME object the
// SSE `message` frame carries, so a live-pushed message and a fetched message are
// byte-identical (notificationModel.serialize discipline; prevents field-name drift
// between the REST contract and the realtime contract). `deletedFor` is internal and
// intentionally NOT exposed (it is applied as a query filter server-side).
messageSchema.methods.serialize = function () {
    // P2 delete-for-everyone TOMBSTONE: the original body/attachments/reactions are RETAINED
    // in the document for compliance/audit (never purged), but masked out of every public
    // serialization. Clients render a "this message was deleted" placeholder off
    // `deletedForEveryone`. Identity + timestamps stay so the thread keeps its shape.
    if (this.deletedForEveryone) {
        return {
            id: this._id.toString(),
            conversation: this.conversation.toString(),
            senderRole: this.senderRole,
            senderUser: this.senderUser ? this.senderUser.toString() : null,
            type: this.type,
            body: '',
            status: this.status,
            deliveredAt: this.deliveredAt,
            readAt: this.readAt,
            receipts: [],
            replyTo: this.replyTo ? this.replyTo.toString() : null,
            replyPreview: null,
            attachments: [],
            reactions: [],
            editedAt: null,
            forwarded: false,
            deletedForEveryone: true,
            deletedAt: this.deletedAt,
            createdAt: this.createdAt,
            updatedAt: this.updatedAt,
        };
    }
    return {
        id: this._id.toString(),
        conversation: this.conversation.toString(),
        senderRole: this.senderRole,
        senderUser: this.senderUser ? this.senderUser.toString() : null,
        type: this.type,
        body: this.body,
        status: this.status,
        deliveredAt: this.deliveredAt,
        readAt: this.readAt,
        receipts: this.receipts.map((r) => ({
            role: r.role,
            user: r.user ? r.user.toString() : null,
            at: r.at,
        })),
        replyTo: this.replyTo ? this.replyTo.toString() : null,
        // P1-C denormalized quote-reply preview (null when not a reply). The client renders
        // this directly above the bubble without resolving `replyTo` against loaded history.
        replyPreview: this.replyPreview && this.replyPreview.senderRole
            ? {
                senderRole: this.replyPreview.senderRole,
                type: this.replyPreview.type,
                body: this.replyPreview.body,
            }
            : null,
        // Public attachment shape (the P1-A sync contract — api §P1-A.0 + FE). Derived
        // from the embedded snapshot: `id`/`url` come from the ChatAttachment ref;
        // display fields are the denormalized snapshot. Storage-internal fields
        // (storageKey, uploader, bind-state) live on ChatAttachment, NEVER here.
        attachments: this.attachments.map((a) => {
            const id = a.attachment.toString();
            return {
                id,
                type: a.type,
                url: `/api/v1/chat/attachments/${id}`,
                filename: a.filename,
                mimeType: a.mimeType,
                size: a.size,
                width: a.width != null ? a.width : null,
                height: a.height != null ? a.height : null,
            };
        }),
        reactions: this.reactions.map((r) => ({
            role: r.role,
            user: r.user ? r.user.toString() : null,
            emoji: r.emoji,
            at: r.at,
        })),
        editedAt: this.editedAt,
        forwarded: !!this.forwarded,
        deletedForEveryone: this.deletedForEveryone,
        createdAt: this.createdAt,
        updatedAt: this.updatedAt,
    };
};

module.exports = mongoose.model('Message', messageSchema);
