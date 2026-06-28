const mongoose = require('mongoose');
const asyncErrorHandler = require('../middlewares/asyncErrorHandler');
const Order = require('../models/orderModel');
const Product = require('../models/productModel');
const ErrorHandler = require('../utils/errorHandler');
const sendEmail = require('../utils/sendEmail');
const { publishOrderUpdate, publishAdminOrderEvent } = require('../realtime/orderEvents');
const { validateAndRedeemCoupon } = require('../services/couponService');
const { createNotification } = require('../services/notificationService');

// Order status -> notification mapping for updateOrder. Only the customer-facing
// transitions notify; others (Processing, etc.) are silent.
const STATUS_NOTIFY = {
    Shipped:   { type: 'order_shipped',   title: 'Order shipped',   message: 'Your order is on the way.' },
    Delivered: { type: 'order_delivered', title: 'Order delivered', message: 'Your order was delivered.' },
    Cancelled: { type: 'order_cancelled', title: 'Order cancelled', message: 'Your order was cancelled.' },
};

// Create New Order
exports.newOrder = asyncErrorHandler(async (req, res, next) => {

    const {
        shippingInfo,
        orderItems,
        paymentInfo,
    } = req.body;

    if (!orderItems || orderItems.length === 0) {
        return next(new ErrorHandler("No order items", 400));
    }

    // F3 — payment method. Default PAYTM keeps the existing prepaid contract.
    const paymentMethod = String(req.body.paymentMethod || 'PAYTM').toUpperCase();
    if (!['PAYTM', 'COD'].includes(paymentMethod)) {
        return next(new ErrorHandler("Invalid payment method", 400));
    }

    // Both methods need an id. Prepaid: the gateway txn id. COD: a client-generated
    // idempotency key (one per checkout attempt) so a retry is deduped exactly like
    // prepaid. The server namespaces COD ids so they can never collide with a real txn.
    if (!paymentInfo || !paymentInfo.id) {
        return next(new ErrorHandler("Payment information is required", 400));
    }

    const effectivePaymentId =
        paymentMethod === 'COD' ? `COD_${paymentInfo.id}` : paymentInfo.id;
    const paymentDoc =
        paymentMethod === 'COD'
            ? { id: effectivePaymentId, status: 'COD-Pending' } // client status ignored for COD
            : { id: effectivePaymentId, status: paymentInfo.status };
    const paidAt = paymentMethod === 'COD' ? undefined : Date.now();

    // Idempotency: key on the (effective) payment id, not the whole embedded object
    const orderExist = await Order.findOne({ "paymentInfo.id": effectivePaymentId });

    if (orderExist) {
        return next(new ErrorHandler("Order Already Placed", 400));
    }

    // Recompute every line price and the total from the DB. Never trust
    // client-sent prices/total — the client can only choose product + quantity.
    // Batch-fetch every referenced product in a single query instead of one
    // round trip per line item (was an N+1 over the cart).
    const productIds = orderItems.map((item) => item.product);
    const products = await Product.find({ _id: { $in: productIds } })
        .select('name price images')
        .lean();
    const productById = new Map(products.map((p) => [p._id.toString(), p]));

    let subtotal = 0;
    const verifiedItems = [];

    for (const item of orderItems) {
        const product = productById.get(String(item.product));
        if (!product) {
            return next(new ErrorHandler(`Product not found: ${item.product}`, 404));
        }

        const quantity = Number(item.quantity);
        if (!Number.isInteger(quantity) || quantity < 1) {
            return next(new ErrorHandler(`Invalid quantity for ${product.name}`, 400));
        }

        subtotal += product.price * quantity;
        verifiedItems.push({
            name: product.name,
            price: product.price,
            quantity,
            image: product.images[0]?.url,
            product: product._id,
        });
    }

    // Apply an optional coupon and persist the order atomically: the guarded
    // usedCount increment and the Order.create live in one transaction, so a
    // rolled-back insert (e.g. the unique paymentInfo.id index firing on a
    // double-submit) automatically rolls back the redemption — no orphan counts.
    let couponCode = null;
    let discountAmount = 0;
    let order;

    const session = await mongoose.startSession();
    try {
        await session.withTransaction(async () => {
            if (req.body.couponCode) {
                const result = await validateAndRedeemCoupon({
                    code: req.body.couponCode,
                    subtotal,
                    userId: req.user._id,
                    session,
                });
                couponCode = result.coupon.code;
                discountAmount = result.discountAmount;
            }

            const payable = subtotal - discountAmount; // discounted, never < 0

            // F3 — COD eligibility checked against what the customer actually owes
            // at the door. Throwing here rolls back the coupon redemption cleanly.
            if (paymentMethod === 'COD') {
                const codMax = Number(process.env.COD_MAX_AMOUNT) || 50000;
                if (payable > codMax) {
                    throw new ErrorHandler(`Cash on Delivery is not available for orders above ₹${codMax}`, 400);
                }
            }

            const created = await Order.create([{
                shippingInfo,
                orderItems: verifiedItems,
                paymentInfo: paymentDoc,
                paymentMethod,
                totalPrice: payable,
                couponCode,
                discountAmount,
                paidAt,
                user: req.user._id,
            }], { session });
            order = created[0];
        });
    } finally {
        session.endSession();
    }

    // sendEmail + realtime emit stay AFTER commit — a rollback must not send a
    // confirmation or emit a phantom dashboard event.
    await sendEmail({
        email: req.user.email,
        templateId: process.env.SENDGRID_ORDER_TEMPLATEID,
        data: {
            name: req.user.name,
            shippingInfo,
            orderItems: verifiedItems,
            totalPrice: order.totalPrice,
            oid: order._id,
        }
    });

    // Live-update the admin dashboard metrics (new order placed).
    publishAdminOrderEvent('order:new', { orderId: order._id.toString() });

    // F5 — in-app notification to the customer. Post-commit, same region as the
    // realtime emit above (a rollback emits nothing). Best-effort: createNotification
    // swallows its own errors and never throws into this request.
    await createNotification({
        user: req.user._id,
        type: 'order_placed',
        title: 'Order placed',
        message: 'Your order is confirmed.',
        link: `/order/${order._id}`,
        meta: { orderId: order._id.toString() },
    });

    res.status(201).json({
        success: true,
        order,
    });
});

// Get Single Order Details
exports.getSingleOrderDetails = asyncErrorHandler(async (req, res, next) => {

    const order = await Order.findById(req.params.id).populate("user", "name email");

    if (!order) {
        return next(new ErrorHandler("Order Not Found", 404));
    }

    // Only the order's owner or an admin may view it
    if (order.user._id.toString() !== req.user._id.toString() && req.user.role !== "admin") {
        return next(new ErrorHandler("Order Not Found", 404));
    }

    res.status(200).json({
        success: true,
        order,
    });
});


// Get Logged In User Orders
exports.myOrders = asyncErrorHandler(async (req, res, next) => {

    // Served by the { user: 1, createdAt: -1 } index: equality on user + the
    // newest-first sort in one index scan, no in-memory sort.
    const orders = await Order.find({ user: req.user._id })
        .sort({ createdAt: -1 })
        .lean();

    if (!orders) {
        return next(new ErrorHandler("Order Not Found", 404));
    }

    res.status(200).json({
        success: true,
        orders,
    });
});


// Get All Orders ---ADMIN
exports.getAllOrders = asyncErrorHandler(async (req, res, next) => {

    // The admin dashboard aggregates the full order set client-side (sales charts,
    // status breakdown), so this intentionally returns every order rather than
    // paginating. Project only the fields the table/charts use, sort by the
    // createdAt index, and skip Mongoose hydration (.lean) for a lighter read.
    const orders = await Order.find()
        .select('orderItems totalPrice createdAt orderStatus')
        .sort({ createdAt: -1 })
        .lean();

    if (!orders) {
        return next(new ErrorHandler("Order Not Found", 404));
    }

    let totalAmount = 0;
    orders.forEach((order) => {
        totalAmount += order.totalPrice;
    });

    res.status(200).json({
        success: true,
        orders,
        totalAmount,
    });
});

// Update Order Status ---ADMIN
exports.updateOrder = asyncErrorHandler(async (req, res, next) => {

    const order = await Order.findById(req.params.id);

    if (!order) {
        return next(new ErrorHandler("Order Not Found", 404));
    }

    if (order.orderStatus === "Delivered") {
        return next(new ErrorHandler("Already Delivered", 400));
    }

    // F4 — a cancelled/returned/return-in-progress order can't be progressed.
    if (['Cancelled', 'Returned', 'Return-Requested'].includes(order.orderStatus)) {
        return next(new ErrorHandler(`Cannot update a ${order.orderStatus} order`, 400));
    }

    if (req.body.status === "Shipped") {
        // Decrement every line's stock AND persist the order status as one
        // atomic unit: either all stock is reserved and the order ships, or
        // nothing changes. Prevents oversell and partial updates on failure.
        const session = await mongoose.startSession();
        try {
            await session.withTransaction(async () => {
                for (const item of order.orderItems) {
                    await updateStock(item.product, item.quantity, session);
                }
                order.shippedAt = Date.now();
                order.orderStatus = req.body.status;
                await order.save({ validateBeforeSave: false, session });
            });
        } finally {
            session.endSession();
        }
    } else {
        order.orderStatus = req.body.status;
        if (req.body.status === "Delivered") {
            order.deliveredAt = Date.now();
            // F3 — COD cash is collected on delivery: reconcile payment now.
            if (order.paymentMethod === 'COD' && order.paymentInfo.status !== 'COD-Paid') {
                order.paymentInfo.status = 'COD-Paid';
                order.paidAt = Date.now();
            }
        }
        await order.save({ validateBeforeSave: false });
    }

    // Push the new status to any live order-tracking streams. After the commit
    // above, never inside the transaction — a rollback must not emit a phantom
    // status. Fire-and-forget: an emit failure must not fail the admin's update.
    publishOrderUpdate(order._id.toString(), {
        orderStatus: order.orderStatus,
        shippedAt: order.shippedAt,
        deliveredAt: order.deliveredAt,
        createdAt: order.createdAt,
    });
    // Live-update the admin dashboard metrics (status changed).
    publishAdminOrderEvent('order:updated', { orderId: order._id.toString(), orderStatus: order.orderStatus });

    // F5 — in-app notification for customer-facing status transitions. Recipient is
    // order.user (the CUSTOMER), NOT req.user (the admin performing the update).
    // Post-commit, same region as the realtime emits above; best-effort (the service
    // swallows its own errors and never throws into this request).
    const notify = STATUS_NOTIFY[order.orderStatus];
    if (notify) {
        await createNotification({
            user: order.user,
            type: notify.type,
            title: notify.title,
            message: notify.message,
            link: `/order/${order._id}`,
            meta: { orderId: order._id.toString(), orderStatus: order.orderStatus },
        });
    }

    res.status(200).json({
        success: true
    });
});

async function updateStock(id, quantity, session) {
    // Atomic, conditional decrement: only succeeds when enough stock remains,
    // preventing lost updates under concurrency and negative stock.
    const result = await Product.updateOne(
        { _id: id, stock: { $gte: quantity } },
        { $inc: { stock: -quantity } },
        { session }
    );

    if (result.matchedCount === 0) {
        throw new ErrorHandler("Insufficient stock to fulfill order", 400);
    }
}

// Delete Order ---ADMIN
exports.deleteOrder = asyncErrorHandler(async (req, res, next) => {

    const order = await Order.findById(req.params.id);

    if (!order) {
        return next(new ErrorHandler("Order Not Found", 404));
    }

    await order.remove();

    // Live-update the admin dashboard metrics (order removed).
    publishAdminOrderEvent('order:deleted', { orderId: order._id.toString() });

    res.status(200).json({
        success: true,
    });
});
