const validator = require('validator');
const AdLead = require('../models/adLeadModel');
const asyncErrorHandler = require('../middlewares/asyncErrorHandler');
const ErrorHandler = require('../utils/errorHandler');

const AD_OBJECTIVES = ['awareness', 'traffic', 'conversions', 'other'];
const AD_STATUSES = ['new', 'contacted', 'closed'];

// Public shape: expose `id`, never `_id`/`__v` or the internal owner ref.
const serialize = (l) => ({
    id: l._id,
    companyName: l.companyName,
    email: l.email,
    phone: l.phone,
    monthlyBudget: l.monthlyBudget,
    objective: l.objective,
    productCategories: l.productCategories,
    message: l.message,
    status: l.status,
    createdAt: l.createdAt,
});

// Coerce ONLY genuine strings; arrays/objects become '' (injection guard).
const str = (v) => (typeof v === 'string' ? v.trim() : '');

// POST /api/v1/advertise/leads  (optional auth via attachUserIfPresent)
exports.createAdLead = asyncErrorHandler(async (req, res, next) => {
    const companyName = str(req.body.companyName);
    const email = str(req.body.email).toLowerCase();
    const phone = str(req.body.phone);
    const objective = str(req.body.objective);

    if (!companyName || !email || !phone || !objective) {
        return next(new ErrorHandler(
            'Please provide companyName, email, phone and objective', 400));
    }
    if (!validator.isEmail(email)) {
        return next(new ErrorHandler('Please enter a valid email', 400));
    }
    if (!/^[6-9]\d{9}$/.test(phone)) {
        return next(new ErrorHandler('Please enter a valid 10-digit mobile number', 400));
    }
    if (!AD_OBJECTIVES.includes(objective)) {
        return next(new ErrorHandler(
            `objective must be one of: ${AD_OBJECTIVES.join(', ')}`, 400));
    }

    // Optional fields — type-guarded before use.
    let monthlyBudget;
    if (req.body.monthlyBudget !== undefined && req.body.monthlyBudget !== null
        && req.body.monthlyBudget !== '') {
        const n = Number(req.body.monthlyBudget);
        if (!Number.isFinite(n) || n < 0) {
            return next(new ErrorHandler('monthlyBudget must be a non-negative number', 400));
        }
        monthlyBudget = n;
    }
    const productCategories = Array.isArray(req.body.productCategories)
        ? req.body.productCategories.filter((c) => typeof c === 'string').map((c) => c.trim())
        : undefined;
    const message = str(req.body.message);

    // OWNERSHIP: owner comes ONLY from the verified token. Any body.user is ignored.
    const doc = {
        user: req.user?._id ?? null,
        companyName,
        email,
        phone,
        objective,
    };
    if (monthlyBudget !== undefined) doc.monthlyBudget = monthlyBudget;
    if (productCategories !== undefined) doc.productCategories = productCategories;
    if (message) doc.message = message;

    const lead = await AdLead.create(doc);

    res.status(201).json({
        success: true,
        lead: serialize(lead),
    });
});

// GET /api/v1/admin/advertise/leads  (auth + admin)
exports.getAllAdLeads = asyncErrorHandler(async (req, res, next) => {
    const filter = {};
    if (req.query.status !== undefined) {
        const status = str(req.query.status);
        if (!AD_STATUSES.includes(status)) {
            return next(new ErrorHandler('Invalid status filter', 400));
        }
        filter.status = status;
    }

    const leads = await AdLead.find(filter).sort({ createdAt: -1 });

    res.status(200).json({
        success: true,
        count: leads.length,
        leads: leads.map(serialize),
    });
});
