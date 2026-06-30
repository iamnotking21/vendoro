const asyncErrorHandler = require('../middlewares/asyncErrorHandler');
const Order = require('../models/orderModel');
const Notification = require('../models/notificationModel');
const ErrorHandler = require('../utils/errorHandler');
const { subscribeOrderUpdate, subscribeAdminOrderEvents } = require('../realtime/orderEvents');
const { subscribeUserNotifications } = require('../realtime/notificationEvents');
const { subscribe } = require('../realtime/bus');
const presenceTracker = require('../realtime/presenceTracker');

// Cap concurrent streams per user so a single client can't open unbounded
// long-lived connections (each holds a socket + listener + heartbeat timer).
const MAX_STREAMS_PER_USER = 5;
const HEARTBEAT_MS = 25000;
// Presence freshness refresh — comfortably inside presenceTracker's TTL (≈60s) so a live
// connection never goes stale, but frequent enough that a dead one expires promptly.
const PRESENCE_HEARTBEAT_MS = 20000;
const activeStreams = new Map(); // userId -> open stream count
let connSeq = 0;
const nextConnId = (userId) => `${userId}:${Date.now()}:${(connSeq += 1)}`;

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

// Live in-app notifications + F9 live chat via Server-Sent Events.
// GET /api/v1/notifications/stream  (behind isAuthenticatedUser)
//
// Lives HERE (not notificationController) on purpose: it reuses the private
// openStream() + the single shared `activeStreams` Map, so order, admin and
// notification streams all draw from the SAME per-user budget of 5 sockets — a
// user can't hold 5 order streams PLUS 5 notification streams. Self-scoped: it
// subscribes only to the caller's own `user:<id>` channel, so there is no :id and
// no cross-user access surface; ownership is implicit in the channel key.
//
// F9 (realtime contract §6): this ONE stream now also carries the live chat surface.
// It multiplexes the existing per-user frames (notification/unread/chat) with the four
// new chat frames (message/receipt/typing/presence) on the SAME EventSource — no new
// transport, no WebSocket. Support/admin streams ALSO bind the shared Support channels;
// presence is tracked off this stream's connect/disconnect (presenceTracker, §5).
exports.streamNotifications = asyncErrorHandler(async (req, res, next) => {

    const userId = req.user._id.toString();
    const isSupport = req.user.role === 'admin'; // shared-Support identity predicate (api §1 / realtime R1)

    // Read the snapshot BEFORE opening the stream. openStream() writes the SSE
    // headers and increments the shared per-user counter; if the count threw
    // after that, we'd double-write headers (500) AND leak a slot from the shared
    // budget — permanently locking the user out of order/admin/notif streams too.
    // streamOrderStatus does its DB read first for the same reason.
    const unreadCount = await Notification.countDocuments({ user: userId, read: false });

    const stream = openStream(req, res, next);
    if (!stream) return; // over the SHARED per-user cap; 429 already sent

    // Snapshot on connect so a client reconnecting after a missed push self-heals.
    // A CUSTOMER additionally learns the shared-Support presence immediately, so the
    // "Support online" signal survives a reconnect without waiting for a transition
    // (realtime §5; the frontend reads `ready`.supportOnline). The agent snapshot is
    // unchanged — each conversation's customer presence rides the inbox REST response,
    // keeping this snapshot O(1).
    const ready = { ts: Date.now(), unreadCount };
    if (!isSupport) ready.supportOnline = await presenceTracker.isSupportOnline();
    stream.send('ready', ready);

    // Presence (realtime §5): this open chat stream makes the user reachable. Tracked
    // here (not in openStream) so presence stays chat-scoped and off the shared
    // order/admin streams. Called AFTER the `ready` send so the connecting client's
    // own snapshot isn't racing its own transition frame. Each connection has its own
    // connId so the heartbeat-TTL tracker can expire a dead one independently.
    const connId = nextConnId(userId);
    await presenceTracker.onConnect(userId, req.user.role, connId);
    // Refresh this connection's presence freshness on an interval (heartbeat-TTL): a
    // crashed instance stops refreshing and its presence expires instead of leaking.
    const presenceHeartbeat = setInterval(
        () => presenceTracker.heartbeat(userId, req.user.role, connId),
        PRESENCE_HEARTBEAT_MS,
    );

    // One handler maps each {event,data} bus frame onto the matching named SSE event.
    // The bus `data` is ALREADY the byte-identical serialized shape (chatEvents.js /
    // presenceTracker.js), so this is a pure passthrough — no reshaping (one-serialize
    // discipline). Reused VERBATIM across every channel this connection binds, so
    // support-inbox frames map onto the SAME named events with no duplicate logic.
    const onFrame = (frame) => {
        if (!frame || typeof frame !== 'object') return;
        if (frame.event === 'unread') stream.send('unread', frame.data);
        else if (frame.event === 'notification') stream.send('notification', frame.data);
        else if (frame.event === 'chat') stream.send('chat', frame.data); // legacy My Chats (SupportTicket)
        else if (frame.event === 'message') stream.send('message', frame.data);   // F9
        else if (frame.event === 'message_update') stream.send('message_update', frame.data); // F9 P2 (reactions/edit/delete)
        else if (frame.event === 'receipt') stream.send('receipt', frame.data);   // F9
        else if (frame.event === 'typing') stream.send('typing', frame.data);     // F9
        else if (frame.event === 'presence') stream.send('presence', frame.data); // F9
    };

    // CHANNEL SUBSCRIPTIONS + AUTHZ (realtime R1 — this is the authz boundary).
    // Own user channel: subscribeUserNotifications keys off req.user._id and there is
    // NO :id param, so a connection can ONLY ever bind to its OWN `user:<id>` channel —
    // cross-user subscription is structurally impossible (no id to tamper with).
    const unsubscribers = [subscribeUserNotifications(userId, onFrame)];

    if (isSupport) {
        // HARD authz boundary: ONLY role==='admin' may join `support:inbox`. It
        // multiplexes EVERY customer's messages/typing/receipts, so a non-admin
        // joining it would read other tenants' private threads (R1/R9). Agents also
        // bind `presence:support` to mirror the shared-Support aggregate state.
        unsubscribers.push(subscribe('support:inbox', onFrame));
        unsubscribers.push(subscribe('presence:support', onFrame));
    } else {
        // Customers bind the LOW-SENSITIVITY support-aggregate presence channel so
        // they receive LIVE "Support online/offline" transitions (the `ready` snapshot
        // only covers the connect instant). It carries the {userId:null} aggregate
        // boolean ONLY — never another tenant's message/typing/receipt data — so it is
        // safe to fan to every customer (realtime §1 topology: customers subscribe here).
        unsubscribers.push(subscribe('presence:support', onFrame));
    }

    req.on('close', () => {
        // Tear down: stop the heartbeat + decrement the shared budget, unsubscribe
        // EVERY channel this connection bound, and fire the presence disconnect (which
        // publishes offline/last-seen on the last stream close).
        stream.onClose(() => unsubscribers.forEach((fn) => fn()));
        clearInterval(presenceHeartbeat);
        // best-effort, fire-and-forget on teardown (internally swallows store errors).
        presenceTracker.onDisconnect(userId, req.user.role, connId);
        res.end();
    });
});
