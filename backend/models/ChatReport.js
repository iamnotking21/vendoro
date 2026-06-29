const mongoose = require('mongoose');

// F9 real-time chat — the trust & safety REPORT entity (strategy §5.1 / api §9-B).
//
// STANDALONE collection, NOT flags-on-Conversation. Locked by the platform owner for
// three reasons consistent with notificationModel's standalone rationale:
//   1. Unbounded growth — a single abusive thread can accrue many reports over time;
//      embedding a reports[] array on Conversation would grow without bound on a
//      hot, frequently-rewritten document (lastMessage/unread churn) and creep toward
//      the 16MB ceiling. A collection scales independently.
//   2. Independent lifecycle + write owner — reports are created by the report
//      endpoint and mutated by an ADMIN review queue (status transitions), a totally
//      different write owner and cadence than the conversation's message flow.
//   3. Query shape — "admin review queue, oldest-open first" and "all reports for a
//      conversation" are first-class indexed reads that want their own collection.
//
// Block enforcement is SEPARATE from this collection: it lives on Conversation.blocked
// (a fast per-send precondition check); ChatReport is the audit/review record.

const chatReportSchema = new mongoose.Schema({
    // The conversation the report is filed against. Required — every report is scoped
    // to exactly one thread. Reference (not embed): the conversation has an independent
    // lifecycle and is never modified by filing a report.
    conversation: {
        type: mongoose.Schema.ObjectId,
        ref: 'Conversation',
        required: true,
    },
    // WHICH side of the conversation is being reported. In the customer↔support MVP a
    // customer reports the support desk and (later) support reports a customer. Kept as
    // a coarse enum rather than a participant pointer because the shared-Support party
    // has user:null and cannot be named by id (mirrors the senderRole+optional senderUser
    // split in Message). Values match the chat-domain party `role` enum exactly
    // ('customer'/'support') so the reported-party axis never drifts from Conversation
    // participants / Message.senderRole. (The legacy supportTicketModel uses 'user'; the
    // new chat domain deliberately does not couple to it.)
    reportedRole: {
        type: String,
        required: true,
        enum: ['customer', 'support'],
    },
    // The specific User reported, WHEN KNOWN. null for the shared-Support identity (no
    // per-agent accounts in MVP) — exactly the user:null convention used across the chat
    // models. Per-agent attribution later just fills this in; no shape change.
    reportedUser: {
        type: mongoose.Schema.ObjectId,
        ref: 'User',
        default: null,
    },
    // WHO filed the report. Always a real User (the report endpoint is owner-scoped to
    // an authenticated caller). Required.
    reporter: {
        type: mongoose.Schema.ObjectId,
        ref: 'User',
        required: true,
    },
    // Canonical report reason. Frozen enum so the api §3.8 `reason` field stops guessing
    // (strategy §5.1). 'other' is the catch-all paired with free-text `details`.
    reason: {
        type: String,
        required: true,
        enum: ['spam', 'abuse', 'harassment', 'other'],
    },
    // Optional free-text context. Capped at 2000 (matches api §3.8 `details` ≤2000).
    // Trimmed; server-stored as a plain string (producer owns XSS-safe rendering, same
    // discipline as notificationModel.link).
    details: {
        type: String,
        trim: true,
        maxlength: 2000,
        default: '',
    },
    // Admin review lifecycle. 'open' on file; an admin moves it through
    // reviewing → actioned | dismissed. Drives the review-queue index below.
    status: {
        type: String,
        enum: ['open', 'reviewing', 'actioned', 'dismissed'],
        default: 'open',
    },
}, {
    // Reports are mutable (status transitions during review). timestamps gives
    // createdAt + updatedAt with no manual bookkeeping; createdAt is the review-queue
    // sort key (oldest-open first).
    timestamps: true,
});

// Q1 — admin review queue: filter by status, oldest-first within a status (FIFO triage).
// equality status → sort createdAt. Mirrors notificationModel's { user, createdAt } and
// supportTicket's status-scoped reads.
chatReportSchema.index({ status: 1, createdAt: -1 });

// Q2 — "all reports filed against this conversation" (the per-thread report history an
// admin sees when reviewing a flagged conversation). equality conversation.
chatReportSchema.index({ conversation: 1 });

// Single public JSON shape — the ONLY shape sent to the client/admin and reused by any
// SSE/review frame, so live and fetched rows are byte-identical (notificationModel /
// Conversation / Message "one serialize() shape" discipline). This is the sync contract
// downstream (api-architect / backend-engineer) binds to.
chatReportSchema.methods.serialize = function () {
    return {
        id: this._id.toString(),
        conversation: this.conversation.toString(),
        reportedRole: this.reportedRole,
        reportedUser: this.reportedUser ? this.reportedUser.toString() : null,
        reporter: this.reporter.toString(),
        reason: this.reason,
        details: this.details,
        status: this.status,
        createdAt: this.createdAt,
        updatedAt: this.updatedAt,
    };
};

module.exports = mongoose.model('ChatReport', chatReportSchema);
