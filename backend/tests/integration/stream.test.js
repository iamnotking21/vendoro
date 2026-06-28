const { EventEmitter } = require('events');
const mongoose = require('mongoose');

const db = require('../helpers/db');
const { createUser, createAdmin, createOrder } = require('../helpers/factories');

const { streamOrderStatus, streamAdminOrders } = require('../../controllers/streamController');
const { publishOrderUpdate, publishAdminOrderEvent } = require('../../realtime/orderEvents');

// ---------------------------------------------------------------------------
// SSE handlers are long-lived: they keep the response open and register a
// `req` 'close' listener for teardown. We therefore drive the EXPORTED handler
// functions directly with hand-rolled req/res doubles instead of letting
// supertest await a response to completion (which would hang).
//
//   - req  : a real EventEmitter so we can emit('close') to simulate the
//            client disconnecting; we attach .user and .params ourselves.
//   - res  : records writeHead / write / flushHeaders / end. The controller
//            uses res.writeHead(200, headers) (NOT setHeader) and emits each
//            SSE frame as three res.write() calls: `id:`, `event:`, `data:`.
//
// The bus (../../realtime/bus) has no REDIS_URL in the test env, so publish()
// delivers in-process via a module-level EventEmitter. The handler subscribes
// on that same instance, so publishOrderUpdate / publishAdminOrderEvent reach
// our open stream synchronously. We always emit('close') to unsubscribe and
// clearInterval the heartbeat — otherwise the 25s timer leaks an open handle.
// ---------------------------------------------------------------------------

function makeReq({ user, params = {} } = {}) {
    const req = new EventEmitter();
    req.user = user;
    req.params = params;
    return req;
}

function makeRes() {
    const res = {
        writableEnded: false,
        writeHead: jest.fn(),
        write: jest.fn(),
        flushHeaders: jest.fn(),
        end: jest.fn(function () {
            res.writableEnded = true;
        }),
    };
    return res;
}

// The SSE frame is `id: N\n`, then `event: <e>\n`, then `data: <json>\n\n`.
// So the data line for an event is the write immediately after its event line.
function eventLines(res) {
    return res.write.mock.calls.map((c) => c[0]);
}
function sawEvent(res, event) {
    return eventLines(res).some((line) => line === `event: ${event}\n`);
}
function dataForEvent(res, event) {
    const lines = eventLines(res);
    const idx = lines.findIndex((line) => line === `event: ${event}\n`);
    return idx === -1 ? null : lines[idx + 1];
}

beforeAll(async () => {
    await db.connect();
});

afterEach(async () => {
    // Defensive: if a fake-timer test failed before restoring, make sure the DB
    // clear() below (which needs real timers) does not hang.
    jest.useRealTimers();
    await db.clear();
});

afterAll(async () => {
    await db.close();
});

// ===========================================================================
// streamOrderStatus  (GET /api/v1/order/:id/stream)
// ===========================================================================
describe('streamOrderStatus', () => {
    it('sets SSE headers, flushes them, and writes an initial status snapshot for the owner', async () => {
        const user = await createUser();
        const order = await createOrder({ user: user._id });

        const req = makeReq({
            user: { _id: user._id, role: 'user' },
            params: { id: order._id.toString() },
        });
        const res = makeRes();
        const next = jest.fn();

        await streamOrderStatus(req, res, next);

        // Exact SSE headers the controller commits via writeHead.
        expect(res.writeHead).toHaveBeenCalledWith(
            200,
            expect.objectContaining({
                'Content-Type': 'text/event-stream',
                'Cache-Control': 'no-cache, no-transform',
                Connection: 'keep-alive',
                'X-Accel-Buffering': 'no',
            }),
        );
        expect(res.flushHeaders).toHaveBeenCalledTimes(1);

        // Immediate snapshot so a reconnecting client self-heals to current truth.
        expect(sawEvent(res, 'status')).toBe(true);
        expect(dataForEvent(res, 'status')).toContain('"orderStatus":"Processing"');
        expect(next).not.toHaveBeenCalled();

        // Teardown: clear the heartbeat + unsubscribe so no timer/listener leaks.
        req.emit('close');
        expect(res.end).toHaveBeenCalled();
    });

    it('responds 404 (via next) when the order does not exist, without opening a stream', async () => {
        const user = await createUser();
        const req = makeReq({
            user: { _id: user._id, role: 'user' },
            params: { id: new mongoose.Types.ObjectId().toString() },
        });
        const res = makeRes();
        const next = jest.fn();

        await streamOrderStatus(req, res, next);

        expect(next).toHaveBeenCalledTimes(1);
        const err = next.mock.calls[0][0];
        expect(err.statusCode).toBe(404);
        expect(err.message).toBe('Order Not Found');
        // Never reached openStream: no headers, no body.
        expect(res.writeHead).not.toHaveBeenCalled();
        expect(res.write).not.toHaveBeenCalled();
    });

    it('OWNERSHIP gate: a non-owner non-admin gets 404 and is never subscribed', async () => {
        const owner = await createUser();
        const intruder = await createUser();
        const order = await createOrder({ user: owner._id });

        const req = makeReq({
            user: { _id: intruder._id, role: 'user' },
            params: { id: order._id.toString() },
        });
        const res = makeRes();
        const next = jest.fn();

        await streamOrderStatus(req, res, next);

        expect(next).toHaveBeenCalledTimes(1);
        expect(next.mock.calls[0][0].statusCode).toBe(404);
        // Gate fires before openStream: no SSE plumbing established.
        expect(res.writeHead).not.toHaveBeenCalled();

        // Prove no subscription happened: a published update must not write.
        res.write.mockClear();
        publishOrderUpdate(order._id.toString(), { orderStatus: 'Shipped' });
        expect(res.write).not.toHaveBeenCalled();
    });

    it('allows an admin to stream another user\'s order', async () => {
        const owner = await createUser();
        const admin = await createAdmin();
        const order = await createOrder({ user: owner._id });

        const req = makeReq({
            user: { _id: admin._id, role: 'admin' },
            params: { id: order._id.toString() },
        });
        const res = makeRes();
        const next = jest.fn();

        await streamOrderStatus(req, res, next);

        expect(next).not.toHaveBeenCalled();
        expect(res.writeHead).toHaveBeenCalledWith(200, expect.any(Object));
        expect(sawEvent(res, 'status')).toBe(true);

        req.emit('close');
    });

    it('pushes a res.write on every published update for that order, and stops after close (idempotent cleanup)', async () => {
        const user = await createUser();
        const order = await createOrder({ user: user._id });
        const channelId = order._id.toString();

        const req = makeReq({
            user: { _id: user._id, role: 'user' },
            params: { id: channelId },
        });
        const res = makeRes();
        const next = jest.fn();

        await streamOrderStatus(req, res, next);

        // Live push on the order's channel -> a 'status' frame is written.
        res.write.mockClear();
        publishOrderUpdate(channelId, { orderStatus: 'Shipped', shippedAt: new Date() });
        expect(sawEvent(res, 'status')).toBe(true);
        expect(dataForEvent(res, 'status')).toContain('"orderStatus":"Shipped"');

        // Client disconnect -> unsubscribe + clear heartbeat + res.end.
        req.emit('close');
        expect(res.end).toHaveBeenCalled();

        // After close, further publishes on the same channel are no-ops (unsubscribed).
        res.write.mockClear();
        publishOrderUpdate(channelId, { orderStatus: 'Delivered' });
        expect(res.write).not.toHaveBeenCalled();

        // Cleanup is idempotent: a second close must not throw or re-emit anything.
        expect(() => req.emit('close')).not.toThrow();
        expect(res.write).not.toHaveBeenCalled();
    });
});

// ===========================================================================
// streamAdminOrders  (GET /api/v1/admin/orders/stream)
// These exercise only the bus + openStream, so they need no DB row; we hand
// the handler a synthetic admin user (openStream only reads req.user._id).
// ===========================================================================
describe('streamAdminOrders', () => {
    it('writes a ready event, pushes admin lifecycle events, and stops after close', async () => {
        const req = makeReq({ user: { _id: 'admin-ready-1', role: 'admin' } });
        const res = makeRes();
        const next = jest.fn();

        await streamAdminOrders(req, res, next);

        expect(res.writeHead).toHaveBeenCalledWith(200, expect.any(Object));
        expect(sawEvent(res, 'ready')).toBe(true);
        expect(next).not.toHaveBeenCalled();

        // A lifecycle event on the admin channel -> an 'orders' frame.
        res.write.mockClear();
        publishAdminOrderEvent('order:new', { orderId: 'o-123' });
        expect(sawEvent(res, 'orders')).toBe(true);
        expect(dataForEvent(res, 'orders')).toContain('"event":"order:new"');

        // Disconnect -> unsubscribe; subsequent admin events are no-ops.
        req.emit('close');
        expect(res.end).toHaveBeenCalled();

        res.write.mockClear();
        publishAdminOrderEvent('order:updated', { orderId: 'o-123' });
        expect(res.write).not.toHaveBeenCalled();
    });

    it('writes a heartbeat ping on the interval and stops pinging after close', async () => {
        jest.useFakeTimers();
        try {
            const req = makeReq({ user: { _id: 'admin-heartbeat-1', role: 'admin' } });
            const res = makeRes();
            const next = jest.fn();

            await streamAdminOrders(req, res, next);

            // Advance past the 25s heartbeat -> a comment ping is written.
            res.write.mockClear();
            jest.advanceTimersByTime(25000);
            expect(res.write).toHaveBeenCalledWith(': ping\n\n');

            // Close clears the interval -> no further pings.
            req.emit('close');
            res.write.mockClear();
            jest.advanceTimersByTime(25000 * 3);
            expect(res.write).not.toHaveBeenCalled();
        } finally {
            jest.useRealTimers();
        }
    });
});

// ===========================================================================
// Per-user connection cap (openStream, MAX_STREAMS_PER_USER = 5)
// activeStreams is keyed by userId; we use a dedicated synthetic user and
// close every opened stream so its count returns to zero (no handle leaks,
// no bleed into other tests, which use distinct user ids).
// ===========================================================================
describe('openStream per-user connection cap', () => {
    it('rejects the 6th concurrent stream with 429, then accepts again after one closes', async () => {
        const userId = 'cap-user-1';
        const open = [];

        // Open 5 concurrent streams successfully (no close yet).
        for (let i = 0; i < 5; i++) {
            const req = makeReq({ user: { _id: userId, role: 'admin' } });
            const res = makeRes();
            const next = jest.fn();
            await streamAdminOrders(req, res, next);

            expect(next).not.toHaveBeenCalled();
            expect(res.writeHead).toHaveBeenCalledTimes(1);
            open.push({ req, res });
        }

        // The 6th is over cap: rejected via next(429), no headers written.
        const overReq = makeReq({ user: { _id: userId, role: 'admin' } });
        const overRes = makeRes();
        const overNext = jest.fn();
        await streamAdminOrders(overReq, overRes, overNext);

        expect(overNext).toHaveBeenCalledTimes(1);
        const err = overNext.mock.calls[0][0];
        expect(err.statusCode).toBe(429);
        expect(err.message).toBe('Too many open streams');
        expect(overRes.writeHead).not.toHaveBeenCalled();

        // Closing one stream decrements the active count, freeing a slot.
        open[0].req.emit('close');

        const reopenReq = makeReq({ user: { _id: userId, role: 'admin' } });
        const reopenRes = makeRes();
        const reopenNext = jest.fn();
        await streamAdminOrders(reopenReq, reopenRes, reopenNext);

        expect(reopenNext).not.toHaveBeenCalled();
        expect(reopenRes.writeHead).toHaveBeenCalledTimes(1);

        // Teardown: close every still-open stream so no heartbeat timer leaks
        // and the cap counter for this user returns to zero.
        for (let i = 1; i < open.length; i++) open[i].req.emit('close');
        reopenReq.emit('close');
    });
});
