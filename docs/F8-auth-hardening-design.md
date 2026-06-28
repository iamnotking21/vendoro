# F8 — Global Rate Limiting + Auth Hardening (Design)

Status: Design / Audit (Stage 2–3). Implementation is a separate task for the backend-engineer.
Owner: auth-engineer (LEAD, F8)
Stack: Express (CJS) + Mongoose + single JWT in httpOnly cookie. Deployed cross-site (frontend on Vercel, API on Render). Redis optional.

---

## 0. Threat model (what this feature defends)

- **Actor A — anonymous attacker on the internet.** Can hit any public route. Targets: credential stuffing / brute force on `/login`, account-enumeration and email-bombing via `/password/forgot`, reset-token brute force on `/password/reset/:token`, registration spam, and request floods (DoS / cost amplification on Cloudinary/SendGrid/Stripe). **Defense: rate limiting** (Section 1).
- **Actor B — holder of a stolen/leaked JWT** (XSS-exfiltrated copy, leaked log, shared device). Today the `token` JWT is valid for the full 7d with no server-side kill switch — logout, password change, and reset do **not** invalidate it. **Defense: server-side revocation via `tokenVersion` + short access-token lifetime + rotating refresh token with reuse detection** (Sections 2–3).
- **Actor C — privilege-escalation via stale role.** An admin demotes a user, but the user's already-issued JWT keeps `role: admin` semantics until the next DB lookup. (Mitigated already because `req.user.role` is re-read from DB each request — see audit — but the token should still be force-rotated on role change.) **Defense: `tokenVersion` bump on role change.**

Out of scope here: XSS itself (frontend concern), TLS termination, WAF. We assume cookies are the only token transport that matters; the JSON `token` field in responses is a pre-existing leak discussed in the audit.

Note on AuthN vs AuthZ: this doc adds **revocation** (an authentication-state concern) and **rate limiting** (an availability/abuse concern). Authorization (`authorizeRoles`) is unchanged except that role changes now force re-authentication.

---

## 1. Rate-limit policy

### 1.1 Library choice — `express-rate-limit` + `rate-limit-redis`

Recommended and justified:

- **`express-rate-limit`** is the de-facto standard for Express, actively maintained, tiny, and emits the IETF draft `RateLimit-*` headers natively (`standardHeaders: 'draft-7'`). It supports a custom `handler` so we can route 429s through the existing `ErrorHandler` → `error.js` pipeline instead of its built-in plaintext response.
- **`rate-limit-redis`** provides a shared counter store so limits hold **across multiple Render instances**. It accepts our existing `ioredis` client via a `sendCommand` shim.
- **Fallback:** when `REDIS_URL` is absent, `express-rate-limit` uses its built-in in-process `MemoryStore`, which is correct for single-instance. This mirrors the existing Redis-optional pattern in `realtime/bus.js`. No new hard dependency on Redis.

Rejected alternatives: `rate-limiter-flexible` (more powerful but heavier API surface than needed here); hand-rolled middleware (re-implements headers, reuse-tested store logic, and reset-time math — not worth it).

> Both packages must be added to `backend/package.json` (`express-rate-limit`, `rate-limit-redis`). They are **not** currently installed.

### 1.2 Policy table

All windows are fixed windows. "Key" is the rate-limit bucket key. `user` means `req.user.id` when authenticated, falling back to IP. IP must be derived correctly — see Section 5 (`trust proxy`).

| Route group | Routes | Limit / window | Key | Rationale |
|---|---|---|---|---|
| **Global default** | all `/api/v1/*` except SSE streams | **600 / 15 min** | IP | Coarse DoS / flood safety net. Generous so normal SPA browsing never trips it. |
| **Login** | `POST /login` | **10 / 15 min** | IP | Credential stuffing / brute force. Pair with the no-enumeration message (audit F-6). |
| **Register** | `POST /register` | **10 / 60 min** | IP | Spam-account + Cloudinary upload-cost abuse. |
| **Forgot password** | `POST /password/forgot` | **5 / 60 min** | IP | Account enumeration + SendGrid email-bomb. |
| **Reset password** | `PUT /password/reset/:token` | **10 / 60 min** | IP | Reset-token brute force (20-byte token, so this is defense-in-depth). |
| **Refresh** | `POST /refresh` (new) | **60 / 15 min** | IP | Caps refresh abuse / rotation thrash; well above a legit 15-min-access cadence. |
| **Payment** | `POST /payment/process`, `POST /callback` | **15 / 15 min** | user (IP fallback) | Payment-fraud probing and gateway-cost abuse. `/callback` is gateway-driven — see note. |
| **Order create** | `POST /order/new` | **30 / 15 min** | user | Order-spam abuse; comfortably above real checkout behavior. |

Notes:
- **SSE streams** (`/order/:id/stream`, `/admin/orders/stream`) are long-lived single connections and must be **excluded** from the global limiter via `skip`. They already have their own connection caps.
- **`/callback`** is hit by the Paytm gateway, not the user — its source IP is the gateway. A per-IP limit there can throttle legitimate callbacks; set it generously (15/15min) or key it differently. Flagged as a tuning risk (Section 5).
- Numbers are starting points; expose them as env overrides (Section 4) so they can be tuned without a redeploy of logic.

### 1.3 429 response shape (flows through existing error middleware)

Do **not** use `express-rate-limit`'s default response. Configure each limiter with a custom `handler` that:

1. Sets `Retry-After` (seconds) from `req.rateLimit.resetTime`.
2. Forwards to the app error pipeline: `next(new ErrorHandler("Too many requests, please try again later.", 429))`.

`standardHeaders: 'draft-7'` makes the library emit `RateLimit-Limit`, `RateLimit-Remaining`, and `RateLimit-Reset` automatically before the handler runs; `legacyHeaders: false` suppresses the deprecated `X-RateLimit-*`. The resulting body is the project's standard shape (no change needed in `error.js`, which already passes `statusCode`/`message` through):

```
HTTP/1.1 429 Too Many Requests
RateLimit-Limit: 10
RateLimit-Remaining: 0
RateLimit-Reset: 612
Retry-After: 612
Content-Type: application/json

{ "success": false, "message": "Too many requests, please try again later." }
```

---

## 2. Refresh-token model

### 2.1 Decision

**Recommended: access + refresh split, with a `tokenVersion` backstop on the user document.** This is the only option that satisfies **all four** acceptance criteria — rotation on use, old token revoked, logout revokes server-side, password-change revokes server-side. The simpler "`tokenVersion` increment only" approach (Option B below) cannot deliver **rotation on use** because a single long-lived cookie is never rotated, so it is rejected as the primary model — but its `tokenVersion` mechanism is folded in as the cheap global kill-switch.

Refresh-token persistence uses **MongoDB**, not Redis. Mongo is always present (it is the app DB), is shared across all instances, and supports a TTL index for auto-expiry. This keeps reuse-detection correct on single-instance **and** multi-instance with **no Redis dependency**. (Redis stays scoped to rate limiting + the existing SSE bus.)

#### Option A (RECOMMENDED) — short-lived access token + rotating refresh token + `tokenVersion`
- Access token: short-lived (15m) JWT in cookie `token` (kept name → backward compatible). Carries `tv` claim.
- Refresh token: long-lived (7d) JWT in a new httpOnly cookie `refreshToken`, scoped by `path=/api/v1/refresh` so it is only ever sent to the refresh endpoint. Carries `jti` + `tv`.
- Each refresh **rotates**: old `jti` is deleted, a new pair is issued. Presenting an already-rotated `jti` ⇒ **reuse detected** ⇒ revoke the whole user (bump `tokenVersion`, purge their refresh records), clear cookies.
- `tokenVersion` mismatch in `auth.js` instantly invalidates **all** outstanding access tokens (logout-all / password change / reset / role change).

Pros: meets every criterion; short access window bounds stolen-access-token value to ≤15m; reuse detection catches refresh-token theft. Cons: requires the frontend to call `POST /api/v1/refresh` on a 401 and retry (one small change), and `sendToken` becomes async.

#### Option B (rejected as primary) — `tokenVersion` increment only, keep single 7d cookie
- Add `tokenVersion` to the user doc + `tv` claim; `auth.js` rejects on mismatch. Logout/password/reset/role-change bump `tv`.
- Pros: minimal, zero frontend change, satisfies logout/password/reset/role revocation. Cons: **no rotation, no reuse detection**, and access tokens still live 7d so a stolen token is usable until an explicit revocation event. Fails "rotation on use."

> If the team wants a phased rollout, ship Option B first (it is a strict subset of A and unblocks the revocation acceptance items), then layer the refresh split. The schema and `auth.js` change for B are forward-compatible with A.

### 2.2 Schema fields

`userModel` — add:
```
tokenVersion: { type: Number, default: 0, select: false }
```
`select: false` keeps it out of normal responses; it must be explicitly selected where compared/incremented (`auth.js` selects it; revocation handlers `$inc` it directly).

New model `refreshTokenModel` (one document per live refresh token):
```
user:      { type: ObjectId, ref: 'User', required: true, index: true }
jti:       { type: String, required: true, unique: true }   // crypto.randomUUID()
expiresAt: { type: Date, required: true }                   // TTL index: expireAfterSeconds: 0
createdAt: { type: Date, default: Date.now }
```
TTL index on `expiresAt` auto-purges expired records. Presence of a `jti` = that refresh token is live; absence after verify = rotated/revoked ⇒ reuse.

### 2.3 Cookies, secrets, expiries

| Token | Cookie name | Path | Lifetime | Flags |
|---|---|---|---|---|
| Access | `token` (unchanged) | `/` | `ACCESS_TOKEN_EXPIRE` = **15m** | `httpOnly; Secure; SameSite=None` |
| Refresh | `refreshToken` (new) | `/api/v1/refresh` | `REFRESH_TOKEN_EXPIRE` = **7d** | `httpOnly; Secure; SameSite=None` |

- **`SameSite=None; Secure` is required** because the deployment is cross-site (Vercel ↔ Render); a `Lax`/unset cookie would not be sent on the SPA's cross-origin XHR. The current code sets neither `Secure` nor `SameSite` (audit F-2). For local dev (same-site `localhost`) fall back to `SameSite=Lax` and `Secure=false` driven by `NODE_ENV`.
- Because `SameSite=None` means cookies ride cross-site requests, **CSRF defense is mandatory** — see Section 2.4.
- Claims: access = `{ id, tv }`; refresh = `{ id, jti, tv }`.
- Secrets: `ACCESS_TOKEN_SECRET` (defaults to existing `JWT_SECRET` for backward compat) and a **separate** `REFRESH_TOKEN_SECRET`. Separate secrets mean a leaked access secret cannot mint refresh tokens.

### 2.4 CSRF defense (required because of `SameSite=None`)

Minimal, recommended: **Origin/Referer allowlist check** on all state-changing requests (`POST/PUT/DELETE`). Reject when `Origin` is present and not in the allowlist (the known frontend origin(s)). This is cheap, stateless, and effective against form-based CSRF. Combine with a strict CORS config (`credentials: true` + explicit `origin` allowlist — do **not** reflect arbitrary origins).

Stronger alternative (note, not required for v1): **double-submit CSRF token** — issue a non-httpOnly `csrfToken` cookie, require it echoed in an `X-CSRF-Token` header, compare. Use this if the Origin check proves brittle behind proxies that strip `Origin`.

### 2.5 `auth.js` verification change

`isAuthenticatedUser` becomes:
1. Read `token` cookie → 401 if absent (unchanged).
2. `jwt.verify(token, ACCESS_TOKEN_SECRET)` → `{ id, tv }`. (Existing `error.js` already maps `TokenExpiredError`/`JsonWebTokenError` to 401.)
3. `req.user = await User.findById(decodedData.id).select('+tokenVersion')` → 401 if not found (unchanged shape).
4. **New:** if `decodedData.tv !== req.user.tokenVersion` → `next(new ErrorHandler("Session expired. Please Login again", 401))`.

This single comparison is what enforces every revocation event. Cost is zero extra I/O — the function already does a `findById` per request.

---

## 3. Revocation rules

`tokenVersion` is the global kill-switch; the `refreshToken` collection is the per-session kill-switch. Enforcement point for `tv` is the `auth.js` check above (every protected request). Enforcement point for refresh `jti` is the refresh endpoint.

| Event | Action | Effect |
|---|---|---|
| **Logout** (`GET /logout`) | Delete the presented refresh `jti` record; clear both cookies. Do **not** bump `tv`. | This device's session dies (cannot refresh); access token expires within ≤15m. Other devices unaffected. |
| **Logout-all** (optional, future) | `$inc tokenVersion`; delete all refresh records for the user; clear cookies. | Every device invalidated immediately. |
| **Password update** (`updatePassword`) | `$inc tokenVersion`; delete **all** refresh records for the user; then issue a fresh pair for the current device. | All old access tokens rejected instantly; all old refresh tokens dead; current session stays logged in. |
| **Password reset** (`resetPassword`) | Same as password update. | Critical: a reset implies possible compromise → kill everything, re-issue for the resetting device. |
| **Admin role change** (`updateUserRole`) | `$inc tokenVersion` on the **target** user; delete that user's refresh records. | Forces the affected user to re-authenticate; eliminates stale-role tokens (Actor C). |
| **Refresh reuse detected** | `$inc tokenVersion`; delete all refresh records for the user; clear cookies; 401. | Theft response — an old (already-rotated) refresh token was replayed, so assume compromise. |
| **Refresh token expiry** | TTL index removes the record automatically. | Self-cleaning. |

Residual-risk note for plain logout: the access token is not in a per-jti denylist, so a copy held by an attacker remains valid for up to the 15m access window after logout. Accepted tradeoff (avoids a per-request denylist lookup). Teams needing instant logout should use the logout-all variant (bump `tv`).

---

## 4. Contract for the implementer (backend-engineer)

Keep changes minimal and backward compatible. Frontend continues to call `GET /api/v1/logout` and send the `token` cookie; the only new frontend behavior needed is calling `POST /api/v1/refresh` on a 401 then retrying.

### 4.1 Files to CREATE

**`backend/middlewares/rateLimit.js`**
```
// internal
function createStore()                      // returns rate-limit-redis store if REDIS_URL + ioredis available, else undefined (-> MemoryStore)
function makeLimiter({ windowMs, max, keyGenerator })  // builds a configured express-rate-limit instance:
                                            //   standardHeaders: 'draft-7', legacyHeaders: false,
                                            //   store: createStore(),
                                            //   handler: (req,res,next) => { res.setHeader('Retry-After', ...); next(new ErrorHandler('Too many requests, please try again later.', 429)); }
// exported limiters
module.exports = {
  globalLimiter,        // 600 / 15m, key=IP, skip SSE stream routes
  loginLimiter,         // 10  / 15m, key=IP
  registerLimiter,      // 10  / 60m, key=IP
  forgotPasswordLimiter,// 5   / 60m, key=IP
  resetPasswordLimiter, // 10  / 60m, key=IP
  refreshLimiter,       // 60  / 15m, key=IP
  paymentLimiter,       // 15  / 15m, key=user||IP
  orderLimiter,         // 30  / 15m, key=user||IP
}
```
All numeric limits read from env with the table values as defaults.

**`backend/models/refreshTokenModel.js`**
```
const RefreshToken = mongoose.model('RefreshToken', schema)  // fields per Section 2.2; TTL index on expiresAt
module.exports = RefreshToken
```

**`backend/utils/tokens.js`** (extracted token helpers, keeps controllers thin)
```
function signAccessToken(user)               // jwt.sign({ id, tv: user.tokenVersion }, ACCESS_TOKEN_SECRET, { expiresIn: ACCESS_TOKEN_EXPIRE }) -> string
function signRefreshToken(user, jti)         // jwt.sign({ id, jti, tv }, REFRESH_TOKEN_SECRET, { expiresIn: REFRESH_TOKEN_EXPIRE }) -> string
function cookieOptions(maxAgeMs, path)       // { httpOnly:true, secure: prod, sameSite: prod?'none':'lax', path, maxAge }
function setAuthCookies(res, accessToken, refreshToken)
function clearAuthCookies(res)               // clears 'token' (path '/') and 'refreshToken' (path '/api/v1/refresh')
async function issueSession(user, res)       // create jti -> persist RefreshToken -> sign both -> setAuthCookies; returns { accessToken, refreshToken }
async function revokeAllSessions(user)       // $inc tokenVersion + delete all RefreshToken for user
module.exports = { ... }
```

### 4.2 Files to MODIFY

**`backend/models/userModel.js`**
- Add `tokenVersion` field (Section 2.2).
- `getJWTToken()` → keep name, sign with `ACCESS_TOKEN_SECRET` (default `JWT_SECRET`), `expiresIn: ACCESS_TOKEN_EXPIRE`, include `tv: this.tokenVersion`. (Or delegate to `utils/tokens.signAccessToken`.)

**`backend/utils/sendToken.js`**
- Signature: `const sendToken = async (user, statusCode, res) => { ... }` (now async).
- Replace single-cookie logic with `await issueSession(user, res)` then respond. **Remove `token` from the JSON body** (audit F-1) — the cookie is the transport; returning the raw token in the body invites localStorage storage on the client. Keep `{ success, user }`.
- Note: all callers (`registerUser`, `loginUser`, `resetPassword`, `updatePassword`) must `await sendToken(...)`. They are already `async`.

**`backend/middlewares/auth.js`**
- `isAuthenticatedUser`: verify with `ACCESS_TOKEN_SECRET`, `.select('+tokenVersion')`, add `tv` mismatch → 401 (Section 2.5).

**`backend/controllers/userController.js`**
- `logoutUser`: read refresh cookie, decode `jti`, `RefreshToken.deleteOne({ jti })`, `clearAuthCookies(res)`, 200 (signature/route unchanged — still `GET /logout`).
- `updatePassword`: after password save → `await revokeAllSessions(user)` then `await sendToken(user, 201, res)` (re-issues for current device with the new `tv`).
- `resetPassword`: same as `updatePassword` after reset.
- `updateUserRole`: after update, `await revokeAllSessions(targetUser)` for `req.params.id` (i.e. `User.updateOne({_id}, { $inc:{tokenVersion:1}, ...role })` + delete that user's refresh records). Keep response shape.
- **Add** `exports.refreshToken = asyncErrorHandler(async (req, res, next) => { ... })`:
  1. read `refreshToken` cookie → 401 if absent.
  2. `jwt.verify(refreshToken, REFRESH_TOKEN_SECRET)` → `{ id, jti, tv }`.
  3. `User.findById(id).select('+tokenVersion')` → 401 if absent.
  4. `RefreshToken.findOne({ jti })` — if **absent** → reuse: `await revokeAllSessions(user)`, `clearAuthCookies`, 401.
  5. if `tv !== user.tokenVersion` → 401.
  6. rotate: `RefreshToken.deleteOne({ jti })`, `await issueSession(user, res)`, respond `{ success: true }`.

**`backend/routes/userRoute.js`**
```
router.route('/register').post(registerLimiter, registerUser);
router.route('/login').post(loginLimiter, loginUser);
router.route('/password/forgot').post(forgotPasswordLimiter, forgotPassword);
router.route('/password/reset/:token').put(resetPasswordLimiter, resetPassword);
router.route('/refresh').post(refreshLimiter, refreshToken);   // NEW
```

**`backend/routes/paymentRoute.js`**
```
router.route('/payment/process').post(paymentLimiter, isAuthenticatedUser, processPayment);
router.route('/callback').post(paymentLimiter, paytmResponse);   // see /callback tuning note
```

**`backend/routes/orderRoute.js`**
```
router.route('/order/new').post(orderLimiter, isAuthenticatedUser, newOrder);
```

**`backend/app.js`**
- `app.set('trust proxy', 1);` **before** routes (one proxy hop on Render/Vercel) so `express-rate-limit` keys real client IPs, not the proxy IP. Use the numeric `1`, not `true` (avoids the library's permissive-trust-proxy validation warning and IP-spoofed bucket sharing).
- Mount `app.use('/api/v1', globalLimiter)` before the route mounts (with SSE-stream `skip`).
- (Recommended) tighten CORS to a credentialed allowlist for the CSRF posture in 2.4. If CORS lives in `server.js`, adjust there.

**`backend/package.json`** — add deps `express-rate-limit`, `rate-limit-redis`.

### 4.3 Env vars to add to `config.env.example`
```
# Access / refresh token split (F8)
ACCESS_TOKEN_SECRET=          # defaults to JWT_SECRET if unset
ACCESS_TOKEN_EXPIRE=15m
REFRESH_TOKEN_SECRET=         # MUST differ from ACCESS_TOKEN_SECRET
REFRESH_TOKEN_EXPIRE=7d

# Cookie security (F8) — cross-site deploy needs SameSite=None;Secure in prod
# (derived from NODE_ENV; no flag needed, documented here for clarity)

# Rate limiting (F8) — optional overrides; sensible defaults baked in
RATE_LIMIT_GLOBAL_MAX=600
RATE_LIMIT_GLOBAL_WINDOW_MS=900000
RATE_LIMIT_LOGIN_MAX=10
RATE_LIMIT_REGISTER_MAX=10
RATE_LIMIT_FORGOT_MAX=5
RATE_LIMIT_RESET_MAX=10
RATE_LIMIT_REFRESH_MAX=60
RATE_LIMIT_PAYMENT_MAX=15
RATE_LIMIT_ORDER_MAX=30
# REDIS_URL already exists — reused for the shared rate-limit store when present
```
`JWT_EXPIRE`/`COOKIE_EXPIRE` remain for backward compatibility but are superseded by `ACCESS_TOKEN_EXPIRE`/`REFRESH_TOKEN_EXPIRE`; leave them documented to avoid breaking existing `.env` files.

---

## 5. Risks & tuning notes

- **`trust proxy` is load-bearing.** Without `app.set('trust proxy', 1)`, every request behind Render/Vercel shares one proxy IP → the global limiter throttles all users together and per-IP auth limits become useless. With `trust proxy: true` (permissive) a client can spoof `X-Forwarded-For` to dodge limits and `express-rate-limit` warns. Use the exact hop count (`1`). Verify the real IP in staging before trusting the numbers.
- **Multi-instance store correctness.** On Render with >1 instance, in-memory rate-limit counters are per-process, so effective limits multiply by instance count. Set `REDIS_URL` in any multi-instance deploy so `rate-limit-redis` shares counters. Single-instance is fine with MemoryStore. The refresh-token store is in Mongo and is always shared, so reuse detection is correct regardless of instance count.
- **Fallback when Redis absent.** Mirror `bus.js`: if `REDIS_URL` is unset (or `ioredis` cannot load), `createStore()` returns `undefined` and the limiter silently uses MemoryStore. Never crash on missing Redis. Log once, like the bus does.
- **Over-throttling / false positives.** (a) Corporate/CGNAT networks share one public IP — IP-keyed login limits can lock out many real users; 10/15min is conservative but monitor. (b) `/callback` is gateway-sourced — a per-IP limit can throttle legitimate payment callbacks; keep it generous or key it off a gateway signature instead of IP, and alert rather than hard-block. (c) Mobile users roam IPs, which is benign for limits but means a stolen access token can move networks — that is what the 15m lifetime + reuse detection cover.
- **Refresh thundering herd.** When access tokens expire, many tabs may hit `/refresh` simultaneously and race on rotation (one wins, others present a now-deleted `jti` → false "reuse" → full revocation). Mitigations: frontend should single-flight refresh (one in-flight refresh shared across tabs), and/or implement a short rotation grace window (accept the immediately-previous `jti` for a few seconds). Call this out to the frontend owner; the backend default is strict reuse detection.
- **Clock/expiry coupling.** `ACCESS_TOKEN_EXPIRE` sets the maximum stale-logout window (Section 3 residual risk). Shorter = safer but more `/refresh` traffic. 15m is the recommended balance; do not raise above ~1h without revisiting the logout threat.
- **Secret separation.** If `ACCESS_TOKEN_SECRET` falls back to `JWT_SECRET`, ensure `REFRESH_TOKEN_SECRET` is still set and distinct. Identical secrets would let an access token be replayed as a refresh token.
- **Body-token removal is a behavior change.** Dropping `token` from the JSON response (audit F-1) is correct but verify no frontend code reads `data.token` and stuffs it into localStorage; if it does, that code must be removed (it would otherwise re-introduce the very leak we are closing).

---

## Appendix — Stage 3 audit findings (ranked)

| # | Severity | Finding | File | Fix |
|---|---|---|---|---|
| F-1 | High | JWT returned in JSON response body (`token` field), inviting client-side/localStorage storage — defeats httpOnly. | `backend/utils/sendToken.js:14` | Remove `token` from body; cookie-only transport. |
| F-2 | High | Auth cookie sets neither `Secure` nor `SameSite`. Cross-site deploy → cookie may not send and/or rides insecure transport; no CSRF stance. | `backend/utils/sendToken.js:4-9`, `controllers/userController.js:67-70` | `httpOnly; Secure; SameSite=None` in prod (Lax/dev fallback) + CSRF defense. |
| F-3 | High | No server-side revocation: logout/password-change/reset leave old 7d JWT valid (Actor B). | `auth.js`, `userController.js` logout/update/reset | `tokenVersion` + short access token + refresh rotation (Sections 2–3). |
| F-4 | High | No rate limiting on any HTTP route; brute-force / enumeration / cost-amplification open. | all routes | Section 1 limiters. |
| F-5 | Medium | Refresh-token reuse cannot be detected (no refresh token at all today). | n/a | Rotating refresh + Mongo `jti` store (Section 2). |
| F-6 | Medium | `forgotPassword` returns "User Not Found" (404) → account enumeration. | `userController.js:94-96` | Return generic success regardless of whether the email exists. |
| F-7 | Low | Role change does not force re-auth; relies on per-request DB read for current role. | `userController.js:237-255` | Bump `tokenVersion` on role change (Section 3). |
| F-8 | Low | 7d access lifetime with no rotation maximizes stolen-token value window. | `userModel.js:62-66` | 15m access + refresh (Section 2.3). |

> AuthZ note (not a finding): `authorizeRoles` correctly runs server-side after `isAuthenticatedUser` on every admin route, and `req.user.role` is re-read from the DB each request, so demotion takes effect on the next request even before F-7 — F-7 only closes the in-flight-token gap.
