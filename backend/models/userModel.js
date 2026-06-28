const mongoose = require('mongoose');
const validator = require('validator');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const crypto = require('crypto');

// Saved address book entry. Field shape mirrors orderModel.shippingInfo exactly
// so a chosen address copies straight into a new order at checkout.
const addressSchema = new mongoose.Schema({
    address: { type: String, required: true },
    city: { type: String, required: true },
    state: { type: String, required: true },
    country: { type: String, required: true },
    pincode: { type: Number, required: true },
    phoneNo: { type: Number, required: true },
    isDefault: { type: Boolean, default: false },
});

// Saved UPI handle (VPA). Demo only — a VPA is a public payment ADDRESS, not a
// secret/credential, so storing the handle is safe. Mirrors addressSchema:
// embedded, capped in controller, exactly-one isDefault. Stricter live validation
// (length cap, no consecutive dots) lives in upiController; the schema `match` is
// a loose defense-in-depth backstop.
const upiSchema = new mongoose.Schema({
    vpa: {
        type: String,
        required: [true, 'UPI ID (VPA) is required'],
        trim: true,
        lowercase: true,
        match: [/^[a-z0-9.\-_]{2,256}@[a-z]{2,64}$/i, 'Please enter a valid UPI ID (name@bank)'],
    },
    isDefault: { type: Boolean, default: false },
});

// Saved CARD — TOKEN-ONLY DISPLAY VAULT. Demo only.
// SECURITY GUARDRAIL: this subdocument stores ONLY non-sensitive display tokens.
// There is intentionally NO field for the full card number (PAN) and NO field for
// CVV/CVC/PIN, and there must never be one. The full PAN/CVV are derived and
// discarded CLIENT-SIDE; only the tokens below ever reach the server. The
// cardController forbidden-key guard + pick() whitelist are the matching runtime
// enforcement. Any PR adding a PAN/CVV field here must be rejected in review.
const cardSchema = new mongoose.Schema({
    // Last 4 digits ONLY. Constrained to exactly 4 digits so it is physically
    // incapable of holding a full PAN. String (preserves leading zeros).
    last4: {
        type: String,
        required: [true, 'Card last4 is required'],
        trim: true,
        match: [/^\d{4}$/, 'last4 must be exactly 4 digits'],
    },
    // Derived client-side from the IIN/BIN. Enum locks the allowed set.
    brand: {
        type: String,
        required: [true, 'Card brand is required'],
        lowercase: true,
        trim: true,
        enum: ['visa', 'mastercard', 'rupay', 'amex'],
    },
    expiryMonth: {
        type: Number,
        required: [true, 'Expiry month is required'],
        min: 1,
        max: 12,
    },
    // 4-digit year. The live "not in the past" / upper-bound rule is enforced in
    // the controller against the CURRENT year at request time (a schema-static min
    // would rot); this is just a loose sanity bound.
    expiryYear: {
        type: Number,
        required: [true, 'Expiry year is required'],
        min: 2000,
        max: 2099,
    },
    holderName: {
        type: String,
        required: [true, 'Card holder name is required'],
        trim: true,
        maxlength: 100,
    },
    isDefault: { type: Boolean, default: false },
}, { _id: true });

const userSchema = new mongoose.Schema({
    name: {
        type: String,
        required: [true, "Please Enter Your Name"],
    },
    email: {
        type: String,
        required: [true, "Please Enter Your Email"],
        unique: true,
    },
    gender: {
        type: String,
        required: [true, "Please Enter Gender"]
    },
    password: {
        type: String,
        required: [true, "Please Enter Your Password"],
        minLength: [8, "Password should have atleast 8 chars"],
        select: false,
    },
    avatar: {
        public_id: {
            type: String,
        },
        url: {
            type: String,
        }
    },
    role: {
        type: String,
        default: "user",
    },
    // Saved address book (capped in the controller). Exactly one isDefault.
    addresses: [addressSchema],
    // Saved UPI handles — capped in the controller (MAX_UPI). Exactly one isDefault.
    savedUpi: [upiSchema],
    // Saved cards — TOKEN-ONLY display vault (capped in controller, one isDefault).
    // NEVER stores PAN or CVV. See cardSchema guardrail + cardController guards.
    savedCards: [cardSchema],
    // Account contact number. SEPARATE from addressSchema.phoneNo (Number,
    // per-shipping-address). Optional and intentionally NOT unique (existing docs
    // lack it; shared household numbers are legitimate). Indian 10-digit mobile.
    phoneNo: {
        type: String,
        trim: true,
        match: [/^[6-9]\d{9}$/, "Please enter a valid 10-digit mobile number"],
    },
    // PAN card (mildly sensitive). select:false so it is never returned by default
    // queries; the owner-only /me path opts in and returns a MASKED form. Stored
    // uppercase (defense-in-depth alongside controller-side normalization).
    pan: {
        type: String,
        trim: true,
        uppercase: true,
        select: false,
        match: [/^[A-Z]{5}[0-9]{4}[A-Z]$/, "Please enter a valid PAN"],
    },
    // Bumped to revoke every previously issued JWT for this user (logout,
    // password change/reset, admin role change). isAuthenticatedUser rejects
    // any token whose `tv` claim no longer matches this value.
    tokenVersion: {
        type: Number,
        default: 0,
        select: false,
    },
    createdAt: {
        type: Date,
        default: Date.now,
    },
    resetPasswordToken: {
        type: String,
        select: false,
    },
    resetPasswordExpire: {
        type: Date,
        select: false,
    },
});

userSchema.pre("save", async function (next) {

    if (!this.isModified("password")) {
        return next();
    }

    this.password = await bcrypt.hash(this.password, 10);
});

userSchema.methods.getJWTToken = function () {
    // `tv` lets the server revoke this token by bumping the user's tokenVersion.
    // Defaults to 0 so tokens minted before tokenVersion was selected still match.
    return jwt.sign({ id: this._id, tv: this.tokenVersion || 0 }, process.env.JWT_SECRET, {
        expiresIn: process.env.JWT_EXPIRE
    });
}

userSchema.methods.comparePassword = async function (enteredPassword) {
    return await bcrypt.compare(enteredPassword, this.password);
}

userSchema.methods.getResetPasswordToken = async function () {

    // generate token
    const resetToken = crypto.randomBytes(20).toString("hex");

    // generate hash token and add to db
    this.resetPasswordToken = crypto.createHash("sha256").update(resetToken).digest("hex");
    this.resetPasswordExpire = Date.now() + 15 * 60 * 1000;

    return resetToken;
}

module.exports = mongoose.model('User', userSchema);
