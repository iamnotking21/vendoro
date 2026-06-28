const express = require('express');
const { newOrder, getSingleOrderDetails, myOrders, getAllOrders, updateOrder, deleteOrder } = require('../controllers/orderController');
const { streamOrderStatus, streamAdminOrders } = require('../controllers/streamController');
const { isAuthenticatedUser, authorizeRoles } = require('../middlewares/auth');
const { orderLimiter } = require('../middlewares/rateLimit');

const router = express.Router();

router.route('/order/new').post(orderLimiter, isAuthenticatedUser, newOrder);
router.route('/order/:id/stream').get(isAuthenticatedUser, streamOrderStatus);
router.route('/order/:id').get(isAuthenticatedUser, getSingleOrderDetails);
router.route('/orders/me').get(isAuthenticatedUser, myOrders);

router.route('/admin/orders/stream').get(isAuthenticatedUser, authorizeRoles("admin"), streamAdminOrders);
router.route('/admin/orders').get(isAuthenticatedUser, authorizeRoles("admin"), getAllOrders);

router.route('/admin/order/:id')
    .put(isAuthenticatedUser, authorizeRoles("admin"), updateOrder)
    .delete(isAuthenticatedUser, authorizeRoles("admin"), deleteOrder);

module.exports = router;