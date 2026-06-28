const User = require('../models/userModel');
const asyncErrorHandler = require('../middlewares/asyncErrorHandler');
const sendToken = require('../utils/sendToken');
const ErrorHandler = require('../utils/errorHandler');
const sendEmail = require('../utils/sendEmail');
const crypto = require('crypto');
const cloudinary = require('cloudinary');
const RefreshToken = require('../models/refreshTokenModel');
const {
    issueSession,
    revokeAllSessions,
    clearAuthCookies,
    verifyAccessToken,
    verifyRefreshToken,
} = require('../utils/tokens');

// Account contact number: Indian 10-digit mobile, first digit 6-9.
const PHONE_RE = /^[6-9]\d{9}$/;
// PAN: 5 letters, 4 digits, 1 letter (e.g. ABCDE1234F).
const PAN_RE = /^[A-Z]{5}[0-9]{4}[A-Z]$/;
// Reveal only the 4 numeric digits; raw PAN never leaves the server.
const maskPan = (pan) => (pan ? `XXXXX${pan.slice(5, 9)}X` : undefined);

// Register User
exports.registerUser = asyncErrorHandler(async (req, res, next) => {

    const { name, email, gender, password, avatar } = req.body;

    if (!name || !email || !gender || !password) {
        return next(new ErrorHandler("Please enter name, email, gender and password", 400));
    }

    if (!avatar) {
        return next(new ErrorHandler("Please provide an avatar", 400));
    }

    const myCloud = await cloudinary.v2.uploader.upload(avatar, {
        folder: "avatars",
        width: 150,
        crop: "scale",
    });

    const user = await User.create({
        name,
        email,
        gender,
        password,
        avatar: {
            public_id: myCloud.public_id,
            url: myCloud.secure_url,
        },
    });

    await sendToken(user, 201, res);
});

// Login User
exports.loginUser = asyncErrorHandler(async (req, res, next) => {
    const { email, password } = req.body;

    if(!email || !password) {
        return next(new ErrorHandler("Please Enter Email And Password", 400));
    }

    const user = await User.findOne({ email}).select("+password +tokenVersion");

    if(!user) {
        return next(new ErrorHandler("Invalid Email or Password", 401));
    }

    const isPasswordMatched = await user.comparePassword(password);

    if(!isPasswordMatched) {
        return next(new ErrorHandler("Invalid Email or Password", 401));
    }

    await sendToken(user, 201, res);
});

// Logout User
exports.logoutUser = asyncErrorHandler(async (req, res, next) => {

    // Best-effort full revocation: bump tokenVersion (kills every outstanding
    // access token) and delete this user's refresh tokens, then clear both
    // cookies. The route is unauthenticated and may be hit with an expired or
    // absent cookie, so failure here must never block clearing the cookies.
    const { token, refreshToken } = req.cookies;
    let userId;
    try {
        if (token) userId = verifyAccessToken(token).id;
    } catch (_) { /* access token expired/invalid */ }
    if (!userId && refreshToken) {
        try { userId = verifyRefreshToken(refreshToken).id; } catch (_) { /* ignore */ }
    }
    if (userId) {
        try { await revokeAllSessions(userId); } catch (_) { /* best effort */ }
    }

    clearAuthCookies(res);

    res.status(200).json({
        success: true,
        message: "Logged Out",
    });
});

// Get User Details
exports.getUserDetails = asyncErrorHandler(async (req, res, next) => {

    // Owner-only opt-in to the select:false `pan`, then mask before serializing.
    const userDoc = await User.findById(req.user.id).select("+pan");

    // Plain object + replace the raw PAN with its masked form so the un-masked
    // value can NEVER leak through the serialized document.
    const user = userDoc ? userDoc.toObject() : userDoc;
    if (user) {
        user.pan = maskPan(user.pan);
    }

    res.status(200).json({
        success: true,
        user,
    });
});

// Forgot Password
exports.forgotPassword = asyncErrorHandler(async (req, res, next) => {

    // Same generic response whether or not the email exists, so an attacker
    // cannot enumerate registered accounts via this endpoint.
    const genericMessage = "If an account with that email exists, a password reset link has been sent.";

    const user = await User.findOne({email: req.body.email});

    if(!user) {
        return res.status(200).json({ success: true, message: genericMessage });
    }

    const resetToken = await user.getResetPasswordToken();

    await user.save({ validateBeforeSave: false });

    // const resetPasswordUrl = `${req.protocol}://${req.get("host")}/password/reset/${resetToken}`;
    const resetPasswordUrl = `https://${req.get("host")}/password/reset/${resetToken}`;

    // const message = `Your password reset token is : \n\n ${resetPasswordUrl}`;

    try {
        await sendEmail({
            email: user.email,
            templateId: process.env.SENDGRID_RESET_TEMPLATEID,
            data: {
                reset_url: resetPasswordUrl
            }
        });

        res.status(200).json({
            success: true,
            message: genericMessage,
        });

    } catch (error) {
        user.resetPasswordToken = undefined;
        user.resetPasswordExpire = undefined;

        await user.save({ validateBeforeSave: false });
        return next(new ErrorHandler(error.message, 500))
    }
});

// Reset Password
exports.resetPassword = asyncErrorHandler(async (req, res, next) => {

    // create hash token
    const resetPasswordToken = crypto.createHash("sha256").update(req.params.token).digest("hex");

    const user = await User.findOne({
        resetPasswordToken,
        resetPasswordExpire: { $gt: Date.now() }
    }).select("+tokenVersion");

    if(!user) {
        return next(new ErrorHandler("Invalid reset password token", 404));
    }

    user.password = req.body.password;
    user.resetPasswordToken = undefined;
    user.resetPasswordExpire = undefined;
    // Revoke every session that existed before this password reset.
    user.tokenVersion = (user.tokenVersion || 0) + 1;

    await user.save();
    await RefreshToken.deleteMany({ user: user._id }); // kill all old refresh tokens
    await sendToken(user, 200, res);                   // re-issue for the current device
});

// Update Password
exports.updatePassword = asyncErrorHandler(async (req, res, next) => {

    const user = await User.findById(req.user.id).select("+password +tokenVersion");

    const isPasswordMatched = await user.comparePassword(req.body.oldPassword);

    if(!isPasswordMatched) {
        return next(new ErrorHandler("Old Password is Invalid", 400));
    }

    user.password = req.body.newPassword;
    // Revoke sessions tied to the old password; the response below re-issues a
    // fresh cookie carrying the bumped tokenVersion for the current device.
    user.tokenVersion = (user.tokenVersion || 0) + 1;
    await user.save();
    await RefreshToken.deleteMany({ user: user._id }); // kill all old refresh tokens
    await sendToken(user, 201, res);                   // re-issue for the current device
});

// Update User Profile
exports.updateProfile = asyncErrorHandler(async (req, res, next) => {

    const newUserData = {
        name: req.body.name,
        email: req.body.email,
    }

    // gender is an editable field on the update form; persist it when provided
    // (the schema marks it required, so runValidators covers a bad value).
    if (req.body.gender) {
        newUserData.gender = req.body.gender;
    }

    // Partial-update semantics: only set a field when a non-empty string is
    // provided, so an absent/empty value is a no-op (never wipes existing data).
    // Validate up front to return a clean 400 before any Cloudinary work.
    if (typeof req.body.phoneNo === "string" && req.body.phoneNo.trim() !== "") {
        const phoneNo = req.body.phoneNo.trim();
        if (!PHONE_RE.test(phoneNo)) {
            return next(new ErrorHandler("Please enter a valid 10-digit mobile number", 400));
        }
        newUserData.phoneNo = phoneNo;
    }

    if (typeof req.body.pan === "string" && req.body.pan.trim() !== "") {
        const pan = req.body.pan.trim().toUpperCase();
        if (!PAN_RE.test(pan)) {
            return next(new ErrorHandler("Please enter a valid PAN", 400));
        }
        // Defense-in-depth: the display mask (XXXXX1234X) itself satisfies PAN_RE,
        // so reject it explicitly — a round-tripped mask must never overwrite the
        // real stored PAN. (The client also seeds the edit field empty.)
        if (/^X{5}\d{4}X$/i.test(pan)) {
            return next(new ErrorHandler("Please enter a valid PAN", 400));
        }
        newUserData.pan = pan;
    }

    if(req.body.avatar !== "") {
        const user = await User.findById(req.user.id);

        const imageId = user.avatar.public_id;

        await cloudinary.v2.uploader.destroy(imageId);

        const myCloud = await cloudinary.v2.uploader.upload(req.body.avatar, {
            folder: "avatars",
            width: 150,
            crop: "scale",
        });

        newUserData.avatar = {
            public_id: myCloud.public_id,
            url: myCloud.secure_url,
        }
    }

    await User.findByIdAndUpdate(req.user.id, newUserData, {
        new: true,
        runValidators: true,
        useFindAndModify: false,
    });

    res.status(200).json({
        success: true,
    });
});

// ADMIN DASHBOARD

// Get All Users --ADMIN
exports.getAllUsers = asyncErrorHandler(async (req, res, next) => {

    // Read-only admin list; skip Mongoose hydration (.lean).
    const users = await User.find().lean();

    res.status(200).json({
        success: true,
        users,
    });
});

// Get Single User Details --ADMIN
exports.getSingleUser = asyncErrorHandler(async (req, res, next) => {

    const user = await User.findById(req.params.id);

    if(!user) {
        return next(new ErrorHandler(`User doesn't exist with id: ${req.params.id}`, 404));
    }

    res.status(200).json({
        success: true,
        user,
    });
});

// Update User Role --ADMIN
exports.updateUserRole = asyncErrorHandler(async (req, res, next) => {

    const newUserData = {
        name: req.body.name,
        email: req.body.email,
        gender: req.body.gender,
        role: req.body.role,
    }

    // Bump tokenVersion so the user re-authenticates and picks up the new role.
    await User.findByIdAndUpdate(req.params.id, { $set: newUserData, $inc: { tokenVersion: 1 } }, {
        new: true,
        runValidators: true,
        useFindAndModify: false,
    });
    // Kill the target's refresh tokens too so they can't silently re-mint a session.
    await RefreshToken.deleteMany({ user: req.params.id });

    res.status(200).json({
        success: true,
    });
});

// Delete Role --ADMIN
exports.deleteUser = asyncErrorHandler(async (req, res, next) => {

    const user = await User.findById(req.params.id);

    if(!user) {
        return next(new ErrorHandler(`User doesn't exist with id: ${req.params.id}`, 404));
    }

    await user.remove();

    res.status(200).json({
        success: true
    });
});

// Refresh Session — rotate the refresh token and mint a new access token.
// The frontend calls this (POST /api/v1/refresh) when an access token expires.
exports.refreshToken = asyncErrorHandler(async (req, res, next) => {

    const { refreshToken } = req.cookies;
    if (!refreshToken) {
        return next(new ErrorHandler("Please Login to Access", 401));
    }

    // jwt errors (expired/invalid) map to 401 via the error middleware.
    const decoded = verifyRefreshToken(refreshToken);

    const user = await User.findById(decoded.id).select("+tokenVersion");
    if (!user) {
        clearAuthCookies(res);
        return next(new ErrorHandler("Please Login to Access", 401));
    }

    // A valid signature whose jti is no longer on record means this refresh
    // token was already rotated (or revoked) — i.e. replay/theft. Burn every
    // session for the user as the theft response.
    const stored = await RefreshToken.findOne({ jti: decoded.jti });
    if (!stored) {
        await revokeAllSessions(user._id);
        clearAuthCookies(res);
        return next(new ErrorHandler("Session expired. Please Login again", 401));
    }

    // tokenVersion bumped elsewhere (logout/password/role change) invalidates it.
    if ((decoded.tv || 0) !== (user.tokenVersion || 0)) {
        await RefreshToken.deleteOne({ jti: decoded.jti });
        clearAuthCookies(res);
        return next(new ErrorHandler("Session expired. Please Login again", 401));
    }

    // Rotate: delete the presented jti, issue a brand-new pair.
    await RefreshToken.deleteOne({ jti: decoded.jti });
    await issueSession(user, res);

    res.status(200).json({
        success: true,
    });
});
