const mongoose = require('mongoose');
const validator = require('validator');

const sellerApplicationSchema = new mongoose.Schema({
    // Optional: logged-in capture enables "list my applications". Guests submit
    // with user = null and are still accepted.
    user: {
        type: mongoose.Schema.ObjectId,
        ref: 'User',
        default: null,
    },
    businessName: {
        type: String,
        required: [true, 'Please enter your business name'],
        trim: true,
        maxlength: 120,
    },
    contactName: {
        type: String,
        required: [true, 'Please enter a contact name'],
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
    // Optional. Validate ONLY when present so the field stays optional.
    gstin: {
        type: String,
        trim: true,
        uppercase: true,
        default: null,
        validate: {
            validator: function (v) {
                if (v === null || v === undefined || v === '') return true;
                return /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/.test(v);
            },
            message: 'Please enter a valid 15-character GSTIN',
        },
    },
    categories: {
        type: [String],
        default: [],
    },
    pickupCity: {
        type: String,
        required: [true, 'Please enter a pickup city'],
        trim: true,
        maxlength: 80,
    },
    message: {
        type: String,
        trim: true,
        maxlength: 1000,
        default: '',
    },
    status: {
        type: String,
        enum: ['pending', 'approved', 'rejected'],
        default: 'pending',
    },
    createdAt: {
        type: Date,
        default: Date.now,
    },
});

// D2 — "list my applications", newest first. Equality on user, sort on createdAt.
// Docs with user = null are still indexed; that is harmless (guest rows simply
// never match an authenticated user filter).
sellerApplicationSchema.index({ user: 1, createdAt: -1 });

// D3 — admin queue: filter by status, newest first.
sellerApplicationSchema.index({ status: 1, createdAt: -1 });

module.exports = mongoose.model('SellerApplication', sellerApplicationSchema);
