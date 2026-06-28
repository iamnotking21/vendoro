const validator = require('validator');
const SellerApplication = require('../models/sellerApplicationModel');
const asyncErrorHandler = require('../middlewares/asyncErrorHandler');
const ErrorHandler = require('../utils/errorHandler');

const SELLER_STATUSES = ['pending', 'approved', 'rejected'];

// Public shape: expose `id`, never `_id`/`__v` or the internal owner ref.
const serialize = (s) => ({
    id: s._id,
    businessName: s.businessName,
    contactName: s.contactName,
    email: s.email,
    phone: s.phone,
    gstin: s.gstin,
    categories: s.categories,
    pickupCity: s.pickupCity,
    message: s.message,
    status: s.status,
    createdAt: s.createdAt,
});

// Coerce ONLY genuine strings to a trimmed string; arrays/objects/numbers become
// '' so they fail the required-check below instead of injecting a query/operator.
const str = (v) => (typeof v === 'string' ? v.trim() : '');

// POST /api/v1/seller/apply  (optional auth via attachUserIfPresent)
exports.applyAsSeller = asyncErrorHandler(async (req, res, next) => {
    const businessName = str(req.body.businessName);
    const contactName = str(req.body.contactName);
    const email = str(req.body.email).toLowerCase();
    const phone = str(req.body.phone);
    const pickupCity = str(req.body.pickupCity);

    if (!businessName || !contactName || !email || !phone || !pickupCity) {
        return next(new ErrorHandler(
            'Please provide businessName, contactName, email, phone and pickupCity', 400));
    }
    if (!validator.isEmail(email)) {
        return next(new ErrorHandler('Please enter a valid email', 400));
    }
    if (!/^[6-9]\d{9}$/.test(phone)) {
        return next(new ErrorHandler('Please enter a valid 10-digit mobile number', 400));
    }

    // Optional fields — string-coerced / array-guarded before use.
    const gstin = typeof req.body.gstin === 'string' && req.body.gstin.trim() !== ''
        ? req.body.gstin.trim().toUpperCase()
        : undefined;
    if (gstin !== undefined && !/^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/.test(gstin)) {
        return next(new ErrorHandler('Please enter a valid 15-character GSTIN', 400));
    }
    const categories = Array.isArray(req.body.categories)
        ? req.body.categories.filter((c) => typeof c === 'string').map((c) => c.trim())
        : undefined;
    const message = str(req.body.message);

    // OWNERSHIP: owner comes ONLY from the verified token. Any body.user is ignored.
    const doc = {
        user: req.user?._id ?? null,
        businessName,
        contactName,
        email,
        phone,
        pickupCity,
    };
    if (gstin !== undefined) doc.gstin = gstin;
    if (categories !== undefined) doc.categories = categories;
    if (message) doc.message = message;

    const application = await SellerApplication.create(doc);

    res.status(201).json({
        success: true,
        application: serialize(application),
    });
});

// GET /api/v1/seller/applications/mine  (auth required)
exports.getMySellerApplications = asyncErrorHandler(async (req, res) => {
    // Scoped to the authenticated user only — never a client-supplied id.
    const applications = await SellerApplication
        .find({ user: req.user._id })
        .sort({ createdAt: -1 });

    res.status(200).json({
        success: true,
        count: applications.length,
        applications: applications.map(serialize),
    });
});

// GET /api/v1/admin/seller/applications  (auth + admin)
exports.getAllSellerApplications = asyncErrorHandler(async (req, res, next) => {
    const filter = {};
    if (req.query.status !== undefined) {
        const status = str(req.query.status);
        if (!SELLER_STATUSES.includes(status)) {
            return next(new ErrorHandler('Invalid status filter', 400));
        }
        filter.status = status;
    }

    const applications = await SellerApplication.find(filter).sort({ createdAt: -1 });

    res.status(200).json({
        success: true,
        count: applications.length,
        applications: applications.map(serialize),
    });
});
