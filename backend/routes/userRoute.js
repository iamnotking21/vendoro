const express = require('express');
const { registerUser, loginUser, logoutUser, getUserDetails, forgotPassword, resetPassword, updatePassword, updateProfile, getAllUsers, getSingleUser, updateUserRole, deleteUser, refreshToken } = require('../controllers/userController');
const { isAuthenticatedUser, authorizeRoles } = require('../middlewares/auth');
const { loginLimiter, registerLimiter, forgotPasswordLimiter, resetPasswordLimiter, refreshLimiter } = require('../middlewares/rateLimit');

const router = express.Router();

router.route('/register').post(registerLimiter, registerUser);
router.route('/login').post(loginLimiter, loginUser);
router.route('/logout').get(logoutUser);
router.route('/refresh').post(refreshLimiter, refreshToken);

router.route('/me').get(isAuthenticatedUser, getUserDetails);

router.route('/password/forgot').post(forgotPasswordLimiter, forgotPassword);
router.route('/password/reset/:token').put(resetPasswordLimiter, resetPassword);

router.route('/password/update').put(isAuthenticatedUser, updatePassword);

router.route('/me/update').put(isAuthenticatedUser, updateProfile);

router.route("/admin/users").get(isAuthenticatedUser, authorizeRoles("admin"), getAllUsers);

router.route("/admin/user/:id")
    .get(isAuthenticatedUser, authorizeRoles("admin"), getSingleUser)
    .put(isAuthenticatedUser, authorizeRoles("admin"), updateUserRole)
    .delete(isAuthenticatedUser, authorizeRoles("admin"), deleteUser);

module.exports = router;