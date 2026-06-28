const mongoose = require('mongoose');

// Standalone GiftCard collection (coupon parity). A card exists UNCLAIMED before
// any user owns it, so it cannot be embedded in a user doc — `owner` is null
// until a user redeems the code. See docs/F5-wave3-vault-schema.md (3A) and
// docs/F5-wave3-vault-security.md (§4).
const giftCardSchema = new mongoose.Schema({
    // Human-readable redeemable BEARER code. Unique, uppercase, trimmed — coupon
    // parity. `select: false`: it is a credential, never returned by default
    // projections; the owner-listing path opts in with `.select('+code')`.
    code: {
        type: String,
        required: [true, 'Gift card code is required'],
        unique: true,
        uppercase: true,
        trim: true,
        minlength: 8,
        maxlength: 32,
        select: false,
    },
    // Face value at issuance (integer rupees). Immutable after creation.
    initialBalance: {
        type: Number,
        required: true,
        min: 1,
    },
    // Current spendable balance. Starts == initialBalance. Non-negative integer.
    // Any future debit MUST be a guarded atomic `$inc` (filter `balance:{$gte}`),
    // never read-modify-write — see schema/security docs.
    balance: {
        type: Number,
        required: true,
        min: 0,
    },
    currency: {
        type: String,
        default: 'INR',
        enum: ['INR'], // single-currency demo; enum locks it down
        uppercase: true,
        trim: true,
    },
    // Null until a user claims the code. Reference, not embed (independent
    // lifecycle). NEVER serialized to the client.
    owner: {
        type: mongoose.Schema.ObjectId,
        ref: 'User',
        default: null,
    },
    status: {
        type: String,
        enum: ['unclaimed', 'active', 'redeemed', 'expired'],
        default: 'unclaimed',
    },
    expiresAt: {
        type: Date,
        required: true,
    },
    createdAt: {
        type: Date,
        default: Date.now,
    },
    // Set atomically at the moment a user claims the code.
    redeemedAt: {
        type: Date,
        default: null,
    },
});

// GC-2 / GC-3: "list my gift cards", newest first. Equality(owner) -> sort(createdAt).
giftCardSchema.index({ owner: 1, createdAt: -1 });
// GC-4: optional expiry sweep + "soonest expiring" admin views (coupon parity).
giftCardSchema.index({ expiresAt: 1 });
// `code` unique index is declared inline via `unique: true`.

module.exports = mongoose.model('GiftCard', giftCardSchema);
