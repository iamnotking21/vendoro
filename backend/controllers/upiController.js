const User = require('../models/userModel');
const asyncErrorHandler = require('../middlewares/asyncErrorHandler');
const ErrorHandler = require('../utils/errorHandler');

const MAX_UPI = 10;

// Public shape: expose `id`, never `_id`/`__v`. (A VPA is a public payment
// ADDRESS, not a secret — shown unmasked per the vault contract.)
const serialize = (u) => ({
    id: u._id,
    vpa: u.vpa,
    isDefault: u.isDefault,
});

// Refined VPA validator (security doc §2.5). typeof-FIRST (an array/object would
// otherwise coerce through `.test()` and get stored — the prior-wave injection
// class). Length-capped, lowercased, no consecutive dots.
const VPA_RE = /^[a-z0-9](?:[a-z0-9.\-]{0,62}[a-z0-9])?@[a-z]{2,64}$/;
function normalizeVpa(v) {
    if (typeof v !== 'string') return null;
    const vpa = v.trim().toLowerCase();
    if (vpa.length === 0 || vpa.length > 100) return null;
    if (vpa.includes('..')) return null;
    if (!VPA_RE.test(vpa)) return null;
    // Defense-in-depth (security doc §1.3): never let a PAN-shaped value be stored
    // as a UPI handle. A run of 12+ digits is not a real VPA — it's a card/account
    // number; reject so the vault can never hold one even by user error.
    if (/\d{12,}/.test(vpa)) return null;
    return vpa;
}

// GET /api/v1/upi
exports.getUpis = asyncErrorHandler(async (req, res) => {
    const user = await User.findById(req.user.id);
    res.status(200).json({
        success: true,
        upis: user.savedUpi.map(serialize),
    });
});

// POST /api/v1/upi  { vpa }
exports.addUpi = asyncErrorHandler(async (req, res, next) => {
    const vpa = normalizeVpa(req.body.vpa);
    if (!vpa) return next(new ErrorHandler('Please provide a valid UPI ID (e.g. name@bank)', 400));

    const user = await User.findById(req.user.id);

    if (user.savedUpi.length >= MAX_UPI) {
        return next(new ErrorHandler(`You can save at most ${MAX_UPI} UPI IDs`, 400));
    }
    // Dedupe (case-normalized — vpa is already lowercased).
    if (user.savedUpi.some((u) => u.vpa === vpa)) {
        return next(new ErrorHandler('This UPI ID is already saved', 409));
    }

    // First entry is always default; an explicit isDefault clears the others.
    const makeDefault = user.savedUpi.length === 0 || req.body.isDefault === true;
    if (makeDefault) user.savedUpi.forEach((u) => { u.isDefault = false; });

    user.savedUpi.push({ vpa, isDefault: makeDefault });
    await user.save();

    const created = user.savedUpi[user.savedUpi.length - 1];
    res.status(201).json({
        success: true,
        upi: serialize(created),
        upis: user.savedUpi.map(serialize),
    });
});

// PUT /api/v1/upi/:id  { vpa }  (default changes go through the dedicated endpoint)
exports.updateUpi = asyncErrorHandler(async (req, res, next) => {
    const vpa = normalizeVpa(req.body.vpa);
    if (!vpa) return next(new ErrorHandler('Please provide a valid UPI ID (e.g. name@bank)', 400));

    const user = await User.findById(req.user.id);
    // Owner-scoped subdoc lookup: a foreign/unknown id is simply not in THIS
    // user's array → null → generic 404 (no enumeration oracle).
    const upi = user.savedUpi.id(req.params.id);
    if (!upi) return next(new ErrorHandler('UPI ID not found', 404));

    // Reject a duplicate of a DIFFERENT saved entry.
    if (user.savedUpi.some((u) => u.vpa === vpa && !u._id.equals(upi._id))) {
        return next(new ErrorHandler('This UPI ID is already saved', 409));
    }

    upi.vpa = vpa;
    await user.save();

    res.status(200).json({
        success: true,
        upi: serialize(upi),
        upis: user.savedUpi.map(serialize),
    });
});

// DELETE /api/v1/upi/:id
exports.deleteUpi = asyncErrorHandler(async (req, res, next) => {
    const user = await User.findById(req.user.id);
    const upi = user.savedUpi.id(req.params.id);
    if (!upi) return next(new ErrorHandler('UPI ID not found', 404));

    const wasDefault = upi.isDefault;
    user.savedUpi.pull(upi._id);

    // Preserve the exactly-one-default invariant: if we removed the default and
    // entries remain, promote index 0.
    if (wasDefault && user.savedUpi.length > 0) {
        user.savedUpi[0].isDefault = true;
    }
    await user.save();

    res.status(200).json({
        success: true,
        upis: user.savedUpi.map(serialize),
    });
});

// PUT /api/v1/upi/:id/default
exports.setDefaultUpi = asyncErrorHandler(async (req, res, next) => {
    const user = await User.findById(req.user.id);
    const upi = user.savedUpi.id(req.params.id);
    if (!upi) return next(new ErrorHandler('UPI ID not found', 404));

    user.savedUpi.forEach((u) => { u.isDefault = false; });
    upi.isDefault = true;
    await user.save();

    res.status(200).json({
        success: true,
        upis: user.savedUpi.map(serialize),
    });
});
