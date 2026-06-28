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

exports.authorizeRoles = (...roles) => {
    return (req, res, next) => {

        if (!roles.includes(req.user.role)) {
            return next(new ErrorHandler(`Role: ${req.user.role} is not allowed`, 403));
        }
        next();
    }
}