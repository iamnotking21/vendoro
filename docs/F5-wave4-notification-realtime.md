# F5 Wave 4 — In-App Notifications over the Existing SSE Layer

Status: Design only. No code changes in this document.
Scope: A per-user in-app Notifications system (bell + badge + list) that **reuses the
existing realtime stack** (`backend/realtime/bus.js`, `streamController.openStream`,
the EventSource hook pattern). No new transport, no new backplane.

The guiding principle is symmetry with the order-tracking feature already shipped in
Wave 3: the notification channel is just another logical channel on the same bus, the
SSE endpoint is a third consumer of the same `openStream()` plumbing, and the producer
fires from the same post-commit position as `publishOrderUpdate`.

---

## 1. What already exists (audit)

| Concern | Existing mechanism | Reuse verdict |
| --- | --- | --- |
| Transport | SSE (server→client only), `text/event-stream` | Reuse as-is. Notifications are a one-way server push — SSE is the correct, simplest fit. WebSocket would add bidirectional machinery we do not need. |
| Fan-out | `bus.publish(logicalChannel, payload)` / `bus.subscribe(...)` — in-process `EventEmitter`, optional Redis backplane multiplexed over ONE channel (`flipkart:realtime`) | Reuse unchanged. A `user:<id>` channel rides it exactly like `order:<id>`. |
| Domain wrappers | `realtime/orderEvents.js` (`order:<id>`, `admin:orders`) | Add a sibling `realtime/notificationEvents.js`. |
| SSE plumbing | `streamController.openStream(req,res,next)` — per-user cap (5), heartbeat (25s), SSE headers, `flushHeaders`, `id:`/`event:`/`data:` framing, capped teardown | Reuse. It is currently a **private** function — see §2 for the export recommendation. |
| Connect auth | `isAuthenticatedUser` reads the httpOnly `token` cookie; EventSource sends it same-origin | Reuse identically. The notifications stream sits behind the same middleware. |
| Client pattern | `useOrderStatusStream` / `useAdminOrdersStream` — EventSource + named-event listeners + capped exponential backoff + cleanup | Mirror into `useNotificationsStream`. |
| Producer timing | `publishOrderUpdate` / `publishAdminOrderEvent` called **after** the transaction commits in `orderController` | Mirror exactly — notification creation fires from the same post-commit lines. |

Nothing in the realtime layer needs to change. This feature is purely additive.

---

## 2. `openStream` reuse — recommendation: **export and share it**

`openStream()` in `streamController.js` is currently a module-private helper. It already
encapsulates everything the new endpoint needs and that we must NOT duplicate:

- the per-user concurrency cap via the shared `activeStreams` Map (`MAX_STREAMS_PER_USER = 5`),
- heartbeat timer, SSE headers, `flushHeaders`,
- monotonic `id:` framing and the idempotent `onClose` teardown.

**Recommendation: keep `openStream` in `streamController.js` and add the new handler
`streamNotifications` in the same file**, right alongside `streamOrderStatus` and
`streamAdminOrders`. Do NOT export `openStream` to other modules.

Rationale:

1. **The per-user cap must stay shared.** `activeStreams` is a single in-module Map.
   If notifications opened their own stream helper in a different module with its own
   Map, a user could hold 5 order streams **plus** 5 notification streams = 10 long-lived
   sockets, doubling the bound the cap was written to enforce. Co-locating the handler
   means the order tracker, the admin dashboard, and the notifications stream all draw
   from the **same** budget of 5 concurrent streams per user. That is the correct
   semantic: 5 total sockets per user, regardless of what they carry.
2. Zero new surface — no `module.exports.openStream`, no risk of a second copy of the
   SSE framing drifting out of sync.
3. It matches the file's existing role: `streamController.js` is already "the SSE
   controllers" home.

If a future feature genuinely needs streams outside this file, the right refactor is to
lift `openStream` **and** `activeStreams` together into `realtime/sseStream.js` so the
cap Map stays singular. That is out of scope for this wave; the in-file handler is the
lighter, correct choice now.

---

## 3. Channel naming and the domain wrapper

New file: `backend/realtime/notificationEvents.js`. Built **only** on `bus.publish` /
`bus.subscribe`, exactly like `orderEvents.js`.

### Channel name: `user:<userId>`

Chosen over `notifications:<userId>` for forward-compatibility: a single per-user
channel can later carry other personal pushes (account alerts, price-drop pings) by
discriminating on a `type` field in the payload, without minting a new channel family.
For this wave it carries only notification frames. The payload itself names the event.

```
user:<userId>     -> per-user push channel (notifications today, extensible later)
```

### Wrapper shape (mirrors orderEvents.js)

```js
// backend/realtime/notificationEvents.js
const { publish, subscribe } = require('./bus');

// Per-user push channel. Built only on the shared bus, so it inherits in-process
// vs. Redis fan-out for free (see §6). Called AFTER the Notification doc is durably
// persisted — never inside a transaction; a rollback must not emit a phantom.
function publishNotification(userId, payload) {
    publish(`user:${userId}`, payload);
}

function subscribeUserNotifications(userId, handler) {
    return subscribe(`user:${userId}`, handler);
}

module.exports = { publishNotification, subscribeUserNotifications };
```

`userId` must be stringified by the caller (`user._id.toString()`) so the channel name
is stable — same convention `streamOrderStatus` uses for `order:<id>`.

### Payload / envelope

Keep the SSE envelope consistent with the persisted Notification document so live and
fetched data do not diverge (the bell list is hydrated from `GET /notifications`; the
live push must look identical to one of those rows):

```jsonc
// event: notification
{
  "_id":      "665f...",        // the persisted doc id (lets the client dedupe vs. a refetch)
  "type":     "ORDER_PLACED",   // enum, see §5
  "title":    "Order placed",
  "message":  "Your order #665f… is confirmed.",
  "link":     "/order/665f…",   // client-side route to deep-link to
  "read":     false,
  "createdAt": "2026-06-28T10:11:12.000Z"
}
```

Optionally a second lightweight event so the badge can update without recomputing
client-side:

```jsonc
// event: unread   (optional, see §7)
{ "count": 4 }
```

---

## 4. The SSE endpoint

Route (add to `backend/routes/` — recommend a new `notificationRoute.js` mounted at
`/api/v1`, or fold into an existing route file; either way same-origin under `/api/v1`):

```
GET /api/v1/notifications/stream        -> streamNotifications   (isAuthenticatedUser)
GET /api/v1/notifications               -> listNotifications      (isAuthenticatedUser)  [paged list for the panel]
GET /api/v1/notifications/unread-count  -> unreadCount            (isAuthenticatedUser)  [badge fallback, §7]
PATCH /api/v1/notifications/:id/read    -> markRead               (isAuthenticatedUser)
PATCH /api/v1/notifications/read-all    -> markAllRead            (isAuthenticatedUser)
```

The stream handler mirrors `streamOrderStatus` closely:

```js
// in streamController.js, alongside the other two handlers
const { subscribeUserNotifications } = require('../realtime/notificationEvents');
const Notification = require('../models/notificationModel');

// GET /api/v1/notifications/stream  (behind isAuthenticatedUser)
// Server -> client only. EventSource sends the httpOnly token cookie same-origin,
// so isAuthenticatedUser gates the stream with no extra token plumbing.
exports.streamNotifications = asyncErrorHandler(async (req, res, next) => {
    const userId = req.user._id.toString();

    const stream = openStream(req, res, next);
    if (!stream) return; // over the shared per-user cap; 429 already sent

    // Snapshot on connect: send the current unread count so a client that
    // reconnected after a missed push self-heals (same self-healing pattern as
    // streamOrderStatus sending the current status). Bounded single count query.
    const unread = await Notification.countDocuments({ user: userId, read: false });
    stream.send('unread', { count: unread });

    // Live push: every notification published to THIS user's channel.
    const unsubscribe = subscribeUserNotifications(userId, (payload) => {
        stream.send('notification', payload);
        // Keep the badge authoritative without a client recompute: bump-on-push.
        // (The client may also just increment locally; this is the belt-and-suspenders.)
    });

    req.on('close', () => {
        stream.onClose(unsubscribe);
        res.end();
    });
});
```

Key properties inherited for free from `openStream`:

- **Connect-time auth**: `isAuthenticatedUser` on the route. No per-message auth needed —
  the connection is the auth boundary, identical to the order stream.
- **Per-user cap**: shares the `activeStreams` budget (§2).
- **Heartbeat**: 25s `: ping` keeps proxies from idling the connection out.
- **Reconnect**: native EventSource reconnect + the hook's capped backoff (§7).
- **Resume / missed-message replay**: the **connect snapshot** (`unread` count) is the
  resume story for the badge. The full panel rehydrates from `GET /notifications` on
  open, so a notification that arrived while disconnected is never lost — it is in the
  DB and shows up on the next list fetch. We deliberately do **not** build a durable
  per-connection event replay log (same decision as the order tracker: "self-heals
  without a durable event log"). The DB is the source of truth; the stream is a
  best-effort live accelerator on top of it.

---

## 5. Producer side — `notificationService.createNotification`

New file: `backend/services/notificationService.js` (sits next to `couponService.js`).

```js
// backend/services/notificationService.js
const Notification = require('../models/notificationModel');
const User = require('../models/userModel');
const { publishNotification } = require('../realtime/notificationEvents');

// Persist + emit a single in-app notification, best-effort.
// MUST be called AFTER the parent write has committed (never inside a transaction).
// MUST NOT throw into the caller — order placement / status update must succeed
// even if notification persistence or emit fails (see §6 failure isolation).
async function createNotification({ user, type, title, message, link, meta }) {
    try {
        const userId = user.toString();

        // (b) Respect the user's in-app preference before persisting/emitting.
        // Default ON when unset (existing users have no preferences doc/field yet).
        const pref = await User.findById(userId).select('notificationPreferences').lean();
        const inAppEnabled = pref?.notificationPreferences?.inApp !== false;
        if (!inAppEnabled) return null;

        // (a) Persist.
        const doc = await Notification.create({
            user: userId, type, title, message, link, meta, read: false,
        });

        // (c) Emit on the user's channel. Best-effort; publish is sync fire-and-forget.
        publishNotification(userId, {
            _id: doc._id.toString(),
            type: doc.type,
            title: doc.title,
            message: doc.message,
            link: doc.link,
            read: doc.read,
            createdAt: doc.createdAt,
        });

        return doc;
    } catch (err) {
        // Failure isolation: log and swallow. A notification is an accessory to the
        // parent action, never a gate on it.
        console.log(`[notify] createNotification failed (${type}): ${err.message}`);
        return null;
    }
}

module.exports = { createNotification };
```

### Notification model (new: `backend/models/notificationModel.js`)

```js
const notificationSchema = new mongoose.Schema({
  user:    { type: ObjectId, ref: 'User', required: true, index: true },
  type:    { type: String, enum: ['ORDER_PLACED','ORDER_SHIPPED','ORDER_DELIVERED','ORDER_CANCELLED'], required: true },
  title:   { type: String, required: true, maxlength: 120 },
  message: { type: String, required: true, maxlength: 500 },
  link:    { type: String, maxlength: 300 },
  meta:    { type: Object },          // e.g. { orderId } — bounded, server-built only
  read:    { type: Boolean, default: false, index: true },
  createdAt:{ type: Date, default: Date.now },
});
// Compound index serving the panel query (newest-first per user) and the badge count:
notificationSchema.index({ user: 1, createdAt: -1 });
notificationSchema.index({ user: 1, read: 1 });
// Bound storage: TTL so the per-user history can't grow unbounded (e.g. 90 days).
notificationSchema.index({ createdAt: 1 }, { expireAfterSeconds: 60 * 60 * 24 * 90 });
```

### User preference field (additive to `userModel.js`)

```js
notificationPreferences: {
  inApp: { type: Boolean, default: true },
  // room for email/sms toggles later; only inApp is consulted this wave
}
```

Treat **absent** preferences as enabled (the service checks `!== false`), so the
millions of existing user docs without the field keep receiving notifications without a
migration.

### Exact producer call sites

Both sites already host the post-commit realtime emit; the notification call goes
**immediately adjacent**, in the same post-commit region, never inside a `withTransaction`
callback.

**Site 1 — order placement: `orderController.newOrder`**, after the transaction's
`finally`/`endSession`, next to the existing `publishAdminOrderEvent('order:new', ...)`
(around line 150):

```js
// ... after sendEmail(...) and publishAdminOrderEvent('order:new', ...)
await createNotification({
  user:   req.user._id,
  type:   'ORDER_PLACED',
  title:  'Order placed',
  message:`Your order is confirmed.`,
  link:   `/order/${order._id}`,
  meta:   { orderId: order._id.toString() },
});
```

Placement is **after** `session.endSession()` and after `order` is assigned — same rule
the file already documents: "realtime emit stays AFTER commit — a rollback must not …
emit a phantom dashboard event." A rollback (e.g. the unique `paymentInfo.id` index
firing on a double-submit) therefore also produces **no** notification.

**Site 2 — status change: `orderController.updateOrder`**, after `order.save(...)`/the
`withTransaction` block, next to the existing `publishOrderUpdate(...)` and
`publishAdminOrderEvent('order:updated', ...)` (around lines 278-285):

```js
// ... after publishOrderUpdate(...) and publishAdminOrderEvent('order:updated', ...)
const STATUS_NOTIFY = {
  Shipped:   { type: 'ORDER_SHIPPED',   title: 'Order shipped',   message: 'Your order is on the way.' },
  Delivered: { type: 'ORDER_DELIVERED', title: 'Order delivered', message: 'Your order was delivered.' },
  Cancelled: { type: 'ORDER_CANCELLED', title: 'Order cancelled', message: 'Your order was cancelled.' },
};
const n = STATUS_NOTIFY[order.orderStatus];
if (n) {
  await createNotification({
    user: order.user,                 // NOT req.user — admin triggers it, the customer receives it
    type: n.type, title: n.title, message: n.message,
    link: `/order/${order._id}`,
    meta: { orderId: order._id.toString(), orderStatus: order.orderStatus },
  });
}
```

Critical detail: the recipient is **`order.user`** (the customer), not `req.user` (the
admin performing the update). The Shipped branch commits inside a transaction; the
notification fires only after that block, so a stock-shortfall rollback emits nothing.

> Note on `deleteOrder`: out of scope — no customer-facing "order deleted" notification
> is specified for this wave. Add an `ORDER_CANCELLED`-style entry later if product wants it.

---

## 6. Failure isolation & multi-instance correctness

### Failure isolation (requirement 4)

- `createNotification` is wrapped in a single top-level `try/catch` that **logs and
  returns null** — it never rethrows. The parent request (order placement / status
  update) cannot be failed by a notification DB write or emit problem.
- `await createNotification(...)` at the call site is awaited only so a slow write does
  not detach from the request lifecycle; because the function swallows its own errors,
  the `await` can never reject. (If we wanted zero added latency we could drop the
  `await` and let it run detached, but awaiting a swallowed promise keeps ordering
  deterministic for tests and adds only a single bounded insert's latency.)
- `publishNotification` is a synchronous fire-and-forget on the bus; an emit with no
  live subscribers is a no-op, and a Redis publish error is already swallowed inside
  `bus.js` (`redisPub.on('error', …)` logs without throwing). So even the emit path
  cannot bubble into the request.
- The persisted doc is the durable record; the emit is the accelerator. If the emit is
  lost (no connection, Redis blip), the user still sees the notification on the next
  `GET /notifications` / `unread-count` fetch. No phantom, no lost record.

### Multi-instance correctness (requirement 5)

The `user:<id>` channel rides the **exact same path** as `order:<id>`, because
`publishNotification` calls `bus.publish` with no special-casing:

1. Instance B handles the admin's `updateOrder` → `createNotification` → `publishNotification(userId, payload)` → `bus.publish('user:<id>', payload)`.
2. With `REDIS_URL` set, `bus.publish` does **not** emit locally; it `redisPub.publish`es
   the framed message `{ logicalChannel: 'user:<id>', payload }` onto the single
   multiplexed Redis channel `flipkart:realtime`.
3. **Every** instance's `redisSub` receives that frame and re-emits
   `local.emit('user:<id>', payload)`.
4. Instance A — where the customer's EventSource is connected and `subscribeUserNotifications`
   registered a listener on `local` for `user:<id>` — fires `stream.send('notification', …)`.

So a notification produced on instance B reaches a customer connected to instance A,
with zero additional wiring. The only requirement is the one already true for order
streams: all instances share the same `REDIS_URL`. With no `REDIS_URL` (single instance /
dev), `bus.publish` emits straight onto `local` and it still works in-process.

No new Redis subscription is added — the design deliberately reuses the **single**
multiplexed channel, so connection/subscription count stays constant regardless of how
many users are online (the very property documented at the top of `bus.js`).

---

## 7. Frontend hook + bell badge

New hook: `frontend/src/hooks/useNotificationsStream.js`, mirroring `useOrderStatusStream`
/ `useAdminOrdersStream` (EventSource, named-event listeners, capped exponential backoff,
cleanup). It listens for **two** named events.

```js
import { useEffect, useRef } from 'react';

// Subscribes the logged-in user to live in-app notifications.
//  - onNotification(payload): a new notification arrived (prepend to the panel,
//    increment the badge).
//  - onUnread(count): authoritative unread count (sent on connect, and optionally
//    on each push) — lets the badge self-heal after a reconnect.
// Mirrors useOrderStatusStream: EventSource sends the httpOnly token cookie
// same-origin, auto-reconnects on transient drops; we add capped backoff for hard
// failures (e.g. 401 on token expiry). On a hard/persistent failure the caller
// falls back to polling GET /notifications/unread-count (see below).
export default function useNotificationsStream(onNotification, onUnread, onConnState) {
    const noteRef = useRef(onNotification);  noteRef.current = onNotification;
    const unreadRef = useRef(onUnread);      unreadRef.current = onUnread;
    const stateRef = useRef(onConnState);    stateRef.current = onConnState;

    useEffect(() => {
        let es, retry = 0, retryTimer, closed = false;

        const connect = () => {
            es = new EventSource('/api/v1/notifications/stream', { withCredentials: true });

            es.addEventListener('open', () => stateRef.current?.('live'));

            es.addEventListener('notification', (e) => {
                retry = 0;
                try { noteRef.current(JSON.parse(e.data)); } catch (_) {}
            });
            es.addEventListener('unread', (e) => {
                retry = 0;
                try { unreadRef.current(JSON.parse(e.data).count); } catch (_) {}
            });

            es.onerror = () => {
                es.close();
                if (closed) return;
                stateRef.current?.('reconnecting');   // <- trigger the polling fallback
                retry = Math.min(retry + 1, 6);
                const delay = Math.min(1000 * 2 ** retry, 30000); // cap 30s
                retryTimer = setTimeout(() => { if (!closed) connect(); }, delay);
            };
        };

        connect();
        return () => { closed = true; clearTimeout(retryTimer); if (es) es.close(); };
    }, []);
}
```

### Bell badge — live update and graceful degradation

- **Live path**: on `notification`, prepend to the in-memory list and `+1` the badge.
  The `unread` event (sent on connect, optionally on each push) is the **authoritative**
  count that overrides any local drift — this is how the badge self-heals after a
  reconnect where pushes were missed.
- **On open of the panel**: fetch `GET /notifications` (paged) to hydrate the full list —
  the stream only carries new items, the list is the durable history. Marking read
  (`PATCH /notifications/:id/read` or `read-all`) decrements the badge; the next `unread`
  snapshot reconciles.
- **Fallback when the stream is down** (requirement 6): when `onConnState('reconnecting')`
  fires (hard error / backoff), the bell component starts **polling
  `GET /notifications/unread-count`** on an interval (e.g. every 30-60s) so the badge
  stays roughly current even with no live socket. When `onConnState('live')` fires again,
  stop the poll — the `unread` connect-snapshot immediately re-syncs the count. This is
  the same "DB is the source of truth, stream is the accelerator" degradation the order
  tracker relies on, surfaced explicitly for the badge.

This keeps the realtime path and the fetched path **consistent**: the live `notification`
frame is shaped like a row from `GET /notifications` (same `_id`, so a refetch dedupes
cleanly), and the badge's authoritative number always comes from a count the server
computed — never from client arithmetic alone.

---

## 8. Bounds (carried + added)

| Bound | Value | Source |
| --- | --- | --- |
| Concurrent streams / user | 5 (shared across order + admin + notifications) | existing `MAX_STREAMS_PER_USER`, §2 |
| Heartbeat | 25s `: ping` | existing `openStream` |
| Redis subscriptions | 1 multiplexed channel, constant | existing `bus.js` |
| Notification message size | `title` ≤ 120, `message` ≤ 500, `link` ≤ 300 (schema `maxlength`) | new model, §5 |
| `meta` content | server-built only (never client-supplied) — no untrusted payload reaches the channel | producer call sites, §5 |
| History growth | TTL index, 90 days | new model, §5 |
| Producer rate | bounded by order events (one notification per order placement / status change), not user-driven | call sites, §5 |
| List endpoint | paginated (`GET /notifications`) | §4 |

No unbounded channel, no client-controlled payload on the wire, no per-user socket
budget inflation.

---

## 9. Synchronization points (handoff)

- **auth-engineer** — connect auth: the stream reuses `isAuthenticatedUser` + the
  httpOnly `token` cookie same-origin (no token in query string). Confirm token-expiry
  behavior: a mid-stream expiry surfaces as `onerror`/401, handled by the hook's backoff;
  the badge degrades to polling, which is also cookie-authed. No new auth surface.
- **microservices-architect / backend-engineer** — event sources: the producer is
  `notificationService.createNotification`, called only from `orderController.newOrder`
  and `orderController.updateOrder`, in the existing post-commit region. Any future
  notification source (returns, payments) calls the same service the same way.
- **caching-strategist** — the pub/sub backplane: this feature adds **zero** new Redis
  channels or subscriptions; it multiplexes over the existing `flipkart:realtime` channel.
  Capacity planning for the backplane is unchanged in shape, only in message volume
  (≈ one frame per order lifecycle event).
- **scalability-architect** — connection load: notifications add at most one more
  long-lived SSE socket per active user, but it draws from the **same** per-user cap of 5
  (§2), so the worst-case socket count per user is unchanged. Cross-instance delivery is
  proven via the shared backplane (§6).
- **frontend-architect** — owns `useNotificationsStream` + the bell/badge wiring and the
  polling fallback (§7). Implementation, not this design.

---

## 10. Build checklist (Part 2 — out of scope here, routes to backend/frontend engineers)

1. `backend/models/notificationModel.js` (schema + indexes + TTL).
2. `userModel.notificationPreferences.inApp` field (additive, default true).
3. `backend/realtime/notificationEvents.js` (`publishNotification` / `subscribeUserNotifications`).
4. `backend/services/notificationService.js` (`createNotification`, best-effort).
5. `streamController.streamNotifications` + the list/unread-count/mark-read controllers.
6. `backend/routes/notificationRoute.js` mounted at `/api/v1` in `app.js`.
7. Wire `createNotification` into `newOrder` and `updateOrder` post-commit.
8. `frontend/src/hooks/useNotificationsStream.js` + bell/badge component + polling fallback.

### Resilience self-audit (passes)

- [x] Authenticated on connect (`isAuthenticatedUser`, cookie same-origin).
- [x] Reconnect (native EventSource + capped backoff) and resume (connect snapshot +
      list refetch; DB is source of truth, no durable replay log needed).
- [x] Cross-instance fan-out via the existing single multiplexed Redis channel.
- [x] Every channel bounded (per-user stream cap shared, message size, TTL history).
- [x] Backpressure: SSE writes are small, infrequent (order-lifecycle cadence); the
      per-user cap + heartbeat bound resource use. No high-rate stream to overrun a client.
- [x] Graceful degradation: badge falls back to `GET /notifications/unread-count` polling;
      panel always hydrates from `GET /notifications`.
- [x] Failure isolation: `createNotification` never throws into the parent request.
- [x] Realtime payload shaped identically to the fetched row (same `_id` → dedupe).
