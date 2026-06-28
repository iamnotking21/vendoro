# F8 — Redis Store Design (Rate Limiting + Auth Hardening)

Status: design only. No source changes here. Implementation routes through backend-engineer.
Author: caching-strategist
Date: 2026-06-27

## Scope and constraints (verified)

- Redis is OPTIONAL. `backend/realtime/bus.js` already establishes the house pattern: read `process.env.REDIS_URL`, `require('ioredis')` inside a try/catch, log once and fall back to an in-process path if the URL is unset or the driver/connection is unavailable. Errors are logged, never thrown — the app must boot and serve with no Redis.
- The app runs **single-instance** (Render/Vercel, no Redis) OR **multi-instance** (with Redis). Both must work, neither must error.
- `ioredis@5.11.1` is present. `express-rate-limit` and `rate-limit-redis` are NOT installed — F8 will add them (backend deps; recommend `express-rate-limit@^7` and `rate-limit-redis@^4`).
- Current auth (`backend/middlewares/auth.js`): JWT in an httpOnly cookie, payload is `{ id }` only (see `userModel.getJWTToken`). There is **no `jti`** and **no `tokenVersion`** today. Either revocation scheme requires a token-payload change owned by auth-engineer.

This is an auth/security store-design task, not a read-cost cache. The usual "justify the cache by measured read cost" rule does not apply — these stores exist for **correctness and security** (shared counters across instances, token revocation), not to make an expensive read cheap. The discipline that does carry over and dominates this doc: explicit invalidation/TTL, bounded memory, and a defined behavior when the backing store is down.

---

## 1. Shared Redis accessor module

### Recommendation: ONE logical Redis configuration, but a **dedicated command connection** separate from the bus pub/sub pair.

Reasoning:

- **ioredis connections in subscriber mode cannot run normal commands.** `bus.js` puts `redisSub` into subscribe mode; that client is unusable for `INCR`/`PEXPIRE`/`GET`/`SET`. `redisPub` *could* technically run commands, but reusing the realtime publisher for rate-limit counters couples two unrelated subsystems and muddies failure isolation (a flood of rate-limit traffic competing with realtime publishes on the same socket, shared error/backoff state).
- **rate-limit-redis needs a `sendCommand`-capable client** (it issues raw commands like `EVAL`, `PEXPIRE`, `SCRIPT`). That is a normal command connection, which `redisSub` is not and `redisPub` should not be borrowed for.
- A **single new shared command connection** (one socket) serves BOTH the rate-limit store and the token-revocation store. There is no reason to open a second command socket for those two — they are both plain key/value command traffic and benefit from connection reuse. So the final connection budget with Redis enabled is **3 sockets**: `redisPub` (realtime), `redisSub` (realtime, subscribe mode), and `redisStore` (new, shared by rate-limit + revocation).

So: do **not** merge into bus's clients; do **not** open one connection per feature. Add exactly one shared command client.

### Module shape: `backend/utils/redisClient.js`

Mirror `bus.js` conventions exactly (lazy require in try/catch, log-once on error, never throw, `null` when absent):

```js
// backend/utils/redisClient.js
let client = null;        // ioredis instance, or null when Redis is not configured/available
let ready = false;

function initRedis() {
    const url = process.env.REDIS_URL;
    if (!url) return; // single-instance: callers fall back to non-Redis paths

    let Redis;
    try { Redis = require('ioredis'); }
    catch (_) {
        console.log('[redis] REDIS_URL set but ioredis is not installed — Redis-backed stores disabled');
        return;
    }

    try {
        // maxRetriesPerRequest: null matches bus.js — never reject a command into the app on a blip.
        client = new Redis(url, { lazyConnect: false, maxRetriesPerRequest: null });
        client.on('ready', () => { ready = true;  console.log('[redis] command client connected'); });
        client.on('end',   () => { ready = false; });
        client.on('error', (err) => console.log(`[redis] command client error: ${err.message}`));
    } catch (err) {
        console.log(`[redis] init failed (${err.message}) — Redis-backed stores disabled`);
        client = null;
    }
}

initRedis();

// Truthy only when Redis is configured AND the socket is up. Callers branch on this.
function isReady() { return !!client && ready; }

// Expose the raw client for rate-limit-redis (it needs sendCommand) and for the
// revocation store. Returns null when Redis is absent so callers fall through.
function getClient() { return client; }

module.exports = { getClient, isReady };
```

Note on `maxRetriesPerRequest: null`: this matches `bus.js`, but it means a command can hang while ioredis reconnects rather than rejecting fast. For the **request-path** stores below (rate limit, revocation check) that is the wrong tradeoff — a hung Redis would stall user requests. Handle this at the call site with a short timeout / `isReady()` guard (see §5), not by changing the global option (which would change bus behavior too).

---

## 2. Rate-limit store

Use `express-rate-limit` as the limiter; swap its store based on Redis availability at startup.

### Wiring pattern (exact)

```js
// backend/middlewares/rateLimit.js  (design sketch — backend-engineer to implement)
const rateLimit = require('express-rate-limit');
const { getClient, isReady } = require('../utils/redisClient');

function buildStore() {
    if (!isReady()) return undefined; // undefined => express-rate-limit uses its default MemoryStore

    try {
        const { RedisStore } = require('rate-limit-redis');
        const client = getClient();
        return new RedisStore({
            // ioredis: route raw commands through .call(). This is the sendCommand contract
            // rate-limit-redis@v4 expects. Spread args straight into client.call.
            sendCommand: (...args) => client.call(...args),
            prefix: 'rl:',            // keyspace namespace (see §4)
        });
    } catch (_) {
        // rate-limit-redis not installed, or store construction failed -> degrade to memory.
        console.log('[ratelimit] rate-limit-redis unavailable — using in-memory store');
        return undefined;
    }
}

// One limiter factory; reuse with per-route windows/limits.
function makeLimiter({ windowMs, max, prefix }) {
    return rateLimit({
        windowMs,
        max,
        standardHeaders: true,      // RateLimit-* headers
        legacyHeaders: false,
        store: buildStore(),        // resolved once at module load
        // keyGenerator: default is req.ip — confirm trust proxy is set on Render/Vercel
        //               so the real client IP is used, not the proxy's.
    });
}

// Tighter limit for credential endpoints, looser for general API.
const authLimiter = makeLimiter({ windowMs: 15 * 60 * 1000, max: 10 });   // login/register/forgot-password
const apiLimiter  = makeLimiter({ windowMs: 60 * 1000,      max: 100 });  // general

module.exports = { authLimiter, apiLimiter };
```

Two important call-site notes:

- **`buildStore()` is evaluated once at startup.** If Redis connects later (after a transient failure at boot), the limiter stays on whatever store it resolved to. For F8 this is acceptable — store selection at boot is deterministic and simple. If hot-swap is ever wanted, that is a separate enhancement.
- **`trust proxy`** must be set on the Express app (`app.set('trust proxy', 1)`) behind Render/Vercel, otherwise `req.ip` is the proxy IP and every user shares one bucket. Flag to backend-engineer / api-architect — this is a correctness bug independent of Redis.

### Correctness tradeoff: in-memory store on multi-instance

The default `MemoryStore` counts **per process**. With N instances behind a load balancer, a client effectively gets up to `N × max` requests per window because each instance keeps its own counter, and counters reset on every deploy/restart.

- **Single-instance / dev (no Redis): acceptable.** One process, one counter — the limit is enforced exactly as configured. This is the documented expected mode for the no-Redis deployment.
- **Multi-instance: requires the Redis store** for a shared, correct counter. If someone runs multi-instance *without* `REDIS_URL`, rate limiting becomes best-effort and the limit is effectively multiplied by instance count. Document this loudly: **multi-instance ⇒ set `REDIS_URL`.**

---

## 3. Token revocation store

The auth-engineer is deciding between **tokenVersion-on-user (Mongo)** and **jti-denylist (Redis)**. Both are designed below. **Recommendation: tokenVersion-on-user.** It is the simplest correct option for this codebase, keeps revocation working with zero Redis dependency, and the current auth path already loads the user from Mongo on every request (`User.findById(decodedData.id)`), so the check is nearly free — no extra round trip.

### Option A (RECOMMENDED): tokenVersion-on-user (Mongo source of truth, Redis = optional cache)

- Add `tokenVersion: { type: Number, default: 0 }` to `userModel`.
- Embed it in the JWT: `jwt.sign({ id, tokenVersion }, ...)`.
- On each request, compare `decodedData.tokenVersion === req.user.tokenVersion`; mismatch ⇒ 401. "Log out everywhere" / forced revocation = `User.updateOne({ _id }, { $inc: { tokenVersion: 1 } })`.
- **No Redis required.** The auth middleware already fetches the user document, so adding one field comparison adds no read cost. Revocation is invalidation-by-write on a value already being read — there is nothing to expire and nothing to get stale.
- **Optional Redis cache** only if a future change removes the per-request `findById` (e.g. trust-the-JWT fast path). Then cache `uv:<userId> -> tokenVersion`, TTL ~300s, invalidate by `DEL` on `$inc`. Until that fast path exists, **do not add this cache** — it would be caching a value that is already read directly from Mongo, adding invalidation risk for zero gain.

This option makes Redis genuinely optional for auth, which fits the "Redis is optional" constraint best.

### Option B: jti-denylist (Redis primary, Mongo fallback)

Use when the design wants stateless revocation of individual tokens without bumping a per-user counter (e.g. revoke one device's token).

- JWT payload gains a `jti` (e.g. `uuid` — already a dependency) and the middleware reads `exp`.
- **Key scheme:** `revoked:jti:<jti>` → value `"1"` (or the revoke reason).
- **TTL = remaining token lifetime.** On revoke, set `PEXPIRE`/`SET ... PX (exp*1000 - Date.now())`. The key auto-expires exactly when the token would have expired anyway, so the denylist can never grow beyond the set of currently-valid revoked tokens. This is the whole point of jti-denylist over a full allowlist: bounded, self-cleaning memory.
- **Check on each request:** `EXISTS revoked:jti:<jti>` → present ⇒ 401.
- **Mongo fallback when Redis absent:** a small `RevokedToken` collection `{ jti, expiresAt }` with a TTL index on `expiresAt` (`expireAfterSeconds: 0`) so Mongo auto-purges expired entries the same way Redis would. The middleware checks Redis when `isReady()`, else queries the collection. Writes (revocations) go to whichever store is active; if running with Redis, optionally dual-write to Mongo so revocations survive a Redis flush — decide with auth-engineer based on how durable revocation must be.

Downside vs Option A: adds a store dependency to the auth hot path and an extra read (Redis `EXISTS` or a Mongo lookup) on every authenticated request. Only worth it if per-token (not per-user) revocation is a real requirement.

---

## 4. Key naming, TTLs, memory footprint

All F8 Redis keys live under clear prefixes, separate from bus's `flipkart:realtime` channel:

| Purpose | Key pattern | Value | TTL | Notes |
|---|---|---|---|---|
| Rate-limit counter | `rl:<keyGenerator>` (prefix `rl:`, suffix = IP by default) | counter + reset ts (managed by rate-limit-redis) | = `windowMs` (PEXPIRE set by the lib) | Self-expiring. Bounded by distinct client IPs per window. |
| Revocation (Option B) | `revoked:jti:<jti>` | `"1"` / reason | = remaining token lifetime | Self-expiring; never exceeds count of revoked-but-not-yet-expired tokens. |
| User tokenVersion cache (Option A, only if fast-path added) | `uv:<userId>` | integer | ~300s | Invalidate by `DEL` on `$inc`. Do not add until needed. |

**Memory footprint:**

- Rate-limit keys: roughly one small key per active client IP per window; for an ecommerce backend this is kilobytes to low megabytes, all auto-expiring at `windowMs`. Negligible and self-bounding.
- Revocation keys: bounded by the number of tokens revoked within their remaining lifetime — typically tiny (logouts, security events). TTL = remaining lifetime guarantees no unbounded growth.
- No unbounded or never-expiring keys are introduced. Every key has a TTL or is a `DEL`-on-write cache. This is the invalidation guarantee: there is no F8 key whose staleness window is open-ended.

Namespacing: `rl:`, `revoked:jti:`, `uv:` are distinct from `flipkart:realtime`, so F8 and the bus never collide in one Redis DB. If extra isolation is wanted, use a separate logical DB index in `REDIS_URL` for the stores — not required.

---

## 5. Failure modes: Redis down mid-request

The startup guards (`isReady()`) handle "Redis never came up." The harder case is Redis dropping **mid-request** after `isReady()` returned true. Per §1, the global `maxRetriesPerRequest: null` means a command can hang during reconnect, so each request-path caller must wrap the Redis call with a **short timeout** (e.g. `Promise.race` against ~150–250ms) and treat timeout/error as "store unavailable," then apply the per-case policy below.

### (a) Rate limiting — recommend **FAIL-OPEN**

If the rate-limit store errors or times out, **allow the request** (skip the limit), log it, and continue. Rationale: rate limiting is a protective throttle, not an authorization gate. Failing closed would convert a Redis hiccup into a full outage (every request 429/500) — a self-inflicted DoS far worse than briefly unthrottled traffic. `express-rate-limit` supports this via `skipFailedRequests`-style handling / a custom store that swallows errors; ensure the store wrapper resolves to "allow" on backend error rather than rejecting into the request.

Caveat: fail-open means during a Redis outage, brute-force/abuse protection is temporarily down. Mitigate by keeping a **conservative in-memory limiter as a second layer** on the most sensitive endpoints (login, forgot-password) so even with Redis down there is a per-instance ceiling. So: Redis store fail-open for the shared global limit, but credential endpoints retain a local backstop.

### (b) Revocation checks — recommend **FAIL-CLOSED for security-sensitive actions, with nuance**

This is the inverse of rate limiting: revocation is an authorization correctness gate. If you cannot confirm a token is *not* revoked, treating it as valid means honoring tokens you may have explicitly killed.

- **Option A (tokenVersion-on-user, recommended):** the check rides on the existing Mongo `findById`. If **Mongo** is down, auth already fails today (it can't load the user) — no new failure mode, effectively fail-closed, which is correct. Redis is not in this path. This is another reason to prefer Option A: no fail-open/closed dilemma is introduced for auth at all.
- **Option B (jti-denylist):** if the revocation store (Redis, and its Mongo fallback) is unreachable:
  - **Recommended default: fail-closed** for state-changing and privileged requests (orders, payments, admin, password/account changes) — reject with 401/503 rather than risk honoring a revoked token against money/inventory/admin state.
  - **Pragmatic exception: fail-open for read-only, low-risk GETs** is defensible to avoid a total outage, since the blast radius of honoring a revoked token on a pure read is small. Decide the exact split with auth-engineer.
  - Use the **Mongo fallback first** (§3 Option B) — Redis being down should fall through to the Mongo `RevokedToken` lookup, not straight to fail-closed. Only fail-closed when *both* stores are unreachable.

Summary of the asymmetry: **rate limiting fails open** (availability > throttle), **revocation fails closed** for sensitive paths (security > availability), and **Option A sidesteps the revocation failure question entirely** by riding the existing Mongo read.

---

## Handoff / synchronization points

- **auth-engineer:** pick Option A vs B. Strong recommendation: **A (tokenVersion-on-user)** — simplest, keeps Redis optional, near-zero added read cost. Requires adding `tokenVersion` to `userModel` and to the JWT payload (`getJWTToken`). If B, agree on jti source (`uuid`), durability (dual-write to Mongo?), and the read-vs-state-change fail-closed split.
- **backend-engineer (implementation, Part 2):** create `backend/utils/redisClient.js` (§1), `backend/middlewares/rateLimit.js` (§2), add `express-rate-limit` + `rate-limit-redis` deps, set `app.set('trust proxy', 1)`, mount limiters on credential + general routes, and wire the short-timeout wrapper for request-path Redis calls (§5).
- **realtime-engineer:** confirm the new command client coexists with `bus.js` (3 sockets total, shared Redis instance). No change to bus required; just be aware F8 adds a third connection and the `rl:`/`revoked:` keyspaces.
- **api-architect:** rate-limit response headers (`RateLimit-*`, `Retry-After` on 429) and `trust proxy` config; confirm CDN/proxy passes real client IP so `keyGenerator` is correct.
- **query-optimizer:** if Option B Mongo fallback is used, ensure the TTL index on `RevokedToken.expiresAt`; if Option A, ensure `tokenVersion` needs no new index (it's read via the existing `_id` lookup).
```
