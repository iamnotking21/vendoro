const express = require('express');
const {
    cancelOrder,
    requestReturn,
    getAllReturns,
    processReturn,
} = require('../controllers/returnController');
const { isAuthenticatedUser, authorizeRoles } = require('../middlewares/auth');

const router = express.Router();

// Customer
router.route('/order/:id/cancel').put(isAuthenticatedUser, cancelOrder);
router.route('/order/:id/return').post(isAuthenticatedUser, requestReturn);

// Admin
router.route('/admin/returns').get(isAuthenticatedUser, authorizeRoles('admin'), getAllReturns);
router.route('/admin/return/:id').put(isAuthenticatedUser, authorizeRoles('admin'), processReturn);

module.exports = router;
