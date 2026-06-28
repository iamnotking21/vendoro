const mongoose = require('mongoose');

const orderSchema = new mongoose.Schema({
    shippingInfo: {
        address: {
            type: String,
            required: true
        },
        city: {
            type: String,
            required: true
        },
        state: {
            type: String,
            required: true
        },
        country: {
            type: String,
            required: true
        },
        pincode: {
            type: Number,
            required: true
        },
        phoneNo: {
            type: Number,
            required: true
        },
    },
    orderItems: [
        {
            name: {
                type: String,
                required: true
            },
            price: {
                type: Number,
                required: true
            },
            quantity: {
                type: Number,
                required: true
            },
            image: {
                type: String,
                required: true
            },
            product: {
                type: mongoose.Schema.ObjectId,
                ref: "Product",
                required: true
            },
        },
    ],
    user: {
        type: mongoose.Schema.ObjectId,
        ref: "User",
        required: true
    },
    paymentInfo: {
        id: {
            type: String,
            required: true
        },
        status: {
            type: String,
            required: true
        },
    },
    // F3 — payment method. Default keeps every pre-F3 doc/test (all prepaid) valid.
    paymentMethod: {
        type: String,
        required: true,
        enum: ['PAYTM', 'COD'],
        default: 'PAYTM',
    },
    // Prepaid orders are paid at creation; COD has no gateway payment until
    // delivery, so paidAt is only required for non-COD orders.
    paidAt: {
        type: Date,
        required: function () { return this.paymentMethod !== 'COD'; }
    },
    totalPrice: {
        type: Number,
        required: true,
        default: 0
    },
    // Denormalized snapshot of an applied coupon so order history stays correct
    // even if the coupon is later edited/deleted. null = no coupon.
    couponCode: {
        type: String,
        uppercase: true,
        trim: true,
        default: null,
    },
    discountAmount: {
        type: Number,
        default: 0,
        min: 0,
    },
    orderStatus: {
        type: String,
        required: true,
        // F4 — full lifecycle. Cancelled/Returned are terminal.
        enum: ['Processing', 'Shipped', 'Delivered', 'Cancelled', 'Return-Requested', 'Returned'],
        default: "Processing",
    },
    // F4 — refund summary denormalized on the order for cheap guards + customer view.
    refund: {
        status: {
            type: String,
            enum: ['None', 'Pending', 'Completed'],
            default: 'None',
        },
        amount: { type: Number, default: 0 },
        method: { type: String, default: null },
        gatewayRefundId: { type: String, default: null },
        processedAt: { type: Date, default: null },
    },
    // F4 — pointer to the open/last Return for this order (null = none).
    activeReturn: {
        type: mongoose.Schema.ObjectId,
        ref: 'Return',
        default: null,
    },
    deliveredAt: Date,
    shippedAt: Date,
    cancelledAt: Date,
    returnedAt: Date,
    createdAt: {
        type: Date,
        default: Date.now
    },
});

// User order history: equality on user + newest-first sort served by one index.
orderSchema.index({ user: 1, createdAt: -1 });
// Per-user coupon redemption count (couponService rule #7): index-only count.
orderSchema.index({ user: 1, couponCode: 1 });
// Checkout idempotency lookup (orderController.newOrder). Unique also enforces
// "one order per payment id" at the DB layer as a backstop to the app-level check.
orderSchema.index({ "paymentInfo.id": 1 }, { unique: true });

module.exports = mongoose.model("Order", orderSchema);