const mongoose = require('mongoose');

const couponSchema = new mongoose.Schema({
    code: {
        type: String,
        required: [true, 'Coupon code is required'],
        unique: true,
        uppercase: true,
        trim: true,
        minlength: 3,
        maxlength: 30,
    },
    description: {
        type: String,
        trim: true,
        maxlength: 200,
        default: '',
    },
    discountType: {
        type: String,
        required: true,
        enum: ['percentage', 'flat'],
    },
    // 'percentage': 1..100 (percent). 'flat': integer rupees (> 0).
    discountValue: {
        type: Number,
        required: true,
        min: 1,
        validate: {
            validator: function (v) {
                if (this.discountType === 'percentage') return v > 0 && v <= 100;
                return v > 0; // flat
            },
            message: 'percentage must be 1..100; flat must be > 0',
        },
    },
    // Minimum cart subtotal (rupees) required to use the coupon.
    minCartValue: {
        type: Number,
        default: 0,
        min: 0,
    },
    // Caps the rupee discount for 'percentage' coupons. null = no cap.
    maxDiscountAmount: {
        type: Number,
        default: null,
        min: 0,
    },
    startsAt: {
        type: Date,
        default: Date.now,
    },
    expiresAt: {
        type: Date,
        required: true,
    },
    isActive: {
        type: Boolean,
        default: true,
    },
    // Total redemptions across ALL users. null = unlimited.
    usageLimit: {
        type: Number,
        default: null,
        min: 1,
    },
    // Canonical global redemption counter; incremented atomically at placement.
    usedCount: {
        type: Number,
        default: 0,
        min: 0,
    },
    // Redemptions allowed per user. null = unlimited.
    perUserLimit: {
        type: Number,
        default: 1,
        min: 1,
    },
    createdBy: {
        type: mongoose.Schema.ObjectId,
        ref: 'User',
        required: true,
    },
    createdAt: {
        type: Date,
        default: Date.now,
    },
});

// Unique code index is declared inline via `unique: true`. Admin "soonest
// expiring first" list + future active-window filters use this:
couponSchema.index({ expiresAt: 1 });

module.exports = mongoose.model('Coupon', couponSchema);
