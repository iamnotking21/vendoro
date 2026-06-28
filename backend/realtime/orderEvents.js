const { publish, subscribe } = require('./bus');

// Domain wrapper over the real-time bus (./bus handles in-process vs. Redis
// fan-out). Two logical channel families:
//   order:<id>   -> per-order status pushes to that order's tracker
//   admin:orders -> order lifecycle events for the admin dashboard
const ADMIN_ORDERS_CHANNEL = 'admin:orders';

// --- Per-order status (customer order tracking) ---

// Called AFTER a status change is durably persisted. Never inside a
// transaction — a rollback must not emit a phantom status.
function publishOrderUpdate(orderId, payload) {
    publish(`order:${orderId}`, payload);
}

function subscribeOrderUpdate(orderId, handler) {
    return subscribe(`order:${orderId}`, handler);
}

// --- Admin dashboard (live order metrics) ---

// Signals that the order set changed so the dashboard refreshes its metrics.
// `event` is one of 'order:new' | 'order:updated' | 'order:deleted'. The
// payload is intentionally light — the client refetches the authoritative
// aggregate rather than trusting a pushed delta to recompute charts.
function publishAdminOrderEvent(event, data = {}) {
    publish(ADMIN_ORDERS_CHANNEL, { event, ...data });
}

function subscribeAdminOrderEvents(handler) {
    return subscribe(ADMIN_ORDERS_CHANNEL, handler);
}

module.exports = {
    publishOrderUpdate,
    subscribeOrderUpdate,
    publishAdminOrderEvent,
    subscribeAdminOrderEvents,
};
