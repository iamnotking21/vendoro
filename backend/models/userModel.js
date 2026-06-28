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
