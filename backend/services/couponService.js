const Coupon = require('../models/couponModel');
const Order = require('../models/orderModel');
const ErrorHandler = require('../utils/errorHandler');

// Integer-rupee discount from a validated coupon + a server-computed subtotal.
// Never returns < 0 or > subtotal (a flat coupon bigger than the cart, or
// rounding, must never produce a negative payable).
function computeDiscount(coupon, subtotal) {
    let discount;
    if (coupon.discountType === 'percentage') {
        discount = Math.round((subtotal * coupon.discountValue) / 100);
        if (coupon.maxDiscountAmount != null) {
            discount = Math.min(discount, coupon.maxDiscountAmount);
        }
    } else {
        discount = coupon.discountValue; // flat
    }
    return Math.max(0, Math.min(discount, subtotal));
}

// Read-only: runs the ordered eligibility checklist and computes the discount.
// Throws ErrorHandler on the first failing rule. No mutation. `subtotal` is
// always the server-computed cart/order subtotal — never a client-sent amount.
async function validateCoupon({ code, subtotal, userId, session }) {
    const opts = session ? { session } : {};
    const coupon = await Coupon.findOne({ code: String(code || '').toUpperCase().trim() }).session(
        session || null
    );

    if (!coupon) throw new ErrorHandler('Coupon not found', 404);
    if (!coupon.isActive) throw new ErrorHandler('This coupon is no longer available', 400);

    const now = Date.now();
    if (coupon.startsAt && coupon.startsAt.getTime() > now) {
        throw new ErrorHandler('This coupon is not yet active', 400);
    }
    if (coupon.expiresAt && coupon.expiresAt.getTime() < now) {
        throw new ErrorHandler('This coupon has expired', 400);
    }
    if (subtotal < coupon.minCartValue) {
        throw new ErrorHandler(`Minimum cart value of ₹${coupon.minCartValue} required`, 400);
    }
    if (coupon.usageLimit != null && coupon.usedCount >= coupon.usageLimit) {
        throw new ErrorHandler('This coupon has reached its usage limit', 400);
    }
    if (coupon.perUserLimit != null) {
        const userRedemptions = await Order.countDocuments(
            { user: userId, couponCode: coupon.code },
            opts
        );
        if (userRedemptions >= coupon.perUserLimit) {
            throw new ErrorHandler('You have already used this coupon', 400);
        }
    }

    return { coupon, discountAmount: computeDiscount(coupon, subtotal) };
}

// validateCoupon + the atomic guarded $inc that actually prevents oversell under
// concurrency. MUST be called inside a transaction (session). The filter and the
// $inc are one atomic document op, so two checkouts racing the last redemption:
// one matches and increments, the other's filter no longer matches and throws.
async function validateAndRedeemCoupon({ code, subtotal, userId, session }) {
    const { coupon, discountAmount } = await validateCoupon({ code, subtotal, userId, session });

    const updated = await Coupon.findOneAndUpdate(
        {
            _id: coupon._id,
            isActive: true,
            $or: [
                { usageLimit: null },
                { $expr: { $lt: ['$usedCount', '$usageLimit'] } },
            ],
        },
        { $inc: { usedCount: 1 } },
        { new: true, session }
    );

    if (!updated) {
        throw new ErrorHandler('This coupon has reached its usage limit', 400);
    }

    return { coupon: updated, discountAmount };
}

module.exports = { validateCoupon, validateAndRedeemCoupon, computeDiscount };
