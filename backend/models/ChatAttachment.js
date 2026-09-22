const mongoose = require('mongoose');

// F9 P1-A — the ATTACHMENT backing-store + authorization record. Standalone collection
// (same rationale as ChatReport in schema §3A): it must exist and be authz-checkable on
// its own GET /api/v1/chat/attachments/:id download BEFORE any message references it.
// The upload flow is TWO-PHASE — POST /chat/attachments uploads the bytes and returns an
// id, THEN a later POST .../messages binds that id to a message. An embedded
// Message.attachments[] cannot answer "who may read id X" at upload time (no message yet
// exists), so the uploader + bound-state live here; Message.attachments[] embeds only the
// immutable PUBLIC SNAPSHOT (see backend/models/Message.js, attachmentSnapshotSchema).
//
// Bytes are NOT stored here — only metadata + an opaque storage handle. Storage target is
// GridFS (owner-confirmed, self-hosted, no SaaS): `storageKey` is the GridFS file _id
// (hex string). String type keeps the record storage-agnostic (a future disk/cloud
// adapter sets the same field) and parallels the repo's existing `public_id` convention
// on User.avatar / Product.images. `storageKey` is INTERNAL — never serialized.
const chatAttachmentSchema = new mongoose.Schema({
    // WHO uploaded it. Kept for the unbound-preview authz window (api §P1-A.6.4 rule 1):
    // an uploader may GET their own not-yet-sent attachment. Once bound, the MESSAGE
    // carries sender identity (senderRole:'support', senderUser:null per §9-A) — these
    // uploader fields NEVER appear in any serialized output.
    uploaderUser: {
        type: mongoose.Schema.ObjectId,
        ref: 'User',
        required: true,
    },
    // Drives the send-time bind check (api §P1-A.3 #5): a customer send may only bind
    // its own uploads; an admin send may only bind `uploaderRole:'support'` uploads.
    uploaderRole: {
        type: String,
        enum: ['customer', 'support'],
        required: true,
    },
    // Derived from the validated mimeType at upload: 'image', 'video' (P2-D), 'audio' (P3),
    // or 'file'.
    type: {
        type: String,
        enum: ['image', 'video', 'audio', 'file'],
        required: true,
    },
    // INTERNAL backing-store handle — the GridFS file _id (hex). NEVER serialized.
    storageKey: {
        type: String,
        required: true,
    },
    // Server-validated (magic-byte sniffed) content type, from the allowlist (api
    // §P1-A.5). Never the raw client-declared header.
    mimeType: {
        type: String,
        required: true,
    },
    // Sanitized basename for display + the download Content-Disposition.
    filename: {
        type: String,
        required: true,
        trim: true,
        maxlength: 255,
    },
    size: {
        type: Number,
        required: true,
        min: 0,
    },
    // Pixel dimensions for images (lets the client reserve layout / avoid CLS); null for
    // non-image files.
    width: { type: Number, default: null },
    height: { type: Number, default: null },
    // BIND STATE. All null until a send binds the attachment to a message (api §P1-A.3
    // #7). `conversation` is the authz anchor for the bound-download rules (§P1-A.6.4
    // rules 2 & 3); `boundAt` is the replay/reuse guard — a bound attachment cannot be
    // re-attached to another message.
    conversation: {
        type: mongoose.Schema.ObjectId,
        ref: 'Conversation',
        default: null,
    },
    message: {
        type: mongoose.Schema.ObjectId,
        ref: 'Message',
        default: null,
    },
    boundAt: {
        type: Date,
        default: null,
    },
}, {
    // createdAt is the orphan-sweep sort key (never-bound uploads); updatedAt is free.
    timestamps: true,
});

// GC sweep of unbound / orphaned uploads: find rows still unbound past a TTL cutoff, e.g.
// deleteMany({ boundAt: null, createdAt: { $lt: cutoff } }). equality boundAt -> range
// createdAt. The download-resolve and the send-time bind check both load by `_id`
// (findById), already covered by the default _id index — no extra index needed for them.
chatAttachmentSchema.index({ boundAt: 1, createdAt: 1 });

// The ONE public shape — returned by the upload 201 AND the exact snapshot embedded in
// Message.attachments[] (so a freshly-uploaded attachment and one read back inside a
// message are byte-identical). `storageKey`, the uploader fields, and the bind state are
// INTERNAL and never exposed. `url` is same-origin and derived from `_id`; the client
// never sees the backing store. Mirrors the Message.serialize() one-shape discipline.
chatAttachmentSchema.methods.serialize = function () {
    return {
        id: this._id.toString(),
        type: this.type,
        url: `/api/v1/chat/attachments/${this._id.toString()}`,
        filename: this.filename,
        mimeType: this.mimeType,
        size: this.size,
        width: this.width != null ? this.width : null,
        height: this.height != null ? this.height : null,
    };
};

module.exports = mongoose.model('ChatAttachment', chatAttachmentSchema);
