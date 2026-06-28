const express = require('express');
const {
    applyCoupon,
    getAvailableCoupons,
    createCoupon,
    getAllCoupons,
    updateCoupon,
    deleteCoupon,
} = require('../controllers/couponController');
const { isAuthenticatedUser, authorizeRoles } = require('../middlewares/auth');

const router = express.Router();

router.route('/coupon/apply').post(isAuthenticatedUser, applyCoupon);
router.route('/coupons/available').get(isAuthenticatedUser, getAvailableCoupons);

router.route('/admin/coupons').get(isAuthenticatedUser, authorizeRoles('admin'), getAllCoupons);
router.route('/admin/coupon/new').post(isAuthenticatedUser, authorizeRoles('admin'), createCoupon);
router.route('/admin/coupon/:id')
    .put(isAuthenticatedUser, authorizeRoles('admin'), updateCoupon)
    .delete(isAuthenticatedUser, authorizeRoles('admin'), deleteCoupon);

module.exports = router;
