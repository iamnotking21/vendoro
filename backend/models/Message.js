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

// Phase 2 attachment descriptor. Scalars only; designed now so image/file sharing
// needs NO schema migration. Unused in MVP (type stays 'text', attachments stays []).
const attachmentSchema = new mongoose.Schema({
    url: { type: String, required: true },
    name: { type: String, default: null },
    mimeType: { type: String, default: null },
    size: { type: Number, default: null },
    width: { type: Number, default: null },
    height: { type: Number, default: null },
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
    // notices; 'image'/'file' are Phase 2 (paired with attachments[]).
    type: {
        type: String,
        enum: ['text', 'image', 'file', 'system'],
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
    // Phase 2 quote-reply: reference to another Message in the SAME conversation.
    // Designed now, unused in MVP.
    replyTo: {
        type: mongoose.Schema.ObjectId,
        ref: 'Message',
        default: null,
    },
    attachments: { type: [attachmentSchema], default: [] },
    reactions: { type: [reactionSchema], default: [] },
    // Edit tracking. `editedAt` is set when the body is changed in place (Phase 2
    // edit); MVP never sets it. We deliberately do NOT keep an unbounded edit-history
    // array — only the marker timestamp.
    editedAt: { type: Date, default: null },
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

// Single public JSON shape — the ONLY shape sent to the client, and the SAME object the
// SSE `message` frame carries, so a live-pushed message and a fetched message are
// byte-identical (notificationModel.serialize discipline; prevents field-name drift
// between the REST contract and the realtime contract). `deletedFor` is internal and
// intentionally NOT exposed (it is applied as a query filter server-side).
messageSchema.methods.serialize = function () {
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
        attachments: this.attachments,
        reactions: this.reactions.map((r) => ({
            role: r.role,
            user: r.user ? r.user.toString() : null,
            emoji: r.emoji,
            at: r.at,
        })),
        editedAt: this.editedAt,
        deletedForEveryone: this.deletedForEveryone,
        createdAt: this.createdAt,
        updatedAt: this.updatedAt,
    };
};

module.exports = mongoose.model('Message', messageSchema);
