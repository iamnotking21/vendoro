const mongoose = require('mongoose');

// Embedded thread message. Bounded, read-with-parent, lifecycle tied to the ticket.
const ticketReplySchema = new mongoose.Schema({
    author: {
        type: String,
        required: true,
        enum: ['user', 'support'],
    },
    message: {
        type: String,
        required: true,
        trim: true,
        maxlength: 2000,
    },
    at: {
        type: Date,
        default: Date.now,
    },
}, { _id: false });

const supportTicketSchema = new mongoose.Schema({
    // Required: tickets are an authenticated-only flow.
    user: {
        type: mongoose.Schema.ObjectId,
        ref: 'User',
        required: true,
    },
    subject: {
        type: String,
        required: [true, 'Please enter a subject'],
        trim: true,
        maxlength: 150,
    },
    category: {
        type: String,
        required: true,
        enum: ['order', 'payment', 'product', 'account', 'other'],
    },
    // Optional deep-link to an order. Reference, not snapshot: independent lifecycle.
    orderId: {
        type: mongoose.Schema.ObjectId,
        ref: 'Order',
        default: null,
    },
    message: {
        type: String,
        required: [true, 'Please describe your issue'],
        trim: true,
        maxlength: 2000,
    },
    status: {
        type: String,
        enum: ['open', 'in_progress', 'resolved', 'closed'],
        default: 'open',
    },
    priority: {
        type: String,
        enum: ['low', 'medium', 'high'],
        default: 'medium',
    },
    // Embedded thread. Cap length in the controller (see design note).
    replies: {
        type: [ticketReplySchema],
        default: [],
    },
}, {
    // The one justified deviation from the explicit-createdAt convention: a ticket is
    // mutable (replies/status), so an auto-maintained updatedAt drives "sort by last
    // activity". timestamps gives createdAt + updatedAt with no manual bookkeeping.
    timestamps: true,
});

// E2 — "list my tickets" by most recent activity. Equality user, sort updatedAt.
supportTicketSchema.index({ user: 1, updatedAt: -1 });

// E3 — "my tickets filtered by status", recent first. equality -> equality -> sort.
supportTicketSchema.index({ user: 1, status: 1, updatedAt: -1 });

// E5 — admin queue (optional): open/high-priority first, then oldest-waiting.
supportTicketSchema.index({ status: 1, priority: 1, createdAt: -1 });

module.exports = mongoose.model('SupportTicket', supportTicketSchema);
