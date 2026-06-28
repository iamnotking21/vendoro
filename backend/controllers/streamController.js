const asyncErrorHandler = require('../middlewares/asyncErrorHandler');
const Order = require('../models/orderModel');
const Notification = require('../models/notificationModel');
const ErrorHandler = require('../utils/errorHandler');
const { subscribeOrderUpdate, subscribeAdminOrderEvents } = require('../realtime/orderEvents');
const { subscribeUserNotifications } = require('../realtime/notificationEvents');

// Cap concurrent streams per user so a single client can't open unbounded
// long-lived connections (each holds a socket + listener + heartbeat timer).
const MAX_STREAMS_PER_USER = 5;
const HEARTBEAT_MS = 25000;
const activeStreams = new Map(); // userId -> open stream count

// Shared SSE plumbing: set headers, return a send() fn and a per-user-capped
// teardown. Returns null (after sending a 429 via next) if the user is over cap.
function openStream(req, res, next) {
    const userId = req.user._id.toString();
    const open = activeStreams.get(userId) || 0;
    if (open >= MAX_STREAMS_PER_USER) {
        next(new ErrorHandler("Too many open streams", 429));
        return null;
    }
    activeStreams.set(userId, open + 1);

    res.writeHead(200, {
        'Content-Type': 'text/event-stream',
        'Cache-Control': 'no-cache, no-transform',
        'Connection': 'keep-alive',
        'X-Accel-Buffering': 'no', // stop nginx/proxy buffering the stream
    });
    if (typeof res.flushHeaders === 'function') res.flushHeaders();

    let eventId = 0;
    const send = (event, data) => {
        eventId += 1;
        res.write(`id: ${eventId}\n`);
        res.write(`event: ${event}\n`);
        res.write(`data: ${JSON.stringify(data)}\n\n`);
    };

    const heartbeat = setInterval(() => res.write(': ping\n\n'), HEARTBEAT_MS);

    let cleaned = false;
    const onClose = (extra) => {
        if (cleaned) return;
        cleaned = true;
        clearInterval(heartbeat);
        if (typeof extra === 'function') extra();
        const remaining = (activeStreams.get(userId) || 1) - 1;
        if (remaining <= 0) activeStreams.delete(userId);
        else activeStreams.set(userId, remaining);
    };

    return { send, onClose };
}

// Live order status via Server-Sent Events.
// GET /api/v1/order/:id/stream  (behind isAuthenticatedUser)
//
// Server -> client only. The browser's EventSource sends the httpOnly `token`
// cookie same-origin, so the existing auth middleware authenticates the stream
// with no extra token plumbing, and it auto-reconnects on transport drops.
exports.streamOrderStatus = asyncErrorHandler(async (req, res, next) => {

    const order = await Order.findById(req.params.id).select('user orderStatus shippedAt deliveredAt createdAt');

    if (!order) {
        return next(new ErrorHandler("Order Not Found", 404));
    }

    // Same ownership rule as getSingleOrderDetails: owner or admin only.
    if (order.user.toString() !== req.user._id.toString() && req.user.role !== "admin") {
        return next(new ErrorHandler("Order Not Found", 404));
    }

    const stream = openStream(req, res, next);
    if (!stream) return; // over per-user cap; 429 already sent

    // Snapshot immediately: a client reconnecting after a missed change gets the
    // current truth, so the tracker self-heals without a durable event log.
    stream.send('status', {
        orderStatus: order.orderStatus,
        shippedAt: order.shippedAt,
        deliveredAt: order.deliveredAt,
        createdAt: order.createdAt,
    });

    // Live push on every committed status change for this order.
    const unsubscribe = subscribeOrderUpdate(req.params.id, (payload) => {
        stream.send('status', payload);
    });

    req.on('close', () => {
        stream.onClose(unsubscribe);
        res.end();
    });
});

// Live admin order metrics via Server-Sent Events.
// GET /api/v1/admin/orders/stream  (behind isAuthenticatedUser + authorizeRoles("admin"))
//
// Pushes lightweight lifecycle events (order:new / order:updated / order:deleted);
// the dashboard refetches the authoritative aggregate on each, so charts stay
// the single source of truth rather than trusting a pushed delta.
exports.streamAdminOrders = asyncErrorHandler(async (req, res, next) => {

    const stream = openStream(req, res, next);
    if (!stream) return; // over per-user cap; 429 already sent

    // Tell the client it's live; it can do an initial fetch on connect.
    stream.send('ready', { ts: Date.now() });

    const unsubscribe = subscribeAdminOrderEvents((payload) => {
        stream.send('orders', payload);
    });

    req.on('close', () => {
        stream.onClose(unsubscribe);
        res.end();
    });
});

// Live in-app notifications via Server-Sent Events.
// GET /api/v1/notifications/stream  (behind isAuthenticatedUser)
//
// Lives HERE (not notificationController) on purpose: it reuses the private
// openStream() + the single shared `activeStreams` Map, so order, admin and
// notification streams all draw from the SAME per-user budget of 5 sockets — a
// user can't hold 5 order streams PLUS 5 notification streams. Self-scoped: it
// subscribes only to the caller's own `user:<id>` channel, so there is no :id and
// no cross-user access surface; ownership is implicit in the channel key.
exports.streamNotifications = asyncErrorHandler(async (req, res, next) => {

    const userId = req.user._id.toString();

    // Read the snapshot BEFORE opening the stream. openStream() writes the SSE
    // headers and increments the shared per-user counter; if the count threw
    // after that, we'd double-write headers (500) AND leak a slot from the shared
    // budget — permanently locking the user out of order/admin/notif streams too.
    // streamOrderStatus does its DB read first for the same reason.
    const unreadCount = await Notification.countDocuments({ user: userId, read: false });

    const stream = openStream(req, res, next);
    if (!stream) return; // over the SHARED per-user cap; 429 already sent

    // Snapshot on connect so a client reconnecting after a missed push self-heals.
    stream.send('ready', { ts: Date.now(), unreadCount });

    // Live push: dispatch each `{ event, data }` frame on the user's channel onto
    // the matching named SSE event. `notification` carries the full serialized row;
    // `unread` carries the absolute count.
    const unsubscribe = subscribeUserNotifications(userId, (frame) => {
        if (!frame || typeof frame !== 'object') return;
        if (frame.event === 'unread') {
            stream.send('unread', frame.data);
        } else if (frame.event === 'notification') {
            stream.send('notification', frame.data);
        } else if (frame.event === 'chat') {
            // My Chats live update — a support reply / status change on one of the
            // caller's own tickets (same per-user channel, see supportEvents.js).
            stream.send('chat', frame.data);
        }
    });

    req.on('close', () => {
        stream.onClose(unsubscribe);
        res.end();
    });
});
