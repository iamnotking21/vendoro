# F5 / Wave 4 — Notifications + Notification Preferences (Schema Design)

Status: design only. No code changes in this document. Author hand-off for implementation.

Scope:
- NEW standalone `Notification` collection (`backend/models/notificationModel.js`).
- ADDITIVE embedded `notificationPreferences` on the existing User (`backend/models/userModel.js`).

This design follows the established model conventions in the repo:
- Explicit `createdAt: { type: Date, default: Date.now }` — the codebase does **not** use the `{ timestamps: true }` option (see `couponModel`, `returnModel`, `orderModel`). We match that. There is no `updatedAt` because a notification is immutable except for the `read`/`readAt` flip, which we capture explicitly.
- Indexes declared at the **bottom** of the file with a comment tying each one to the exact query it serves (see `orderModel.js` / `returnModel.js`).
- References use `mongoose.Schema.ObjectId, ref: '...'`.
- Partial-filter indexes are already an accepted pattern here (`returnModel` unique-open-return index), so we reuse that pattern for the unread badge.

---

## 1. Access patterns first (what the app actually reads/writes)

Designing the indexes from the queries, not the entity:

| # | Query / write | Filter | Sort | Frequency | Index that serves it |
|---|---|---|---|---|---|
| Q1 | List my notifications (feed, paginated) | `{ user }` | `{ createdAt: -1 }` | High (feed open) | `{ user: 1, createdAt: -1 }` |
| Q2 | My unread badge count | `{ user, read: false }` | — (count) | **Very high** (every page load / poll) | partial `{ user: 1 }` on `read:false` |
| Q3 | Mark one as read | `{ _id, user }` update `read,readAt` | — | Medium | `_id` (default) |
| Q4 | Mark all as read | `{ user, read: false }` update many | — | Low/Medium | partial `{ user: 1 }` on `read:false` |
| Q5 | Insert on a trigger (order/return/promo) | — (insert) | — | Medium | n/a (write) |
| Q6 | Retention sweep (auto-delete old) | `{ createdAt < now-90d }` | — | Background | TTL `{ createdAt: 1 }` |

Write triggers for Q5 (mapped from `orderModel.orderStatus` + return lifecycle):

| Trigger source | Event | Notification `type` | Gating preference category |
|---|---|---|---|
| Order created (`orderStatus` default `Processing`) | order placed | `order_placed` | `orderUpdates` |
| `orderStatus → Shipped` (orderController) | shipped | `order_shipped` | `orderUpdates` |
| `orderStatus → Delivered` | delivered | `order_delivered` | `orderUpdates` |
| `orderStatus → Cancelled` (returnController cancel) | cancelled | `order_cancelled` | `orderUpdates` |
| Return `Requested`/`Approved`/`Rejected`, refund updates | return progressed | `return_update` | `returns` |
| Admin/marketing broadcast | promo | `promotion` | `promotions` |
| Anything else (system message) | generic | `generic` | **ungated** (always in-app) |

---

## 2. `Notification` collection — paste-ready Mongoose

`backend/models/notificationModel.js`

```js
const mongoose = require('mongoose');

// Per-user, in-app notification. Standalone collection (NOT embedded on the user)
// for three reasons consistent with returnModel's rationale:
//   1. Unbounded growth — a user accrues notifications forever; embedding an
//      ever-growing array on the User doc would march toward the 16MB ceiling and
//      bloat every user read. A collection scales horizontally instead.
//   2. Independent lifecycle — notifications are created by order/return/promo
//      flows, read independently, and auto-expire (TTL). Different write owners
//      than the User doc.
//   3. Query shape — "my feed newest-first" + "my unread count" are first-class
//      indexed reads that want their own collection + indexes.
const notificationSchema = new mongoose.Schema({
    user: {
        type: mongoose.Schema.ObjectId,
        ref: 'User',
        required: true,
        // No `index: true` here — the compound { user, createdAt } and the
        // partial unread index below both lead with `user`, so a standalone
        // single-field user index would be redundant (the compound is a prefix).
    },
    type: {
        type: String,
        required: true,
        enum: [
            'order_placed',
            'order_shipped',
            'order_delivered',
            'order_cancelled',
            'return_update',
            'promotion',
            'generic',
        ],
    },
    title: {
        type: String,
        required: [true, 'Notification title is required'],
        trim: true,
        maxlength: 120,
    },
    message: {
        type: String,
        required: [true, 'Notification message is required'],
        trim: true,
        maxlength: 500,
    },
    // Optional in-app deep link, e.g. '/order/<id>' or '/returns/<id>'.
    // Relative app path only — never an absolute/external URL (XSS/open-redirect
    // guard belongs in the controller that sets it; schema keeps it a plain string).
    link: {
        type: String,
        trim: true,
        maxlength: 300,
        default: null,
    },
    read: {
        type: Boolean,
        default: false,
    },
    // Set exactly when `read` flips false -> true. null while unread.
    readAt: {
        type: Date,
        default: null,
    },
    // Small, OPTIONAL denormalized bag of ids for client deep-linking / dedupe.
    // Intentionally loose (Mixed) and bounded by convention to a few scalar ids
    // (e.g. { orderId, returnId }). Do NOT grow this into an embedded document or
    // an array — that reintroduces the unbounded-growth problem at the field level.
    meta: {
        orderId: { type: mongoose.Schema.ObjectId, ref: 'Order', default: null },
        returnId: { type: mongoose.Schema.ObjectId, ref: 'Return', default: null },
    },
    createdAt: {
        type: Date,
        default: Date.now,
    },
});

// Q1 — "list my notifications, newest first" (paginated feed). Equality on user
// + descending sort served by a single compound index (same shape as
// orderModel's { user: 1, createdAt: -1 }).
notificationSchema.index({ user: 1, createdAt: -1 });

// Q2/Q4 — unread badge count + "mark all read". PARTIAL index over ONLY unread
// docs. See returnModel for the partialFilterExpression precedent. This is the
// hot path (runs on every page load / poll), so it gets a dedicated index — but
// because it only indexes read:false docs it stays tiny and SELF-PRUNES: marking
// a notification read removes its key from this index. countDocuments({ user,
// read:false }) becomes an index-only count over a handful of keys.
notificationSchema.index(
    { user: 1 },
    { partialFilterExpression: { read: false } }
);

// Q6 — retention sweep. TTL index auto-deletes documents 90 days after creation.
// expireAfterSeconds = 90 * 24 * 60 * 60 = 7776000. See retention note below.
notificationSchema.index(
    { createdAt: 1 },
    { expireAfterSeconds: 7776000 }
);

// Public JSON shape: `id` instead of `_id`, drop `__v`, flatten meta ids to
// strings. The repo has no existing serialize() convention (controllers ship raw
// docs), so this method is introduced here and SHOULD be the only shape sent to
// the client for notifications.
notificationSchema.methods.serialize = function () {
    return {
        id: this._id.toString(),
        type: this.type,
        title: this.title,
        message: this.message,
        link: this.link,
        read: this.read,
        readAt: this.readAt,
        meta: {
            orderId: this.meta?.orderId ? this.meta.orderId.toString() : null,
            returnId: this.meta?.returnId ? this.meta.returnId.toString() : null,
        },
        createdAt: this.createdAt,
    };
};

module.exports = mongoose.model('Notification', notificationSchema);
```

### Index decision — why the partial unread index over `{ user: 1, read: 1 }`

Both can answer Q2 as an index-only count, so the choice is about **index size on an unbounded, ever-growing collection**:

- `{ user: 1, read: 1 }` (compound, non-partial) indexes **every** notification, read and unread, forever. On a collection that only grows, this index grows in lockstep — and the vast majority of its entries are `read:true` rows that Q2/Q4 never look at.
- `{ user: 1 }` partial on `read:false` indexes **only unread** docs. A user's unread set is small (typically single digits) and **shrinks as they read**, because flipping `read:true` deletes the key from the partial index. The index stays tiny and hot in cache.

Recommendation: **partial index**. It serves Q2 (badge count) and Q4 (mark-all-read scan) with a far smaller footprint, which matters precisely because the feed collection is the one unbounded-growth structure in this feature.

> Trade-off noted: the partial index does NOT help any "list my READ notifications" query. We don't have one (the feed lists all, newest-first, via the `{ user, createdAt }` index), so there is no loss.

### Retention — TTL vs. capped/manual, and the recommendation

Notifications grow without bound (one of the three reasons this is a separate collection). Options:

- **TTL index (recommended for this demo):** `{ createdAt: 1 }, expireAfterSeconds: 7776000` (90 days). Mongo's background TTL monitor deletes expired docs automatically — zero application code, zero cron, the collection stays bounded on its own.
  - Trade-offs to document: (a) deletion is a **background sweep** (runs ~every 60s), so docs linger briefly past 90 days — fine for an in-app feed. (b) Notifications **silently disappear** after 90 days; this is acceptable because the feed is a convenience surface, not a system of record (orders/returns remain the source of truth). (c) TTL fires off `createdAt` regardless of read state — an unread 91-day-old notification is also deleted. Acceptable here; if "never delete unread" were required we'd switch to a partial TTL, but that adds complexity this demo doesn't need.
- Per-user hard cap (keep newest N, trim on insert): bounds storage too but needs an extra delete-on-write in every trigger path and an extra query. More moving parts, more write amplification.

**Recommendation: ship the TTL index at 90 days.** It is the lowest-maintenance way to keep an unbounded collection bounded for a demo, and it composes cleanly with the two query indexes above (separate single-field index, no conflict).

### Integrity / atomicity notes (things Mongo won't enforce for you)

- **Notification creation is best-effort, not part of the order/return transaction.** The order-ship path already opens a transaction (`orderController` stock decrement). Do **not** enlist notification inserts in that transaction — a notification write failing must never roll back a shipment. Create notifications **after** the business write commits; a lost notification is cosmetic, a rolled-back order is not.
- **No referential FK enforcement** on `user` / `meta.orderId` / `meta.returnId` — Mongo won't cascade. If an order is deleted, stale `meta.orderId` may dangle; the client must tolerate a dead `link`. TTL keeps the blast radius small.
- **Mark-as-read must be ownership-scoped:** update filter is `{ _id, user: req.user._id }`, never `{ _id }` alone, so one user can't mutate another's notification. Set `read:true` and `readAt: Date.now()` in the same `$set`.
- **No hot-document write contention:** because notifications are individual documents (not an array on the User), concurrent inserts for the same user never contend on one doc. This is a direct payoff of the reference-over-embed choice.

---

## 3. `notificationPreferences` — embedded on User (additive)

Lives on the User doc (`backend/models/userModel.js`), alongside `addresses` / `savedUpi` / `savedCards`. Embedded — not a separate collection — because preferences are: bounded (a fixed handful of booleans), read together with the user on auth/profile, and have the same lifecycle as the user. Classic embed case.

### Sub-schema (define above `userSchema`, next to the other sub-schemas)

```js
// Notification channel preferences. Embedded on the User: bounded, read with the
// user, same lifecycle. One toggle pair per category.
//
// CHANNEL REALITY: this app has NO email sender. `inApp` is the ONLY channel that
// does anything — it gates whether a Notification document is created for that
// category. `email` is STORED-BUT-INERT: persisted so the UI can show the toggle
// and so a future email integration needs no migration, but nothing reads it to
// send mail today. This is intentional; documented so no one wires it to a sender
// expecting delivery.
const channelPrefSchema = new mongoose.Schema({
    inApp: { type: Boolean, default: true },   // ACTIVE: gates Notification creation
    email: { type: Boolean, default: false },  // INERT: stored, never actioned (no sender)
}, { _id: false });

const notificationPreferencesSchema = new mongoose.Schema({
    // Order lifecycle: order_placed / shipped / delivered / cancelled.
    orderUpdates: { type: channelPrefSchema, default: () => ({}) },
    // Marketing / promo broadcasts.
    promotions:   { type: channelPrefSchema, default: () => ({}) },
    // Return + refund lifecycle.
    returns:      { type: channelPrefSchema, default: () => ({}) },
}, { _id: false });
```

### Field added to `userSchema` (additive, place near `addresses`)

```js
    // F5 — per-user notification channel prefs. Optional + fully defaulted, so
    // EVERY existing user doc (which lacks this field) reads back as all-inApp-on,
    // email-off. No migration/backfill required. `default: () => ({})` forces
    // Mongoose to materialize the subdocument and apply each nested default when a
    // doc missing the field is loaded — so reads of legacy users are safe without
    // a save. See "default behavior for documents lacking the field" below.
    notificationPreferences: {
        type: notificationPreferencesSchema,
        default: () => ({}),
    },
```

### Default behavior for documents lacking the field (no migration)

Resolved-on-load defaults for an **existing** user whose stored doc has no `notificationPreferences` key:

| Path | Resolved value | Channel status |
|---|---|---|
| `orderUpdates.inApp` | `true` | active — order notifications ARE created |
| `orderUpdates.email` | `false` | inert |
| `promotions.inApp` | `true` | active — promos ARE created |
| `promotions.email` | `false` | inert |
| `returns.inApp` | `true` | active — return notifications ARE created |
| `returns.email` | `false` | inert |

Why this needs no migration: the parent path `notificationPreferences` has `default: () => ({})` and each leaf has its own default. When Mongoose hydrates a legacy user document, the absent parent is instantiated from `{}` and every nested boolean falls to its default. So `user.notificationPreferences.orderUpdates.inApp === true` even for users created before this feature, **without** rewriting their document. The field is optional + fully defaulted, so it is safe to deploy additively — confirmed no backfill, no data migration.

> Note: use `default: () => ({})` (a factory), not `default: {}`. A shared object literal default risks the same reference being aliased across documents; the factory returns a fresh object per doc. This matches Mongoose best practice for subdocument defaults.

### How the trigger path consumes preferences (gating rule)

At each trigger (table in §1), before inserting a Notification:

```
category = categoryFor(type)            // order_* -> orderUpdates, return_update -> returns, promotion -> promotions
if (type === 'generic') createNotification()   // ungated: system messages always in-app
else if (user.notificationPreferences[category].inApp) createNotification()
// email flag: read for UI display only; NEVER branched on to send mail (no sender)
```

`generic` is intentionally **ungated** — it is the escape hatch for must-see system messages and has no preference category.

### Preferences public shape (serialize)

For `/me` and the preferences screen, expose a flat, channel-honest shape. No `_id` (sub-schemas use `_id: false`), so this is mostly pass-through; provide it as a helper on the user controller (or a method) for consistency:

```js
function serializeNotificationPreferences(prefs) {
    const p = prefs || {};
    const cat = (c) => ({
        inApp: c?.inApp ?? true,    // mirror schema defaults for any partial doc
        email: c?.email ?? false,
    });
    return {
        orderUpdates: cat(p.orderUpdates),
        promotions:   cat(p.promotions),
        returns:      cat(p.returns),
    };
}
```

The `?? true / ?? false` mirrors the schema defaults so even a hand-edited or partially-populated doc serializes to the documented baseline.

---

## 4. Index creation list (for the eventual migration — out of scope to run here)

On `notifications`:
```
db.notifications.createIndex({ user: 1, createdAt: -1 })
db.notifications.createIndex({ user: 1 }, { partialFilterExpression: { read: false } })
db.notifications.createIndex({ createdAt: 1 }, { expireAfterSeconds: 7776000 })
```
On `users`: none. `notificationPreferences` is never queried by — it is read as part of the already-fetched user document. An index on it would be waste (no query selects users by preference).

---

## 5. Remediation / build checklist (prioritized)

1. **(High)** Create `backend/models/notificationModel.js` exactly as §2, including all three indexes. The partial unread index and the TTL index are the two that prevent this unbounded collection from degrading.
2. **(High)** Add `notificationPreferences` (+ two sub-schemas) to `userModel.js` as §3. Verify on a legacy user that `notificationPreferences.orderUpdates.inApp` reads `true` without a save.
3. **(High)** Gate notification creation on `inApp` per category; keep `generic` ungated. Create notifications **after** the order/return write commits — never inside the ship transaction.
4. **(Medium)** Scope mark-as-read/mark-all-read updates by `{ user }`, set `readAt` alongside `read`.
5. **(Medium)** Badge endpoint uses `countDocuments({ user, read:false })` so it rides the partial index (index-only count); do not load docs just to count.
6. **(Low)** Document in code that `email` flags are inert (no sender) so no one wires them to a delivery path expecting mail to go out.
7. **(Low)** Client must tolerate dead `link` / stale `meta` ids (no FK cascade; TTL bounds staleness to 90 days).
```
