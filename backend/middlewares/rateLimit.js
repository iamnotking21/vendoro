const rateLimit = require('express-rate-limit');
const { RedisStore } = require('rate-limit-redis');
const { getClient } = require('../utils/redisClient');
const ErrorHandler = require('../utils/errorHandler');

// Build a rate-limit store. When REDIS_URL is configured the counters live in
// Redis so the limit is shared across every instance; otherwise express-rate-limit
// uses its in-memory store (per-process — correct for single-instance/dev, but it
// multiplies the effective limit by the instance count, so multi-instance
// deployments MUST set REDIS_URL). Each limiter gets its own key prefix.
function buildStore(prefix) {
    const client = getClient();
    if (!client) return undefined; // -> default MemoryStore

    return new RedisStore({
        prefix,
        // rate-limit-redis v4 sendCommand contract for an ioredis client.
        sendCommand: (...args) => client.call(...args),
    });
}

// 429s route through the existing ErrorHandler/error middleware so the JSON
// envelope is identical to every other API error. express-rate-limit has
// already set the RateLimit-* headers (and Retry-After) before this runs.
function makeLimiter({ windowMs, max, prefix, message }) {
    return rateLimit({
        windowMs,
        max,
        standardHeaders: true, // RateLimit-* (draft-7) + Retry-After
        legacyHeaders: false,
        store: buildStore(prefix),
        // Read the flag at request time so tests can toggle it per request.
        skip: () => process.env.DISABLE_RATE_LIMIT === 'true',
        handler: (req, res, next) =>
            next(new ErrorHandler(message || 'Too many requests, please try again later.', 429)),
    });
}

const minutes = (n) => n * 60 * 1000;
const int = (v, fallback) => (v ? parseInt(v, 10) : fallback);

// Generous catch-all applied to every /api/v1 request.
const globalLimiter = makeLimiter({
    windowMs: minutes(15),
    max: int(process.env.RATE_LIMIT_GLOBAL_MAX, 600),
    prefix: 'rl:global:',
    message: 'Too many requests, please try again later.',
});

// Tight limiters for abuse-prone, sensitive endpoints.
const loginLimiter = makeLimiter({
    windowMs: minutes(15),
    max: int(process.env.RATE_LIMIT_LOGIN_MAX, 10),
    prefix: 'rl:login:',
    message: 'Too many login attempts, please try again after 15 minutes.',
});

const registerLimiter = makeLimiter({
    windowMs: minutes(60),
    max: int(process.env.RATE_LIMIT_REGISTER_MAX, 10),
    prefix: 'rl:register:',
    message: 'Too many accounts created from this IP, please try again later.',
});

const forgotPasswordLimiter = makeLimiter({
    windowMs: minutes(60),
    max: int(process.env.RATE_LIMIT_FORGOT_MAX, 5),
    prefix: 'rl:forgot:',
    message: 'Too many password reset requests, please try again later.',
});

const resetPasswordLimiter = makeLimiter({
    windowMs: minutes(60),
    max: int(process.env.RATE_LIMIT_RESET_MAX, 10),
    prefix: 'rl:reset:',
    message: 'Too many password reset attempts, please try again later.',
});

const refreshLimiter = makeLimiter({
    windowMs: minutes(15),
    max: int(process.env.RATE_LIMIT_REFRESH_MAX, 60),
    prefix: 'rl:refresh:',
    message: 'Too many refresh attempts, please try again later.',
});

const paymentLimiter = makeLimiter({
    windowMs: minutes(15),
    max: int(process.env.RATE_LIMIT_PAYMENT_MAX, 15),
    prefix: 'rl:payment:',
    message: 'Too many payment attempts, please try again later.',
});

const orderLimiter = makeLimiter({
    windowMs: minutes(15),
    max: int(process.env.RATE_LIMIT_ORDER_MAX, 30),
    prefix: 'rl:order:',
    message: 'Too many order requests, please try again later.',
});

// Gift-card code redemption: a bearer-code endpoint. Codes carry ~100 bits so
// brute force is infeasible, but this is the abuse/DoS backstop (security doc §4).
const giftCardRedeemLimiter = makeLimiter({
    windowMs: minutes(15),
    max: int(process.env.RATE_LIMIT_GIFTCARD_MAX, 10),
    prefix: 'rl:giftcard:',
    message: 'Too many gift card attempts, please try again later.',
});

// F9 chat — per-action backstops on top of the global limiter (api §6). The send
// limiter caps message-send (customer §3.5 + admin §4.4); the typing limiter caps the
// typing ping (§3.7 + §4.6), which bypasses persistence and so needs the same flood
// protection as send (realtime R9). The fine-grained per-(user,conversation) typing
// COLLAPSE (~1 publish / 2-3s) is a separate WAVE 2 throttle owned by realtime-engineer;
// these are the IP/global 429 backstops.
const chatSendLimiter = makeLimiter({
    windowMs: minutes(1),
    max: int(process.env.RATE_LIMIT_CHAT_SEND_MAX, 30),
    prefix: 'rl:chatsend:',
    message: 'You are sending messages too fast, please slow down.',
});

const chatTypingLimiter = makeLimiter({
    windowMs: minutes(1),
    max: int(process.env.RATE_LIMIT_CHAT_TYPING_MAX, 60),
    prefix: 'rl:chattyping:',
    message: 'Too many typing updates, please slow down.',
});

// Trust & safety REPORT backstop (customer §3.8 + admin §4.8). Reporting is a rare,
// deliberate action, so this is a low-max abuse cap that stops a single client stacking
// duplicate ChatReport rows (review-queue noise / storage growth) far below the global
// 600/15min. The frozen api contract (§3.8) keeps duplicate reports PERMITTED as audit
// records and defers dedupe to Phase 2, so we throttle rather than dedupe — the success
// path and response shape (201 `{success}`) are unchanged.
const chatReportLimiter = makeLimiter({
    windowMs: minutes(15),
    max: int(process.env.RATE_LIMIT_CHAT_REPORT_MAX, 10),
    prefix: 'rl:chatreport:',
    message: 'Too many reports submitted, please try again later.',
});

// F9 P1-A ATTACHMENT UPLOAD backstop (customer §P1-A.1 + admin §P1-A.1). Uploads are
// heavier than sends (GridFS write + magic-byte sniff + optional image probe), so the
// per-action cap (20/min) sits BELOW chatSendLimiter (30). Same store/skip/envelope as
// every other limiter; DISABLE_RATE_LIMIT skips it in tests.
const chatUploadLimiter = makeLimiter({
    windowMs: minutes(1),
    max: int(process.env.RATE_LIMIT_CHAT_UPLOAD_MAX, 20),
    prefix: 'rl:chatupload:',
    message: 'You are uploading too fast, please slow down.',
});

// F9 P1-A ATTACHMENT SERVE backstop (customer + admin §P1-A.6). The serve endpoint is a
// cheap cookie-gated GridFS read, but each bound image renders via its own
// /chat/attachments/:id request, so a thread with many images legitimately fans out — the
// cap is therefore HIGHER than send/upload (120/min) to never throttle normal rendering
// while still capping an id-iterating hotlink storm well below what the global 600/15min
// alone permits. Closes audit F3 (was: serve relied on the global limiter only).
const chatAttachmentServeLimiter = makeLimiter({
    windowMs: minutes(1),
    max: int(process.env.RATE_LIMIT_CHAT_SERVE_MAX, 120),
    prefix: 'rl:chatserve:',
    message: 'Too many attachment requests, please slow down.',
});

// F9 P3 LINK PREVIEW backstop. This endpoint makes a SERVER-SIDE fetch to a user-supplied URL
// (SSRF-guarded in utils/linkPreview.js), so it is abuse-prone (fan-out, scanning attempts);
// a tight per-action cap on top of the SSRF guard limits the blast radius.
const chatLinkPreviewLimiter = makeLimiter({
    windowMs: minutes(1),
    max: int(process.env.RATE_LIMIT_CHAT_LINKPREVIEW_MAX, 30),
    prefix: 'rl:chatlinkprev:',
    message: 'Too many link previews, please slow down.',
});

module.exports = {
    makeLimiter,
    globalLimiter,
    loginLimiter,
    registerLimiter,
    forgotPasswordLimiter,
    resetPasswordLimiter,
    refreshLimiter,
    paymentLimiter,
    orderLimiter,
    giftCardRedeemLimiter,
    chatSendLimiter,
    chatTypingLimiter,
    chatReportLimiter,
    chatUploadLimiter,
    chatAttachmentServeLimiter,
    chatLinkPreviewLimiter,
};
