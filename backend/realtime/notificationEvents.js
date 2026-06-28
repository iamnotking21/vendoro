const { publish, subscribe } = require('./bus');

// Domain wrapper over the real-time bus (./bus handles in-process vs. Redis
// fan-out). One logical channel family:
//   user:<userId>  -> per-user push channel (notifications today, extensible later)
//
// Chosen over `notifications:<userId>` so a single per-user channel can later carry
// other personal pushes (account alerts, price-drop pings) by discriminating on the
// frame's `event` field, without minting a new channel family.
//
// FRAME ENVELOPE: every frame on this channel is `{ event, data }`. Today:
//   { event: 'notification', data: <serialized Notification> }
//   { event: 'unread',       data: { unreadCount: <int> } }
// The SSE handler (streamController.streamNotifications) switches on `event` to map
// each frame onto the matching named SSE event. `userId` must be stringified by the
// caller (`user._id.toString()`) so the channel name is stable — same convention
// streamOrderStatus uses for `order:<id>`.

// Push a freshly-created notification (already serialized to the public shape) to
// the user's channel. Called AFTER the Notification doc is durably persisted —
// never inside a transaction; a rollback must not emit a phantom.
function publishNotification(userId, notification) {
    publish(`user:${userId}`, { event: 'notification', data: notification });
}

// Push the user's absolute unread total (never a delta) so the badge self-heals on
// a missed frame. Carries the same `unreadCount` key the REST endpoints use.
function publishUnread(userId, unreadCount) {
    publish(`user:${userId}`, { event: 'unread', data: { unreadCount } });
}

// Subscribe to a user's push channel. Returns an unsubscribe fn. The handler
// receives the raw `{ event, data }` frame and is responsible for dispatch.
function subscribeUserNotifications(userId, handler) {
    return subscribe(`user:${userId}`, handler);
}

module.exports = {
    publishNotification,
    publishUnread,
    subscribeUserNotifications,
};
