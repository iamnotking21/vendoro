const User = require('../models/userModel');
const ErrorHandler = require('../utils/errorHandler');
const asyncErrorHandler = require('./asyncErrorHandler');
const { verifyAccessToken } = require('../utils/tokens');

exports.isAuthenticatedUser = asyncErrorHandler(async (req, res, next) => {

    const { token } = req.cookies;

    if (!token) {
        return next(new ErrorHandler("Please Login to Access", 401))
    }

    const decodedData = verifyAccessToken(token);
    // tokenVersion is select:false — pull it in to enforce server-side revocation.
    req.user = await User.findById(decodedData.id).select("+tokenVersion");

    if (!req.user) {
        return next(new ErrorHandler("Please Login to Access", 401));
    }

    // Reject tokens issued before the user's tokenVersion was last bumped
    // (logout, password change/reset, role change). Missing claim == 0 so
    // pre-existing tokens keep working until an explicit revocation event.
    if ((decodedData.tv || 0) !== (req.user.tokenVersion || 0)) {
        return next(new ErrorHandler("Session expired. Please Login again", 401));
    }

    next();
});

// Optional auth for lead-capture create endpoints (POST /seller/apply,
// POST /advertise/leads). Reuses the EXACT token-verify + revocation logic of
// isAuthenticatedUser, but NEVER 401s: a missing, malformed, expired or revoked
// token simply leaves req.user undefined and the request proceeds as anonymous.
// The controller links the row to req.user._id iff present, else stores user=null.
exports.attachUserIfPresent = asyncErrorHandler(async (req, res, next) => {

    // Accept the same httpOnly cookie isAuthenticatedUser uses; also tolerate a
    // Bearer header so token-via-header callers are linked too.
    let token = req.cookies && req.cookies.token;
    if (!token && typeof req.headers.authorization === 'string'
        && req.headers.authorization.startsWith('Bearer ')) {
        token = req.headers.authorization.split(' ')[1];
    }

    // No credential at all -> anonymous. Do NOT 401.
    if (!token) {
        return next();
    }

    try {
        const decodedData = verifyAccessToken(token);
        const user = await User.findById(decodedData.id).select('+tokenVersion');

        // Only attach when the user exists AND the token has not been revoked
        // (same tokenVersion check as isAuthenticatedUser). Any mismatch is
        // treated as anonymous rather than an error.
        if (user && (decodedData.tv || 0) === (user.tokenVersion || 0)) {
            req.user = user;
        }
    } catch (err) {
        // Invalid / expired token (or a transient lookup failure): fall through as
        // anonymous. Optional auth must never block the create or surface a 401.
    }

    return next();
});

exports.authorizeRoles = (...roles) => {
    return (req, res, next) => {

        if (!roles.includes(req.user.role)) {
            return next(new ErrorHandler(`Role: ${req.user.role} is not allowed`, 403));
        }
        next();
    }
}
