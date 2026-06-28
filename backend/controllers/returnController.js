const mongoose = require('mongoose');
const Order = require('../models/orderModel');
const Return = require('../models/returnModel');
const Product = require('../models/productModel');
const asyncErrorHandler = require('../middlewares/asyncErrorHandler');
const ErrorHandler = require('../utils/errorHandler');
const { issueRefund } = require('../services/refundService');
const { publishOrderUpdate, publishAdminOrderEvent } = require('../realtime/orderEvents');

const RETURN_WINDOW_DAYS = Number(process.env.RETURN_WINDOW_DAYS) || 7;

// Atomic add-back: the mirror of orderController.updateStock. Increasing stock
// can't go negative, so no conditional guard is needed.
async function restoreStock(productId, quantity, session) {
    await Product.updateOne({ _id: productId }, { $inc: { stock: quantity } }, { session });
}

const isOwnerOrAdmin = (order, user) =>
    order.user.toString() === user._id.toString() || user.role === 'admin';

// PUT /api/v1/order/:id/cancel  (owner or admin)
// Allowed only PRE-SHIP (Processing). Stock was NOT decremented yet (that happens
// at ship), so cancel does NO stock writes. Prepaid orders get a refund intent.
exports.cancelOrder = asyncErrorHandler(async (req, res, next) => {
    const order = await Order.findById(req.params.id);
    if (!order) return next(new ErrorHandler('Order Not Found', 404));
    if (!isOwnerOrAdmin(order, req.user)) {
        return next(new ErrorHandler('Order Not Found', 404));
    }
    if (order.orderStatus !== 'Processing') {
        return next(new ErrorHandler(`Cannot cancel an order that is ${order.orderStatus}`, 400));
    }

    order.orderStatus = 'Cancelled';
    order.cancelledAt = Date.now();

    // Prepaid money was taken at checkout -> refund it. COD took nothing pre-ship.
    if (order.paymentMethod !== 'COD' && order.refund.status === 'None') {
        const refund = issueRefund(order, order.totalPrice, `cancel_${order._id}`);
        order.refund = {
            status: refund.status,
            amount: refund.amount,
            method: refund.method,
            gatewayRefundId: refund.gatewayRefundId,
            processedAt: Date.now(),
        };
    }

    await order.save({ validateBeforeSave: false });

    publishOrderUpdate(order._id.toString(), {
        orderStatus: order.orderStatus,
        createdAt: order.createdAt,
    });
    publishAdminOrderEvent('order:updated', { orderId: order._id.toString(), orderStatus: order.orderStatus });

    res.status(200).json({ success: true, order });
});

// POST /api/v1/order/:id/return  { reason }  (owner only)
// Allowed only while Delivered AND within the return window AND no open return.
exports.requestReturn = asyncErrorHandler(async (req, res, next) => {
    const { reason } = req.body;
    if (!reason || !reason.trim()) {
        return next(new ErrorHandler('Please provide a reason for the return', 400));
    }

    const order = await Order.findById(req.params.id);
    if (!order) return next(new ErrorHandler('Order Not Found', 404));
    if (order.user.toString() !== req.user._id.toString()) {
        return next(new ErrorHandler('Order Not Found', 404));
    }
    if (order.orderStatus !== 'Delivered') {
        return next(new ErrorHandler('Only delivered orders can be returned', 400));
    }
    const deliveredAt = order.deliveredAt ? order.deliveredAt.getTime() : 0;
    const windowMs = RETURN_WINDOW_DAYS * 24 * 60 * 60 * 1000;
    if (!deliveredAt || Date.now() - deliveredAt > windowMs) {
        return next(new ErrorHandler(`Return window of ${RETURN_WINDOW_DAYS} days has passed`, 400));
    }

    let rma;
    const session = await mongoose.startSession();
    try {
        await session.withTransaction(async () => {
            const created = await Return.create([{
                order: order._id,
                user: req.user._id,
                items: order.orderItems.map((i) => ({
                    product: i.product,
                    name: i.name,
                    price: i.price,
                    quantity: i.quantity,
                })),
                reason: reason.trim(),
            }], { session });
            rma = created[0];

            order.orderStatus = 'Return-Requested';
            order.activeReturn = rma._id;
            await order.save({ validateBeforeSave: false, session });
        });
    } finally {
        session.endSession();
    }

    publishOrderUpdate(order._id.toString(), {
        orderStatus: order.orderStatus,
        createdAt: order.createdAt,
    });
    publishAdminOrderEvent('order:updated', { orderId: order._id.toString(), orderStatus: order.orderStatus });

    res.status(201).json({ success: true, return: rma });
});

// GET /api/v1/admin/returns  (admin)
exports.getAllReturns = asyncErrorHandler(async (req, res) => {
    const returns = await Return.find()
        .sort({ status: 1, createdAt: -1 })
        .populate('order', 'totalPrice orderStatus paymentMethod')
        .populate('user', 'name email')
        .lean();
    res.status(200).json({ success: true, returns });
});

// PUT /api/v1/admin/return/:id  { action: 'approve' | 'reject' }  (admin)
exports.processReturn = asyncErrorHandler(async (req, res, next) => {
    const action = String(req.body.action || '').toLowerCase();
    if (!['approve', 'reject'].includes(action)) {
        return next(new ErrorHandler("action must be 'approve' or 'reject'", 400));
    }

    const rma = await Return.findById(req.params.id);
    if (!rma) return next(new ErrorHandler('Return Not Found', 404));
    if (rma.status !== 'Requested') {
        return next(new ErrorHandler(`This return has already been ${rma.status.toLowerCase()}`, 400));
    }

    const order = await Order.findById(rma.order);
    if (!order) return next(new ErrorHandler('Order Not Found', 404));

    const session = await mongoose.startSession();
    try {
        await session.withTransaction(async () => {
            if (action === 'reject') {
                rma.status = 'Rejected';
                rma.processedBy = req.user._id;
                await rma.save({ session });

                order.orderStatus = 'Delivered'; // revert
                order.activeReturn = null;
                await order.save({ validateBeforeSave: false, session });
                return;
            }

            // approve: restore stock (reverse of the ship-time decrement),
            // compute the refund server-side, and mark everything Returned.
            for (const item of order.orderItems) {
                await restoreStock(item.product, item.quantity, session);
            }

            const refundAmount = order.totalPrice; // already net of any coupon
            const refund = issueRefund(order, refundAmount, String(rma._id));

            rma.status = 'Approved';
            rma.refundAmount = refundAmount;
            rma.refund = {
                status: refund.status,
                method: refund.method,
                gatewayRefundId: refund.gatewayRefundId,
                processedAt: Date.now(),
            };
            rma.processedBy = req.user._id;
            await rma.save({ session });

            order.orderStatus = 'Returned';
            order.returnedAt = Date.now();
            order.activeReturn = null;
            order.refund = {
                status: refund.status,
                amount: refundAmount,
                method: refund.method,
                gatewayRefundId: refund.gatewayRefundId,
                processedAt: Date.now(),
            };
            await order.save({ validateBeforeSave: false, session });
        });
    } finally {
        session.endSession();
    }

    publishOrderUpdate(order._id.toString(), {
        orderStatus: order.orderStatus,
        createdAt: order.createdAt,
    });
    publishAdminOrderEvent('order:updated', { orderId: order._id.toString(), orderStatus: order.orderStatus });

    res.status(200).json({ success: true, return: rma, order });
});
