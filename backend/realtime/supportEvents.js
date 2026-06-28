const { publish } = require('./bus');

// Domain wrapper over the real-time bus for support-ticket ("My Chats") updates.
// Rides the SAME per-user channel family as notifications (`user:<userId>`) so it
// reuses the one SSE connection and the shared per-user stream budget — no new
// channel family, no second transport (see notificationEvents.js for the rationale).
//
// FRAME ENVELOPE on `user:<userId>`: `{ event, data }`. This module adds:
//   { event: 'chat', data: <serialized SupportTicket (owner shape)> }
// streamController.streamNotifications switches on `event` and maps 'chat' onto a
// named SSE `chat` event. `userId` MUST be stringified by the caller so the channel
// name is stable — same convention as publishNotification / streamOrderStatus.
//
// Call AFTER the ticket write has committed; this is a live hint, never a gate on
// the reply/status write succeeding.
function publishTicketUpdate(userId, ticket) {
    publish(`user:${userId}`, { event: 'chat', data: ticket });
}

module.exports = { publishTicketUpdate };
