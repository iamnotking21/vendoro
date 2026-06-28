const mongoose = require('mongoose');
const validator = require('validator');

const adLeadSchema = new mongoose.Schema({
    // Optional: captured for logged-in submitters, null for anonymous leads.
    user: {
        type: mongoose.Schema.ObjectId,
        ref: 'User',
        default: null,
    },
    companyName: {
        type: String,
        required: [true, 'Please enter your company name'],
        trim: true,
        maxlength: 120,
    },
    email: {
        type: String,
        required: [true, 'Please enter an email'],
        trim: true,
        lowercase: true,
        validate: [validator.isEmail, 'Please enter a valid email'],
    },
    phone: {
        type: String,
        required: [true, 'Please enter a phone number'],
        trim: true,
        match: [/^[6-9]\d{9}$/, 'Please enter a valid 10-digit mobile number'],
    },
    // Rupees. Optional; non-negative when provided.
    monthlyBudget: {
        type: Number,
        min: [0, 'Budget cannot be negative'],
        default: null,
    },
    objective: {
        type: String,
        required: true,
        enum: ['awareness', 'traffic', 'conversions', 'other'],
    },
    productCategories: {
        type: [String],
        default: [],
    },
    message: {
        type: String,
        trim: true,
        maxlength: 1000,
        default: '',
    },
    status: {
        type: String,
        enum: ['new', 'contacted', 'closed'],
        default: 'new',
    },
    createdAt: {
        type: Date,
        default: Date.now,
    },
});

// F2 — admin "list all enquiries, newest first" (the primary read for this feature).
adLeadSchema.index({ createdAt: -1 });

// F2 (faceted) — admin pipeline view by status, newest first.
adLeadSchema.index({ status: 1, createdAt: -1 });

// F3 — "my enquiries" (only if logged-in users get a history view).
adLeadSchema.index({ user: 1, createdAt: -1 });

module.exports = mongoose.model('AdLead', adLeadSchema);
