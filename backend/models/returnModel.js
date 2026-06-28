const mongoose = require('mongoose');

// A return/RMA request against a delivered order. Separate collection (not
// embedded on the order) because an order can have multiple return attempts,
// returns have their own lifecycle/audit, and admins need a first-class queue.
const returnSchema = new mongoose.Schema({
    order: {
        type: mongoose.Schema.ObjectId,
        ref: 'Order',
        required: true,
        index: true,
    },
    user: {
        type: mongoose.Schema.ObjectId,
        ref: 'User',
        required: true,
        index: true,
    },
    // Snapshot of the returned lines (full-order return for simplicity).
    items: [
        {
            product: { type: mongoose.Schema.ObjectId, ref: 'Product', required: true },
            name: String,
            price: Number,
            quantity: Number,
        },
    ],
    reason: {
        type: String,
        required: [true, 'Please provide a reason for the return'],
        trim: true,
        maxlength: 500,
    },
    status: {
        type: String,
        enum: ['Requested', 'Approved', 'Rejected'],
        default: 'Requested',
    },
    // Server-computed at approval time from the order (never client-sent).
    refundAmount: {
        type: Number,
        default: 0,
        min: 0,
    },
    refund: {
        status: { type: String, enum: ['None', 'Pending', 'Completed'], default: 'None' },
        method: { type: String, default: null },
        gatewayRefundId: { type: String, default: null },
        processedAt: { type: Date, default: null },
    },
    processedBy: {
        type: mongoose.Schema.ObjectId,
        ref: 'User',
        default: null,
    },
    createdAt: {
        type: Date,
        default: Date.now,
    },
});

// Admin queue: open returns first, newest first.
returnSchema.index({ status: 1, createdAt: -1 });
// At most one OPEN ('Requested') return per order — blocks duplicate requests
// at the DB layer as a backstop to the app-level guard.
returnSchema.index(
    { order: 1 },
    { unique: true, partialFilterExpression: { status: 'Requested' } }
);

module.exports = mongoose.model('Return', returnSchema);
