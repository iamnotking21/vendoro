// Unit-style tests for the rate-limit middleware factory (backend/middlewares/rateLimit.js).
//
// These exercise makeLimiter in isolation: a throwaway express app per test mounts a
// single limiter (max:2) on a GET route, with the real error middleware as the tail so
// the 429 -> JSON envelope path is covered too. No Mongo/Redis: REDIS_URL is unset in
// tests, so buildStore() falls back to express-rate-limit's in-memory MemoryStore, and a
// fresh app per test gives each its own counter (no shared state between tests).
//
// env.js sets DISABLE_RATE_LIMIT='true' globally so unrelated suites can't trip 429s.
// The limiter's skip fn reads that flag PER REQUEST, so here we flip it to 'false' in
// beforeEach and restore the prior value in afterEach — leaving the global default intact
// for every other suite.

const express = require('express');
const request = require('supertest');

const { makeLimiter } = require('../../middlewares/rateLimit');
const errorMiddleware = require('../../middlewares/error');

const MESSAGE = 'Too many requests in the test, slow down.';

// Build a minimal app whose only job is to surface the limiter's behaviour.
function buildApp() {
    const app = express();
    app.use(express.json());

    const limiter = makeLimiter({
        windowMs: 60 * 1000, // long enough that the window never resets mid-test
        max: 2,
        prefix: 'rl:test:',
        message: MESSAGE,
    });

    app.get('/limited', limiter, (req, res) => res.status(200).json({ ok: true }));
    app.use(errorMiddleware);
    return app;
}

// Case-insensitive header lookup (HTTP headers are case-insensitive; supertest
// lower-cases them, but assert defensively).
const hasHeader = (res, name) =>
    Object.keys(res.headers).some((k) => k.toLowerCase() === name.toLowerCase());

describe('makeLimiter (rate-limit middleware)', () => {
    let prevFlag;

    beforeEach(() => {
        // env.js disables limiting globally; turn it ON for these tests only.
        prevFlag = process.env.DISABLE_RATE_LIMIT;
        process.env.DISABLE_RATE_LIMIT = 'false';
    });

    afterEach(() => {
        // Restore so the global 'true' default holds for every other suite.
        if (prevFlag === undefined) {
            delete process.env.DISABLE_RATE_LIMIT;
        } else {
            process.env.DISABLE_RATE_LIMIT = prevFlag;
        }
    });

    it('allows requests up to the configured max', async () => {
        const app = buildApp();

        const first = await request(app).get('/limited');
        const second = await request(app).get('/limited');

        expect(first.status).toBe(200);
        expect(first.body).toEqual({ ok: true });
        expect(second.status).toBe(200);
        expect(second.body).toEqual({ ok: true });
    });

    it('429s the request that exceeds max, with the configured message in the JSON envelope', async () => {
        const app = buildApp();

        await request(app).get('/limited'); // 1
        await request(app).get('/limited'); // 2 (at the limit)
        const blocked = await request(app).get('/limited'); // 3 (over)

        expect(blocked.status).toBe(429);
        expect(blocked.body.success).toBe(false);
        expect(blocked.body.message).toBe(MESSAGE);
    });

    it('emits standard RateLimit / Retry-After headers on the 429', async () => {
        const app = buildApp();

        await request(app).get('/limited');
        await request(app).get('/limited');
        const blocked = await request(app).get('/limited');

        expect(blocked.status).toBe(429);
        // standardHeaders:true (draft) sets RateLimit-* ; the handler path also yields
        // Retry-After. Assert at least one of the canonical headers is present.
        expect(hasHeader(blocked, 'ratelimit-limit') || hasHeader(blocked, 'retry-after')).toBe(
            true
        );
    });

    it('skips limiting entirely when DISABLE_RATE_LIMIT==="true" (read per request)', async () => {
        process.env.DISABLE_RATE_LIMIT = 'true';
        const app = buildApp();

        // Fire well beyond max:2 — every one should pass because skip() short-circuits.
        for (let i = 0; i < 6; i++) {
            const res = await request(app).get('/limited');
            expect(res.status).toBe(200);
        }
    });
});
