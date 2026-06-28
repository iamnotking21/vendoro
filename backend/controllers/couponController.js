const Coupon = require('../models/couponModel');
const { validateCoupon } = require('../services/couponService');
const { getCartSubtotal } = require('./cartController');
const asyncErrorHandler = require('../middlewares/asyncErrorHandler');
const ErrorHandler = require('../utils/errorHandler');

// POST /api/v1/coupon/apply  { code }
// Preview only — validates against the user's SERVER cart subtotal and returns
// the discount. Does NOT redeem (no usedCount increment); that happens at order
// placement in newOrder.
exports.applyCoupon = asyncErrorHandler(async (req, res, next) => {
    const { code } = req.body;
    if (!code) return next(new ErrorHandler('Please enter a coupon code', 400));

    const subtotal = await getCartSubtotal(req.user._id);
    if (subtotal <= 0) return next(new ErrorHandler('Your cart is empty', 400));

    const { coupon, discountAmount } = await validateCoupon({
        code,
        subtotal,
        userId: req.user._id,
    });

    res.status(200).json({
        success: true,
        coupon: {
            code: coupon.code,
            description: coupon.description,
            discountType: coupon.discountType,
            discountValue: coupon.discountValue,
        },
        subtotal,
        discountAmount,
        payable: subtotal - discountAmount,
    });
});

// GET /api/v1/coupons/available  ("My Coupons")
// Lists coupons currently in their active window and not globally exhausted.
// LIMITATION: the schema tracks only a GLOBAL usedCount (no per-user redemption
// ledger), so this enforces only the global active-window + global usage cap. A
// coupon the user has already redeemed up to its perUserLimit will STILL appear
// here; applyCoupon / order placement remain the authoritative perUserLimit gate.
exports.getAvailableCoupons = asyncErrorHandler(async (req, res, next) => {
    const now = new Date();

    const coupons = await Coupon.find({
        isActive: true,
        startsAt: { $lte: now },
        expiresAt: { $gte: now },
        $expr: {
            $or: [
                { $eq: ['$usageLimit', null] },
                { $lt: ['$usedCount', '$usageLimit'] },
            ],
        },
    })
        .sort({ expiresAt: 1 }) // soonest-expiring first; index { expiresAt: 1 } exists
        .lean();

    // Whitelist projection — map explicitly, never spread the raw document, so
    // usedCount/usageLimit/perUserLimit/createdBy/_id/__v/startsAt/isActive never leak.
    const publicCoupons = coupons.map((c) => ({
        code: c.code,
        description: c.description,
        discountType: c.discountType,
        discountValue: c.discountValue,
        minCartValue: c.minCartValue,
        maxDiscountAmount: c.maxDiscountAmount,
        expiresAt: c.expiresAt,
    }));

    res.status(200).json({
        success: true,
        count: publicCoupons.length,
        coupons: publicCoupons,
    });
});

// --- Admin CRUD ---

// POST /api/v1/admin/coupon/new
exports.createCoupon = asyncErrorHandler(async (req, res, next) => {
    const coupon = await Coupon.create({ ...req.body, createdBy: req.user._id });
    res.status(201).json({ success: true, coupon });
});

// GET /api/v1/admin/coupons
exports.getAllCoupons = asyncErrorHandler(async (req, res) => {
    const coupons = await Coupon.find().sort({ expiresAt: 1 }).lean();
    res.status(200).json({ success: true, coupons });
});

// PUT /api/v1/admin/coupon/:id
exports.updateCoupon = asyncErrorHandler(async (req, res, next) => {
    let coupon = await Coupon.findById(req.params.id);
    if (!coupon) return next(new ErrorHandler('Coupon not found', 404));

    coupon = await Coupon.findByIdAndUpdate(req.params.id, req.body, {
        new: true,
        runValidators: true,
    });
    res.status(200).json({ success: true, coupon });
});

// DELETE /api/v1/admin/coupon/:id
exports.deleteCoupon = asyncErrorHandler(async (req, res, next) => {
    const coupon = await Coupon.findById(req.params.id);
    if (!coupon) return next(new ErrorHandler('Coupon not found', 404));

    await coupon.remove();
    res.status(200).json({ success: true, message: 'Coupon deleted' });
});
