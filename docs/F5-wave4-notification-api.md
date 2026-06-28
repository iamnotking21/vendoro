# F5 — Wave 4 — Notification API Contract

Status: Design only (contracts + audit). No handler/business-logic code in this doc.
Author role: API Architect.
Companion specs: database-architect owns the `Notification` model + `user.notificationPreferences`; realtime-engineer owns the SSE push plumbing. This doc owns the HTTP/SSE **contract** the client codes against and that those two specs must satisfy.

---

## 0. Conventions this API inherits (verified against the codebase)

These are not invented here — they are the existing house style, confirmed in the files cited. The Notification API conforms to all of them.

| Concern | Existing convention | Source of truth |
|---|---|---|
| Mount point | All routers `app.use('/api/v1', router)` | `backend/app.js:40-49` |
| Success envelope | `{ success: true, ...payload }` (flat, resource-named keys, no `data` wrapper) | `addressController.js`, `orderController.js` |
| Error envelope | `{ success: false, message }` with HTTP status from `ErrorHandler(message, statusCode)` | `backend/middlewares/error.js:31-34` |
| Auth | `isAuthenticatedUser` cookie middleware sets `req.user` (full Mongoose doc) | `backend/middlewares/auth.js:6-30` |
| Ownership | Key off `req.user._id` server-side; foreign resource returns **404, never 403** (existence not leaked) | `streamController.js:70-72`, `orderController.js:168-170` |
| Public shape | Serialize to `id`, never expose `_id` / `__v` / raw doc | `addressController.js:7-17` |
| Pagination | **Page-based** skip/limit (`?page`, server-controlled page size); response carries a total count alongside the array. App is NOT cursor-based. | `productController.js:8-34`, `utils/searchFeatures.js:39-46` |
| Invalid ObjectId | Mongoose `CastError` is globally rewritten to **400** `"Resource Not Found. Invalid: _id"` | `error.js:8-11` |
| SSE | `text/event-stream`, per-user stream cap (5), 25s heartbeat, cookie auth via `EventSource`, snapshot-on-connect, client treats REST as source of truth | `streamController.js:8-119` |

> Pagination note: `getAllProducts` reads `Number(req.query.page) || 1` and uses a server-fixed `resultPerPage` (12); `?limit` is stripped from the filter but not honored as an override. The Notification list below **follows the same page-based model** and additionally honors `?limit` with a hard server cap, because the task requires `?limit`. This is a superset of, and consistent with, the product convention — not a new paradigm.

---

## 1. Resource representation (public shape)

One canonical notification shape, returned everywhere a notification appears. Mirrors the `serialize()` pattern in `addressController.js` — map `_id` → `id`, drop `__v`, never return the raw Mongo doc.

```jsonc
// Notification (public)
{
  "id":        "665f...e21",      // _id mapped to id
  "type":      "ORDER_SHIPPED",   // enum string (model-owned; see database-architect)
  "title":     "Your order shipped",
  "message":   "Order #665f… is on the way.",
  "link":      "/orders/665f…",   // nullable; client-side route or absolute path
  "read":      false,
  "readAt":    null,              // ISO-8601 string when read===true, else null
  "createdAt": "2026-06-28T10:12:03.114Z"
}
```

`meta` (model field) is intentionally **omitted** from the default list/detail shape — it is internal payload for rendering/debugging. If a future card needs it, add it as an additive, optional field (non-breaking). Document it before exposing it.

Recommended serializer (contract, not an instruction to implement now):

```js
const serialize = (n) => ({
  id: n._id,
  type: n.type,
  title: n.title,
  message: n.message,
  link: n.link ?? null,
  read: n.read,
  readAt: n.readAt ?? null,
  createdAt: n.createdAt,
});
```

---

## 2. Ownership rule (applies to EVERY endpoint below)

- Identity comes from `req.user._id` (the cookie-authenticated user). **Never** trust a user id from the body, query, or path.
- Per-notification access uses an **ownership-scoped query**, not fetch-then-compare:

  ```js
  const n = await Notification.findOne({ _id: req.params.id, user: req.user._id });
  if (!n) return next(new ErrorHandler("Notification not found", 404));
  ```

  A notification that exists but belongs to another user yields `null` → **404** (same outcome as a non-existent id). This matches the order rule (`streamController.js:70-72`) and avoids leaking existence with a 403.
- An invalid (non-ObjectId) `:id` is caught upstream by the global `CastError` handler → **400** `"Resource Not Found. Invalid: _id"`. This is existing app behavior; the client must treat 400-on-bad-id and 404-on-missing/foreign as distinct.
- Preferences endpoints (#6) read/write **only** the embedded `user.notificationPreferences` of `req.user._id`; they must never touch any other user field (no name/email/password/role/tokenVersion writes).

---

## 3. Endpoint contracts

All routes are under `/api/v1` and behind `isAuthenticatedUser`. Auth failure → **401** `{ success:false, message:"Please Login to Access" }` (from the middleware). Rate limiting: the global `/api/v1` limiter already applies (`app.js:27`); no per-route limiter specified.

### 3.1 `GET /api/v1/notifications` — list mine (paginated, newest-first)

- **Auth:** required (owner-scoped).
- **Query params:**
  - `page` — integer ≥ 1, default `1`. Parsed `Number(req.query.page) || 1` (app convention).
  - `limit` — integer page size, default `20`, **hard cap `50`**. Values above the cap are clamped (not rejected) to keep the badge/list cheap.
  - `unread` — `true` filters to unread only (`read:false`). Any other value (absent/`false`) returns all. Filtering changes the `count`/pagination of the returned page but NOT `unreadCount` (which is always the user's global unread total).
- **Sort:** `createdAt: -1` (newest first), served by the model's `{ user:1, createdAt:-1 }` index (database-architect to provide).
- **Success 200:**

```jsonc
{
  "success": true,
  "count": 20,          // notifications.length on THIS page (task-specified)
  "unreadCount": 7,     // caller's GLOBAL unread total, independent of ?unread / page
  "page": 1,            // additive pagination meta (echoes effective values)
  "limit": 20,
  "totalCount": 134,    // total matching the active filter (all, or unread-only)
  "notifications": [ /* Notification[] per §1 */ ]
}
```

- **Status codes:** `200` ok · `401` unauthenticated · `400` malformed query (only if validation added; default behavior clamps instead).
- **Notes:** `count` is the task-mandated field (this page's length). `totalCount` + `page` + `limit` are additive and mirror the `productsCount`/`resultPerPage` idea from `productController.js`. They are non-breaking extras the client may ignore.

### 3.2 `GET /api/v1/notifications/unread-count` — cheap badge poll

- **Auth:** required (owner-scoped).
- **Purpose:** fallback badge source when SSE is not connected (mobile background, proxy dropped the stream). Backed by a `countDocuments({ user, read:false })` — index-only, no document hydration.
- **Success 200:**

```jsonc
{ "success": true, "unreadCount": 7 }
```

- **Status codes:** `200` · `401`.

### 3.3 `PATCH /api/v1/notifications/:id/read` — mark one read

- **Method:** `PATCH` (partial state transition of a single resource). `PUT` is acceptable but `PATCH` better conveys "flip one field." Pick **PATCH** and enforce it.
- **Auth:** required, **owner-only** (ownership-scoped query per §2 → foreign id is **404**).
- **Request body:** none required. (Body, if any, is ignored — the action is implied by the route.)
- **Idempotent:** marking an already-read notification returns `200` with the same shape (no 409). `readAt` is set once, on the first transition.
- **Success 200:**

```jsonc
{
  "success": true,
  "notification": { /* updated Notification per §1, read:true, readAt set */ },
  "unreadCount": 6          // recomputed global unread, so the badge updates in one round trip
}
```

- **Status codes:** `200` ok · `400` invalid id (CastError) · `401` · `404` missing/foreign.
- **Rationale:** returning **both** the updated resource and the fresh `unreadCount` lets the client update the row and the badge without a second request — consistent with how `addressController` returns the mutated item plus the full collection.

### 3.4 `PUT /api/v1/notifications/read-all` — mark all my unread as read

- **Method:** `PUT` (declarative: "my unread set is now empty"). Bulk, idempotent.
- **Auth:** required (owner-scoped; affects only `{ user: req.user._id, read:false }`).
- **Request body:** none.
- **Success 200:**

```jsonc
{ "success": true, "unreadCount": 0, "modifiedCount": 7 }
```

- **Status codes:** `200` · `401`.
- **Notes:** `unreadCount:0` is the task-mandated invariant. `modifiedCount` (how many rows flipped) is an additive, optional extra for client toasts/analytics. Implemented as one `updateMany(..., { read:true, readAt:now })` — no per-doc loop. Calling it with zero unread still returns `200 { unreadCount:0, modifiedCount:0 }` (idempotent, not 404/409).

### 3.5 `DELETE /api/v1/notifications/:id` — delete one (optional)

- **Auth:** required, **owner-only** (ownership-scoped → foreign id **404**).
- **Request body:** none.
- **Success 200** (chosen over 204 for house consistency — every existing mutation in this app returns a `{ success:true, ... }` JSON body, including `deleteAddress`/`deleteOrder`; a bare 204 would be the only no-body response in the codebase):

```jsonc
{ "success": true, "unreadCount": 6 }   // recomputed in case a deleted notification was unread
```

- **Status codes:** `200` · `400` invalid id · `401` · `404` missing/foreign.
- **Versioning note:** if a future maintainer prefers REST-pure `204 No Content`, that is a **breaking** change for any client reading the body — bump or coordinate. Default stays `200 + body` to match the app.

### 3.6 Preferences — `GET` / `PUT /api/v1/notifications/preferences`

Reads/updates the embedded `user.notificationPreferences` boolean map (owned by database-architect). Partial update; validate shape; **never** touch other user fields (§2).

**Assumed preference shape** (the contract the client codes to; database-architect to confirm exact keys):

```jsonc
{
  "orderUpdates":   true,   // shipment/delivery/return status notifications
  "promotions":     true,   // marketing / coupon notifications
  "priceDrops":     true,   // wishlist price-drop alerts
  "email":          true,   // mirror notifications to email
  "push":           false   // web push (future channel)
}
```

#### `GET /api/v1/notifications/preferences`

- **Auth:** required (returns `req.user`'s own prefs only).
- **Success 200:**

```jsonc
{ "success": true, "preferences": { "orderUpdates":true, "promotions":true, "priceDrops":true, "email":true, "push":false } }
```

- **Status codes:** `200` · `401`.
- **Defaults:** if a user predates the field, the server returns the model defaults (all-true except `push`) rather than `null`, so the client always renders a complete toggle set.

#### `PUT /api/v1/notifications/preferences`

- **Auth:** required.
- **Semantics:** **partial** update (merge). Only keys present in the body are changed; omitted keys are untouched. This is the safe choice for forward-compatible toggle UIs.
- **Validation:**
  - Body must be a JSON object.
  - Every provided key must be a **known** preference key (unknown keys → **400** `"Unknown preference: <key>"`; do NOT silently persist arbitrary keys into the user doc).
  - Every provided value must be a strict boolean (`true`/`false`); non-boolean → **400** `"Preference <key> must be a boolean"`.
  - Empty body `{}` → **400** `"No preferences provided"` (nothing to update).
- **Request body example:**

```jsonc
{ "promotions": false, "push": true }   // flips only these two
```

- **Success 200** (echo the full, merged set so the client re-renders authoritatively):

```jsonc
{ "success": true, "preferences": { "orderUpdates":true, "promotions":false, "priceDrops":true, "email":true, "push":true } }
```

- **Status codes:** `200` ok · `400` validation (unknown key / non-boolean / empty) · `401`.
- **Implementation guardrail (contract):** update via a targeted, field-scoped write — e.g. build a `$set` of `notificationPreferences.<key>` paths for validated keys only — so the operation provably cannot mutate any sibling user field. Returns the merged subdocument, nothing else from the user.

### 3.7 `GET /api/v1/notifications/stream` — SSE live push

Mirrors `streamOrderStatus` (`streamController.js:61-95`) **exactly** in transport: same `openStream()` helper (headers, per-user cap of 5, 25s heartbeat), same cookie auth via `EventSource` (the httpOnly `token` cookie is sent same-origin; no extra token plumbing), same `req.on('close')` teardown + unsubscribe. realtime-engineer implements the push; this section fixes the **wire contract** the client binds to.

- **Auth:** required (`isAuthenticatedUser`). The stream is **self-scoped**: it subscribes to the caller's own user channel only (e.g. `notif:<req.user._id>`). There is no `:id` and no cross-user subscription — ownership is implicit in the channel key. This is stricter than `streamOrderStatus`, which takes an `:id`; here the resource set is "my notifications," so no path param and no foreign-access surface.
- **Per-user cap:** reuses `MAX_STREAMS_PER_USER = 5`; over-cap → **429** `"Too many open streams"` via `next(...)` (same as existing streams).
- **Response:** `200`, `Content-Type: text/event-stream`, server→client only.

**Events emitted (names are the contract):**

| `event:` | When | `data:` payload | Client action |
|---|---|---|---|
| `ready` | immediately on connect | `{ "ts": 1719570000000, "unreadCount": 7 }` | snapshot the badge; optionally trigger an initial list fetch |
| `notification` | a new notification is created for this user | the full Notification object (§1) | prepend to the in-memory list; bump local unread |
| `unread` | unread total changes (new arrival, read-elsewhere, read-all on another tab) | `{ "unreadCount": 8 }` | set the badge to this authoritative value |

- **Source-of-truth rule:** exactly like the order tracker and admin dashboard (`streamController.js:78-89, 102-113`), pushed events are **hints**, not the ledger. The client treats the REST endpoints (§3.1 list, §3.2 count) as authoritative and refetches on `notification`/reconnect. The `unread` event carries an absolute count (not a delta) so a missed event self-heals on the next push — no durable event log required.
- **Heartbeat / reconnect:** `: ping` comment every 25s; `EventSource` auto-reconnects on drop. On reconnect the `ready` event re-snapshots `unreadCount`, so a gap during disconnect is reconciled without server-side replay.
- **Status codes:** `200` (stream opens) · `401` (no/invalid cookie) · `429` (over per-user cap).

---

## 4. Route file + wiring

New router `backend/routes/notificationRoute.js`, mounted exactly like the others in `backend/app.js`.

> **Route-ordering requirement (load-bearing):** literal sub-paths must be registered **before** the `'/notifications/:id'` parameterized routes, or Express will capture `unread-count`, `read-all`, `preferences`, and `stream` as an `:id`. Order below is correct; preserve it.

```js
// backend/routes/notificationRoute.js
const express = require('express');
const {
  getNotifications,        // GET    /notifications
  getUnreadCount,          // GET    /notifications/unread-count
  markNotificationRead,    // PATCH  /notifications/:id/read
  markAllNotificationsRead,// PUT    /notifications/read-all
  deleteNotification,      // DELETE /notifications/:id
  getPreferences,          // GET    /notifications/preferences
  updatePreferences,       // PUT    /notifications/preferences
  streamNotifications,     // GET    /notifications/stream
} = require('../controllers/notificationController');
const { isAuthenticatedUser } = require('../middlewares/auth');

const router = express.Router();

// --- literal paths FIRST (must precede '/notifications/:id') ---
router.route('/notifications').get(isAuthenticatedUser, getNotifications);
router.route('/notifications/unread-count').get(isAuthenticatedUser, getUnreadCount);
router.route('/notifications/read-all').put(isAuthenticatedUser, markAllNotificationsRead);
router.route('/notifications/stream').get(isAuthenticatedUser, streamNotifications);
router.route('/notifications/preferences')
  .get(isAuthenticatedUser, getPreferences)
  .put(isAuthenticatedUser, updatePreferences);

// --- parameterized paths LAST ---
router.route('/notifications/:id/read').patch(isAuthenticatedUser, markNotificationRead);
router.route('/notifications/:id').delete(isAuthenticatedUser, deleteNotification);

module.exports = router;
```

Wiring in `backend/app.js` (additive, non-breaking — append alongside the existing block at lines 29-49):

```js
const notifications = require('./routes/notificationRoute');
app.use('/api/v1', notifications);
```

### Controller signatures (`backend/controllers/notificationController.js`)

All wrapped in `asyncErrorHandler` and using `ErrorHandler(message, status)` exactly like the existing controllers. Signatures only — no bodies (implementation is out of scope per Part 2).

```js
exports.getNotifications        = asyncErrorHandler(async (req, res, next) => { /* §3.1 */ });
exports.getUnreadCount          = asyncErrorHandler(async (req, res, next) => { /* §3.2 */ });
exports.markNotificationRead    = asyncErrorHandler(async (req, res, next) => { /* §3.3 */ });
exports.markAllNotificationsRead= asyncErrorHandler(async (req, res, next) => { /* §3.4 */ });
exports.deleteNotification      = asyncErrorHandler(async (req, res, next) => { /* §3.5 */ });
exports.getPreferences          = asyncErrorHandler(async (req, res, next) => { /* §3.6 GET */ });
exports.updatePreferences       = asyncErrorHandler(async (req, res, next) => { /* §3.6 PUT */ });
exports.streamNotifications     = asyncErrorHandler(async (req, res, next) => { /* §3.7 — reuse openStream() */ });
```

---

## 5. OpenAPI 3.1 fragment

Authoritative machine-readable contract for the above. Bodies are JSON Schema. (`stream` is documented as `text/event-stream`; OpenAPI cannot model SSE event frames, so the event table in §3.7 is the binding contract for the stream payloads.)

```yaml
openapi: 3.1.0
info:
  title: Flipkart MERN — Notifications API
  version: "1.0.0"
servers:
  - url: /api/v1
components:
  securitySchemes:
    cookieAuth:
      type: apiKey
      in: cookie
      name: token
  schemas:
    Notification:
      type: object
      required: [id, type, title, message, read, readAt, createdAt]
      properties:
        id:        { type: string, description: Public id (Mongo _id mapped) }
        type:      { type: string, description: Notification type enum (model-owned) }
        title:     { type: string }
        message:   { type: string }
        link:      { type: [string, "null"] }
        read:      { type: boolean }
        readAt:    { type: [string, "null"], format: date-time }
        createdAt: { type: string, format: date-time }
    NotificationList:
      type: object
      required: [success, count, unreadCount, notifications]
      properties:
        success:     { const: true }
        count:       { type: integer, description: items on this page }
        unreadCount: { type: integer, description: caller's global unread total }
        page:        { type: integer }
        limit:       { type: integer }
        totalCount:  { type: integer, description: total matching active filter }
        notifications:
          type: array
          items: { $ref: '#/components/schemas/Notification' }
    UnreadCount:
      type: object
      required: [success, unreadCount]
      properties:
        success:     { const: true }
        unreadCount: { type: integer }
    Preferences:
      type: object
      additionalProperties: false
      properties:
        orderUpdates: { type: boolean }
        promotions:   { type: boolean }
        priceDrops:   { type: boolean }
        email:        { type: boolean }
        push:         { type: boolean }
    PreferencesResponse:
      type: object
      required: [success, preferences]
      properties:
        success:     { const: true }
        preferences: { $ref: '#/components/schemas/Preferences' }
    Error:
      type: object
      required: [success, message]
      properties:
        success: { const: false }
        message: { type: string }
security:
  - cookieAuth: []
paths:
  /notifications:
    get:
      summary: List my notifications (newest-first, paginated)
      parameters:
        - { in: query, name: page,   schema: { type: integer, minimum: 1, default: 1 } }
        - { in: query, name: limit,  schema: { type: integer, minimum: 1, maximum: 50, default: 20 } }
        - { in: query, name: unread, schema: { type: boolean }, description: "true => unread only" }
      responses:
        '200': { description: OK, content: { application/json: { schema: { $ref: '#/components/schemas/NotificationList' } } } }
        '401': { description: Unauthenticated, content: { application/json: { schema: { $ref: '#/components/schemas/Error' } } } }
  /notifications/unread-count:
    get:
      summary: My unread count (cheap badge poll)
      responses:
        '200': { description: OK, content: { application/json: { schema: { $ref: '#/components/schemas/UnreadCount' } } } }
        '401': { description: Unauthenticated, content: { application/json: { schema: { $ref: '#/components/schemas/Error' } } } }
  /notifications/read-all:
    put:
      summary: Mark all my unread as read
      responses:
        '200':
          description: OK
          content:
            application/json:
              schema:
                type: object
                required: [success, unreadCount]
                properties:
                  success:       { const: true }
                  unreadCount:   { const: 0 }
                  modifiedCount: { type: integer }
        '401': { description: Unauthenticated, content: { application/json: { schema: { $ref: '#/components/schemas/Error' } } } }
  /notifications/stream:
    get:
      summary: SSE stream of my notifications (events => ready | notification | unread)
      responses:
        '200': { description: "Event stream", content: { text/event-stream: {} } }
        '401': { description: Unauthenticated, content: { application/json: { schema: { $ref: '#/components/schemas/Error' } } } }
        '429': { description: Too many open streams, content: { application/json: { schema: { $ref: '#/components/schemas/Error' } } } }
  /notifications/preferences:
    get:
      summary: Read my notification preferences
      responses:
        '200': { description: OK, content: { application/json: { schema: { $ref: '#/components/schemas/PreferencesResponse' } } } }
        '401': { description: Unauthenticated, content: { application/json: { schema: { $ref: '#/components/schemas/Error' } } } }
    put:
      summary: Partially update my notification preferences
      requestBody:
        required: true
        content:
          application/json:
            schema: { $ref: '#/components/schemas/Preferences' }
      responses:
        '200': { description: OK, content: { application/json: { schema: { $ref: '#/components/schemas/PreferencesResponse' } } } }
        '400': { description: "Validation (unknown key / non-boolean / empty body)", content: { application/json: { schema: { $ref: '#/components/schemas/Error' } } } }
        '401': { description: Unauthenticated, content: { application/json: { schema: { $ref: '#/components/schemas/Error' } } } }
  /notifications/{id}/read:
    patch:
      summary: Mark one notification read (owner-only)
      parameters:
        - { in: path, name: id, required: true, schema: { type: string } }
      responses:
        '200':
          description: OK
          content:
            application/json:
              schema:
                type: object
                required: [success, notification, unreadCount]
                properties:
                  success:      { const: true }
                  notification: { $ref: '#/components/schemas/Notification' }
                  unreadCount:  { type: integer }
        '400': { description: Invalid id (CastError), content: { application/json: { schema: { $ref: '#/components/schemas/Error' } } } }
        '401': { description: Unauthenticated, content: { application/json: { schema: { $ref: '#/components/schemas/Error' } } } }
        '404': { description: Missing or foreign, content: { application/json: { schema: { $ref: '#/components/schemas/Error' } } } }
  /notifications/{id}:
    delete:
      summary: Delete one notification (owner-only)
      parameters:
        - { in: path, name: id, required: true, schema: { type: string } }
      responses:
        '200':
          description: OK
          content:
            application/json:
              schema:
                type: object
                required: [success, unreadCount]
                properties:
                  success:     { const: true }
                  unreadCount: { type: integer }
        '400': { description: Invalid id (CastError), content: { application/json: { schema: { $ref: '#/components/schemas/Error' } } } }
        '401': { description: Unauthenticated, content: { application/json: { schema: { $ref: '#/components/schemas/Error' } } } }
        '404': { description: Missing or foreign, content: { application/json: { schema: { $ref: '#/components/schemas/Error' } } } }
```

---

## 6. Parity notes / dependencies on companion specs

These are the cross-spec contracts the other two agents must satisfy for the client to work as designed. Flagged so drift is caught at design time, not in integration.

1. **Model → API field mapping (database-architect).** The model fields `{ user, type, title, message, link, read, readAt, meta, createdAt }` map to the public shape in §1. `user` is never serialized; `meta` is intentionally not serialized by default; `_id` → `id`. If `type` is an enum, the client needs the enum values to switch on icon/route — publish them. **Index requirement:** `{ user:1, createdAt:-1 }` (list sort §3.1) and a count-friendly path on `{ user:1, read:1 }` (unread count §3.2, read-all §3.4). Without these the list/badge are full scans.

2. **Preferences shape (database-architect).** §3.6 assumes keys `orderUpdates | promotions | priceDrops | email | push`, all boolean, defaults all-true except `push`. The PUT validator rejects unknown keys, so the **embedded schema's key set is the contract** — if the model uses different names, the `additionalProperties:false` schema and the validator must be updated in lockstep, and that is a **breaking** change for any client already sending old keys.

3. **SSE event names (realtime-engineer).** The wire contract is fixed in §3.7: `ready` (with `unreadCount`), `notification` (full object), `unread` (absolute count). The push must:
   - subscribe **only** to the caller's own channel (`notif:<userId>`) — no cross-user fan-out;
   - emit absolute `unreadCount` values, never deltas (self-healing on missed events);
   - reuse the existing `openStream()` cap/heartbeat/teardown from `streamController.js`.
   Renaming any event or switching `unread` to a delta is **breaking** for the client EventSource handlers.

4. **Breaking vs non-breaking summary (for future revisions):**
   - Non-breaking: adding `meta` to the serialized shape; adding a new `type` enum value; adding pagination meta fields; adding a new preference key (defaulted).
   - Breaking: renaming any response field (`unreadCount`, `notifications`, `preferences`); changing §3.5 from `200+body` to `204`; renaming/removing an SSE event or changing `unread` to a delta; removing/renaming a preference key; switching list pagination from page-based to cursor-based.

5. **Client source-of-truth contract.** The client must treat REST (§3.1/§3.2) as authoritative and SSE as a hint, exactly as the order tracker and admin dashboard already do (`streamController.js`). On `notification` receipt or reconnect, refetch rather than trusting accumulated local state.
```
