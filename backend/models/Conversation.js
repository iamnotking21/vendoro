const mongoose = require('mongoose');

// F9 real-time chat — the CONVERSATION entity (customer <-> support, 1:1 in MVP).
//
// Standalone collection that COEXISTS with SupportTicket (it is neither migrated nor
// modified). A Conversation is participant-based, not ticket-shaped: it has no
// subject/category/priority lifecycle — it is a live message thread. Messages live in
// their OWN collection (./Message.js), never embedded here, so the thread grows
// unbounded without bloating this doc or marching toward the 16MB ceiling — the
// explicit fix for the SupportTicket embedded-replies 100-cap.

// Per-participant VIEW of a conversation. Embedded + bounded (exactly two parties in
// MVP; a small internal agent group later), read-with-parent, lifecycle tied to the
// conversation. This is where per-party unread + last-read watermarks live so "list my
// conversations with unread badges" is a single indexed read with NO fan-out into the
// Message collection.
const participantSchema = new mongoose.Schema({
    // The User behind this party. NULL = the shared "Support" identity — MVP has no
    // per-agent accounts. Per-agent support is a NON-breaking upgrade: populate this
    // with the agent's User id and leave `role` as 'support'. No shape change, no
    // migration. Customer participants always carry their real User id.
    user: {
        type: mongoose.Schema.ObjectId,
        ref: 'User',
        default: null,
    },
    role: {
        type: String,
        required: true,
        enum: ['customer', 'support'],
    },
    // Denormalized per-party unread counter. Incremented for the NON-sender on each new
    // message, reset to 0 when this party marks the conversation read. Eliminates a
    // per-render countDocuments() on Message. Write contention is bounded (1:1, human
    // cadence) so the hot-document risk is negligible at MVP scale.
    unreadCount: {
        type: Number,
        default: 0,
        min: 0,
    },
    // Read watermark: the newest message this party has read, and when. Drives receipt
    // computation and "mark read up to here".
    lastReadMessageId: {
        type: mongoose.Schema.ObjectId,
        ref: 'Message',
        default: null,
    },
    lastReadAt: {
        type: Date,
        default: null,
    },
    // Phase 2 per-party mute/snooze of notifications. Designed now, unused in MVP.
    notificationsMuted: {
        type: Boolean,
        default: false,
    },
}, { _id: false });

// Denormalized snapshot of the newest message, for the conversation-list row and
// last-message text search WITHOUT a join into the Message collection. SERVER-BUILT on
// every send; never client-supplied. Kept to scalars — do NOT grow it into an array or
// it reintroduces unbounded growth at the field level.
const lastMessageSchema = new mongoose.Schema({
    messageId: { type: mongoose.Schema.ObjectId, ref: 'Message', default: null },
    body: { type: String, default: '', maxlength: 5000 },
    type: { type: String, default: 'text' },
    // null is the legitimate "no message yet" state of this denormalized snapshot
    // (the conversation is created with an empty lastMessage subdoc — `default: () => ({})`
    // below — before the first message). null MUST be in the enum or every brand-new
    // conversation fails validation on save. serialize() treats a subdoc with no
    // messageId as lastMessage:null, so this never reaches the client.
    senderRole: { type: String, enum: ['customer', 'support', null], default: null },
    senderUser: { type: mongoose.Schema.ObjectId, ref: 'User', default: null },
    at: { type: Date, default: null },
    // P2 — set when the denormalized last message is retracted (delete-for-everyone) so the
    // conversation-list preview shows a "deleted" placeholder instead of stale content.
    deleted: { type: Boolean, default: false },
}, { _id: false });

const conversationSchema = new mongoose.Schema({
    // The customer side of a customer<->support conversation. Required and denormalized
    // to the top level (it is also present inside participants[]) because it is THE
    // ownership + primary-query scope: "list my conversations" is keyed on it. 1:1 only
    // in MVP, so exactly one customer per conversation.
    customer: {
        type: mongoose.Schema.ObjectId,
        ref: 'User',
        required: true,
    },
    // Exactly two parties in MVP: { role:'customer', user:<id> } and
    // { role:'support', user:null }. An array (rather than two fixed fields) so internal
    // agent groups (Phase 3) need no reshape.
    participants: {
        type: [participantSchema],
        default: [],
    },
    // Optional human label, e.g. carried from the originating ticket. Text-searchable.
    subject: {
        type: String,
        trim: true,
        maxlength: 150,
        default: null,
    },
    status: {
        type: String,
        enum: ['open', 'closed'],
        default: 'open',
    },
    // Admin-side trust & safety block (api §4.7, strategy §3.6). When true, a blocked
    // customer's send (§3.5) is rejected with 403 — checked as a fast precondition on
    // the conversation doc itself, NO join into ChatReport. Set/cleared only by an admin
    // via PATCH /admin/chat/conversations/:id { blocked }. `blockedAt` records WHEN the
    // block was applied (null while unblocked) for the audit trail. The detailed report
    // record lives in the standalone ChatReport collection; this pair is the enforcement
    // flag, kept here precisely so the send precondition is a single-document read.
    blocked: {
        type: Boolean,
        default: false,
    },
    blockedAt: {
        type: Date,
        default: null,
    },
    lastMessage: {
        type: lastMessageSchema,
        default: () => ({}),
    },
    // Bumped ONLY on a new message — never on read-receipt / typing / presence writes —
    // so the activity sort is not polluted by receipt churn. This is precisely why we
    // sort the conversation list on `lastMessageAt` and NOT on the timestamps
    // `updatedAt` (which moves on every unread/read mutation).
    lastMessageAt: {
        type: Date,
        default: null,
    },
    // COEXIST (not migrate) with SupportTicket: optional back-link to the ticket a
    // conversation grew from. Reference with independent lifecycle; the ticket doc is
    // never touched.
    relatedTicket: {
        type: mongoose.Schema.ObjectId,
        ref: 'SupportTicket',
        default: null,
    },
    // P1-D per-user conversation management — ACTIVATED 2026-06-30. Bounded arrays
    // (<= participant count) of the User ids who have pinned / archived / deleted-for-me
    // this conversation. Per-user so the customer's view never mutates the support side.
    // `deletedFor` is a SOFT delete-for-me ONLY: a support transcript is an audit record
    // and is NEVER hard-deleted (strategy §3 / schema delete-cascade note) — the list query
    // just excludes conversations whose `deletedFor` contains the viewer (mirrors
    // Message.deletedFor[]). Per-user MUTE lives on the participant (notificationsMuted).
    archivedFor: {
        type: [mongoose.Schema.ObjectId],
        default: [],
    },
    pinnedFor: {
        type: [mongoose.Schema.ObjectId],
        default: [],
    },
    deletedFor: {
        type: [mongoose.Schema.ObjectId],
        default: [],
    },
}, {
    // Conversation is mutable (lastMessage, unread, status). timestamps gives
    // createdAt + updatedAt with no manual bookkeeping. NOTE: activity sort uses the
    // dedicated lastMessageAt, not updatedAt (see field comment above).
    timestamps: true,
});

// Q1 — "list my conversations, most recent activity first" (the customer's chat list).
// equality customer -> sort lastMessageAt desc. THE primary read; mirrors
// supportTicket's { user, updatedAt } and orderModel's { user, createdAt }.
conversationSchema.index({ customer: 1, lastMessageAt: -1 });

// Q2 — shared Support agent inbox: conversations by status, most recent first.
// equality status -> sort lastMessageAt desc.
conversationSchema.index({ status: 1, lastMessageAt: -1 });

// Q3 — conversation search by subject / last-message text. ONE text index per
// collection covers "search my conversations". Participant search (find a customer's
// conversation) is served by the { customer, lastMessageAt } index above: resolve the
// User by name -> id -> equality, no separate index needed.
conversationSchema.index({ subject: 'text', 'lastMessage.body': 'text' });

// Q4 — find-or-create race guard: AT MOST ONE open conversation per customer in MVP
// (single shared support identity => no topic fan-out, one live thread per customer).
// PARTIAL + unique so closed conversations do not occupy the unique key and a customer
// can start a fresh thread after one is closed. When per-agent routing arrives this can
// be dropped or re-scoped without touching documents.
conversationSchema.index(
    { customer: 1 },
    { unique: true, partialFilterExpression: { status: 'open' } }
);

// Single public JSON shape — the ONLY shape sent to the client and reused by any SSE
// conversation frame, so live and fetched rows are byte-identical (notificationModel's
// "one shape" discipline). Pass the viewer's User id to surface THAT party's unread
// count at the top level; the shared-support inbox reads the support participant
// directly instead.
conversationSchema.methods.serialize = function (viewerUserId) {
    const viewer = viewerUserId ? viewerUserId.toString() : null;
    const mine = viewer
        ? this.participants.find((p) => p.user && p.user.toString() === viewer)
        : null;

    // P1-D per-viewer management flags. Computed against the viewer id (the customer in
    // their own list). The shared-support inbox passes null, so these are all false there
    // (support does not pin/archive/mute/delete per-user in MVP).
    const inList = (arr) => !!(viewer && Array.isArray(arr) && arr.some((u) => u && u.toString() === viewer));
    const pinned = inList(this.pinnedFor);
    const archived = inList(this.archivedFor);
    const muted = !!(mine && mine.notificationsMuted);

    const lm = this.lastMessage && this.lastMessage.messageId
        ? {
            id: this.lastMessage.messageId.toString(),
            body: this.lastMessage.deleted ? '' : this.lastMessage.body,
            type: this.lastMessage.type,
            senderRole: this.lastMessage.senderRole,
            senderUser: this.lastMessage.senderUser ? this.lastMessage.senderUser.toString() : null,
            at: this.lastMessage.at,
            deleted: !!this.lastMessage.deleted,
        }
        : null;

    return {
        id: this._id.toString(),
        customer: this.customer.toString(),
        subject: this.subject,
        status: this.status,
        blocked: this.blocked,
        participants: this.participants.map((p) => ({
            role: p.role,
            user: p.user ? p.user.toString() : null,
            unreadCount: p.unreadCount,
            lastReadMessageId: p.lastReadMessageId ? p.lastReadMessageId.toString() : null,
            lastReadAt: p.lastReadAt,
        })),
        lastMessage: lm,
        lastMessageAt: this.lastMessageAt,
        relatedTicket: this.relatedTicket ? this.relatedTicket.toString() : null,
        unreadCount: mine ? mine.unreadCount : 0,
        // P1-D per-viewer management flags (false in the shared-support inbox).
        pinned,
        archived,
        muted,
        createdAt: this.createdAt,
        updatedAt: this.updatedAt,
    };
};

module.exports = mongoose.model('Conversation', conversationSchema);
