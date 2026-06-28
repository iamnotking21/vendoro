# F4 — Returns / Cancellations / Refunds (RMA) — Service-Layer Design

Owner: backend-engineer (LEAD)
Status: design (implementation is Part 2, out of scope unless requested)
Stack: Express CJS, Mongoose 6, MongoDB (replica set required — transactions are already in use in `updateOrder`/`newOrder`).

This document is the implementer contract for customer-initiated **Cancellation** (pre-ship)
and **Return** (post-delivery, windowed), tracked through to a server-computed,
idempotent **Refund**, with transactional, reversible stock changes.

---

## 0. Grounding facts (verified against the repo)

- `orderModel.js`: `orderStatus` is a free-form `String` (default `"Processing"`), **no `enum`** today. Timestamps `shippedAt`, `deliveredAt` exist. Coupon snapshot fields `couponCode` / `discountAmount` exist. `totalPrice` is already net of discount (`subtotal - discountAmount`).
- `orderController.updateOrder` (admin): stock is decremented **at SHIP** via `updateStock(id, qty, session)` — an atomic conditional `$inc` guarded by `{ stock: { $gte: quantity } }`. The status change + all line decrements run inside `session.withTransaction`. Stock is **never** touched at order create (`newOrder`) or at deliver.
- Realtime: `publishOrderUpdate(orderId, payload)` (per-order tracker) and `publishAdminOrderEvent(event, data)` (dashboard) are emitted **post-commit**. Reuse both.
- Ownership pattern: `getSingleOrderDetails` does `order.user._id === req.user._id || req.user.role === 'admin'`, and returns 404 (not 403) to non-owners to avoid leaking existence.
- **Error envelope reality check**: the live error middleware emits `{ success: false, message }`. The fleet-standard `{ error: { code, message, details } }` is **not** what this codebase produces. This design conforms to the **actual** repo shape to avoid drift. If the fleet envelope is mandated, that is a separate cross-cutting refactor of `middlewares/error.js` affecting every endpoint — flagged, not silently introduced here.
- F3 (parallel): adds a `paymentMethod` field + COD statuses. This design **must not hard-depend** on F3 having landed; it detects prepaid vs COD defensively (see §4).

---

## 1. Lifecycle state machine

### 1.1 States (extended `orderStatus` enum)

Existing: `Processing`, `Shipped`, `Delivered`.
F4 adds: `Cancelled`, `Return-Requested`, `Returned`.

`Refunded` is **NOT** an `orderStatus`. Refund is tracked **separately** on the `Return`
record (and via a `refund` sub-doc on the order — see §4) because:
- A cancellation also produces a refund but never passes through `Return-Requested`.
- Refund lifecycle (intent → processing → succeeded → failed/retry) is orthogonal to fulfillment state and must not collapse into a single fulfillment string. Conflating them makes "Returned but refund failed" unrepresentable.

So fulfillment state and money state are two independent axes.

### 1.2 Transition diagram

```
                         ┌──────────────────────────────────────┐
                         │              Processing               │
                         │      (created, stock NOT yet held)    │
                         └───────┬───────────────────┬──────────┘
              admin: ship        │                   │   user/admin: cancel
            (decrements stock)   │                   │   (guard: still Processing)
                                 ▼                   ▼
                         ┌──────────────┐    ┌──────────────┐
                         │   Shipped    │    │  Cancelled   │ (terminal)
                         │ (stock held) │    │ refund if prepaid; no stock change
                         └──────┬───────┘    └──────────────┘
            admin: deliver      │
                                ▼
                         ┌──────────────┐
                         │  Delivered   │
                         │ (stock held) │
                         └──────┬───────┘
        user: return           │  (guard: within RETURN_WINDOW_DAYS of deliveredAt)
        (opens Return RMA)     ▼
                         ┌────────────────────┐
                         │  Return-Requested  │
                         └───┬────────────┬───┘
         admin: reject       │            │   admin: approve
         (RMA → Rejected)    │            │   (restores stock + issues refund)
                             ▼            ▼
                      ┌────────────┐  ┌──────────────┐
                      │ Delivered  │  │   Returned   │ (terminal)
                      │ (reverts)  │  │ stock restored; refund issued
                      └────────────┘  └──────────────┘
```

### 1.3 Allowed transitions + who triggers

| From | To | Trigger | Guard | Stock effect | Refund effect |
|------|----|---------|-------|--------------|---------------|
| Processing | Shipped | admin | (existing) | decrement (existing) | — |
| Shipped | Delivered | admin | (existing) | none | — |
| Processing | Cancelled | **user (owner)** or admin | status === `Processing` (pre-ship) | **NONE** (never decremented) | prepaid → refund intent; COD → none |
| Delivered | Return-Requested | **user (owner)** | status === `Delivered` AND `now - deliveredAt ≤ RETURN_WINDOW_DAYS` AND no open/approved Return exists | none yet | none yet |
| Return-Requested | Returned | admin (approve) | a `Return` in `Requested` state exists | **restore** (atomic `$inc` add-back) | issue refund |
| Return-Requested | Delivered | admin (reject) | a `Return` in `Requested` state exists | none | none |

Disallowed (must 400/409): cancel after Shipped/Delivered; return on anything other
than Delivered; return outside the window; second return request while one is open;
any transition out of a terminal state (`Cancelled`, `Returned`).

`RETURN_WINDOW_DAYS` is an env/config constant (default **7**). Centralize in
`backend/config/constants.js` (or inline const) so it is not magic-numbered across
controller and any UI-facing "is returnable" check.

---

## 2. Stock semantics — CRITICAL

The single source of truth: **stock is decremented at SHIP, restored only on an
APPROVED RETURN. Nothing else moves stock.**

### 2.1 Rules

1. **Pre-ship CANCEL → DO NOT restore stock.** The order is `Processing`, which by
   definition means `updateStock` has not run for it. Restoring here would `$inc`
   stock that was never decremented → **phantom stock / oversell**. Cancel only flips
   status and (if prepaid) opens a refund. No `Product` write at all.

2. **Approved RETURN → DO restore stock**, exactly once, inside a transaction, using
   the mirror of `updateStock`:

   ```js
   // mirror of updateStock — unconditional add-back. No $gte guard needed:
   // we are increasing stock, which can never go negative.
   async function restoreStock(id, quantity, session) {
       await Product.updateOne(
           { _id: id },
           { $inc: { stock: quantity } },
           { session }
       );
   }
   ```
   Add this beside `updateStock` in `orderController.js` and reuse from the return
   approval handler.

3. **Reject RETURN → no stock movement.** Goods stay with the customer; order reverts
   to `Delivered`.

### 2.2 Why we never double-restore or restore phantom stock

The decision is driven **purely by fulfillment state at the moment of the action**, and
each state is only reachable through a path with a known stock history:

- `Cancelled` is only reachable from `Processing` → stock was provably never decremented → restore = 0. There is no code path that cancels a `Shipped`/`Delivered` order, so there is no path where cancel could need to restore.
- `Returned` is only reachable from `Delivered` (← `Shipped`) → stock was provably decremented exactly once → restore exactly once.
- Double-restore is prevented by the **terminal-state guard + the Return record's status guard**: approval only fires when the `Return` is in `Requested` state, and the transaction flips it to `Approved`/`Returned` in the same commit. A retried/concurrent approve finds the Return no longer in `Requested` and is rejected before any `$inc`. This is the same "guard inside the transaction" discipline `updateStock` already uses for decrement.

### 2.3 Transactional boundary for return approval

One `session.withTransaction` must atomically cover **all** of:
1. `restoreStock(item.product, item.quantity, session)` for every returned line.
2. `Return.status = Approved` (+ `refundAmount`, `processedAt`, `processedBy`).
3. `Order.orderStatus = Returned`.
4. Refund record write (intent) — see §4.

Either all of it commits or none. A partial apply here is exactly the
"data corruption waiting to happen" we must prevent: stock back but order still
`Return-Requested`, or order `Returned` but no refund recorded. Realtime emits and the
gateway-refund call happen **after** commit (§4.3).

---

## 3. RMA entity — separate `Return` collection (recommended)

**Decision: a separate `Return` collection** referencing order + user, not fields buried
on the order.

Justification:
- An order can, over time, have multiple return attempts (request → rejected → re-request) and partial-line returns later; a 1:N child models that cleanly without mutating arrays on the order.
- The RMA has its own lifecycle, reviewer, reason, and refund linkage — embedding it bloats the hot `Order` document that is read on every `myOrders`/dashboard query.
- Admin "returns queue" (`GET /admin/returns`) is a first-class list with its own filters/pagination/index; a collection indexes and paginates naturally.
- Auditability: the Return is the immutable audit record of who requested/approved, when, for how much.

We keep a **thin pointer** on the order (`activeReturn` + a `refund` summary sub-doc, §4)
purely to make ownership/guard checks and the customer order view cheap without a join.

### 3.1 Mongoose schema — `backend/models/returnModel.js`

```js
const mongoose = require('mongoose');

const returnSchema = new mongoose.Schema({
    order: {
        type: mongoose.Schema.ObjectId,
        ref: "Order",
        required: true,
    },
    user: {
        type: mongoose.Schema.ObjectId,
        ref: "User",
        required: true,
    },
    // Snapshot of the lines being returned. Defaults to the full order at request
    // time. Snapshotted (not just product refs) so the RMA stays correct if the
    // product is later edited/deleted — same rationale as the order's item snapshot.
    items: [
        {
            product: { type: mongoose.Schema.ObjectId, ref: "Product", required: true },
            name:     { type: String, required: true },
            price:    { type: Number, required: true },   // unit price paid (pre-coupon line price)
            quantity: { type: Number, required: true, min: 1 },
            image:    { type: String },
        },
    ],
    reason: {
        type: String,
        required: true,
        trim: true,
        maxlength: 1000,
    },
    status: {
        type: String,
        enum: ["Requested", "Approved", "Rejected"],
        default: "Requested",
        required: true,
    },
    // Server-computed at approval time (§4). Stored on the RMA as the authoritative
    // amount that was/should be refunded for THIS return.
    refundAmount: {
        type: Number,
        default: 0,
        min: 0,
    },
    refund: {
        status: {
            type: String,
            enum: ["None", "Pending", "Succeeded", "Failed"],
            default: "None",
        },
        method: { type: String },          // "PREPAID" | "COD" (resolved at approval)
        gatewayRefundId: { type: String }, // set by issueRefund stub / real gateway
        processedAt: { type: Date },
    },
    processedBy: {                          // admin who approved/rejected
        type: mongoose.Schema.ObjectId,
        ref: "User",
    },
    adminNote: { type: String, trim: true, maxlength: 1000 },
    requestedAt: { type: Date, default: Date.now },
    processedAt: { type: Date },
}, { timestamps: true });

// Admin returns queue: filter by status, newest first.
returnSchema.index({ status: 1, createdAt: -1 });
// "Does this order already have an open/decided return?" guard + customer lookup.
returnSchema.index({ order: 1 });
// Partial unique index: at most ONE open (Requested) return per order. DB-level
// backstop against double-submit racing past the app-level guard.
returnSchema.index(
    { order: 1 },
    { unique: true, partialFilterExpression: { status: "Requested" } }
);
returnSchema.index({ user: 1, createdAt: -1 });

module.exports = mongoose.model("Return", returnSchema);
```

The partial unique index is the same defense-in-depth philosophy as the order's unique
`paymentInfo.id` index: the app checks first, the DB enforces as a backstop under
concurrency.

---

## 4. Refund — server-computed, auditable, idempotent

### 4.1 Amount computation (SERVER-SIDE, never client)

`totalPrice` on the order is already **net of the coupon** (`subtotal - discountAmount`).
That is the actual money the customer paid. Refund logic:

- **Full cancel / full return** (default — all lines): `refundAmount = order.totalPrice`. This automatically "respects" the coupon because the discount is already baked into `totalPrice`. No re-derivation, no double-counting the discount.
- **Partial return** (subset of lines — future-proofing; the v1 endpoint returns the full order): refund the **discount-proportional share** so a coupon's benefit is honored per line:

  ```
  grossSubtotal   = Σ(line.price * line.quantity) over ALL order lines
  returnedGross   = Σ(line.price * line.quantity) over RETURNED lines
  refundAmount    = round2( order.totalPrice * (returnedGross / grossSubtotal) )
  ```
  i.e. refund the same fraction of what-was-actually-paid as the fraction of gross being returned. Compute in integer paise if money precision matters; at minimum `round2`.

The client may propose *which lines* to return; the server **always** computes the
amount. Reject any client-supplied amount field — ignore it entirely.

### 4.2 Idempotency — no double refund

Three layers:
1. **State guard**: refund is only issued in the `Return-Requested → Returned` transition (or `Processing → Cancelled` for prepaid), both of which move out of a guarded source state inside the transaction. Re-running finds the state already advanced and aborts before any money logic.
2. **Refund-status guard**: `issueRefund` is only called when `refund.status === "None"`. On success it flips to `Pending`/`Succeeded`. A retry sees a non-`None` status and no-ops.
3. **Idempotency key** passed to the gateway hook = the `Return._id` (or `order._id` for cancellations). The real Paytm integration must send this so the gateway dedupes server-side too.

### 4.3 Gateway hook abstraction (integration point)

Create `backend/services/refundService.js`:

```js
// Side effect (money movement) — isolated behind one seam, called AFTER the DB
// transaction commits. Records intent; the real Paytm refund API is OUT OF SCOPE.
//
// @param {Object} ctx - { orderId, returnId, amount, method, paymentRef, idempotencyKey }
// @returns {Promise<{ status, gatewayRefundId }>}
async function issueRefund(ctx) {
    const { method, amount, idempotencyKey } = ctx;

    if (method === "COD") {
        // No gateway, no money to move back online. Mark settled for audit.
        // (Operationally a COD refund is a manual bank transfer / wallet credit;
        //  here we only record that no online reversal is required.)
        return { status: "Succeeded", gatewayRefundId: `cod-${idempotencyKey}` };
    }

    // ===================== PAYTM REFUND INTEGRATION POINT =====================
    // TODO(payment-engineer / F3): call Paytm Refund API here with:
    //   - the original txnId/orderId from the Payment record (paymentModel)
    //   - amount, idempotencyKey
    // Until wired, record INTENT only and let an admin/cron reconcile.
    // Do NOT block the request on the gateway; persist Pending and return.
    // =========================================================================
    return { status: "Pending", gatewayRefundId: null };
}

module.exports = { issueRefund };
```

- **Prepaid**: returns `Pending` (intent recorded) until the real API lands. The `Return.refund` sub-doc captures the audit trail.
- **COD**: no online reversal; marked `Succeeded` with a synthetic id for auditability. Actual cash/wallet credit is an ops action.

**Prepaid vs COD detection** (F3-defensive): resolve method as
`order.paymentMethod === "COD" ? "COD" : "PREPAID"`. If `paymentMethod` is absent
(F3 not yet merged), default to `"PREPAID"` (the order has `paymentInfo`, so it was an
online payment under the current flow). Centralize this in one helper so F3's final
field name is changed in exactly one place.

### 4.4 Order-side refund summary (thin pointer)

Add to `orderModel.js` so the customer order view and guards don't need to join:

```js
refund: {
    status:       { type: String, enum: ["None","Pending","Succeeded","Failed"], default: "None" },
    amount:       { type: Number, default: 0, min: 0 },
    refundedAt:   { type: Date },
},
activeReturn: { type: mongoose.Schema.ObjectId, ref: "Return", default: null },
```

This is a denormalized mirror of the authoritative `Return.refund`; the `Return` record
remains the source of truth and audit log.

---

## 5. Endpoints

All conform to the existing response convention: success `{ success: true, ... }`,
errors flow through `next(new ErrorHandler(message, status))` → `{ success: false, message }`.

### 5.1 Customer — Cancel (pre-ship)

```
PUT /api/v1/order/:id/cancel
Auth: isAuthenticatedUser  (owner-or-admin check in handler)
Body: { reason?: string }            // optional, stored for audit
```

Handler flow:
1. Load order. 404 if missing **or** requester is not owner and not admin (mirror `getSingleOrderDetails`, return 404 to avoid leaking existence).
2. Guard: `orderStatus === "Processing"`, else `400` "Order can no longer be cancelled".
3. Resolve refund method + amount (`amount = totalPrice`).
4. **Transaction**: set `orderStatus = "Cancelled"`, set `order.refund = { status: prepaid?"Pending":"None initial", amount }`. (No stock write — §2.1.) Persist.
5. Post-commit: if prepaid, call `issueRefund` → patch `order.refund.status` + `refundedAt` (own short write or `findByIdAndUpdate`). Emit `publishOrderUpdate(id, { orderStatus, ... })` and `publishAdminOrderEvent('order:updated', { orderId, orderStatus })`.

Response: `200 { success: true, order }` (or `{ success: true, refund: {...} }`).

Note: cancel has no line-stock transaction strictly required (no `Product` write), but
keep the status write atomic with the refund-summary write. A single document save
suffices here — no multi-document transaction needed for cancel. Spell this out for the
implementer: **cancel = single-document update; return-approve = multi-document
transaction.**

### 5.2 Customer — Request return (post-delivery)

```
POST /api/v1/order/:id/return
Auth: isAuthenticatedUser  (owner-only; admins don't file returns for users)
Body: { reason: string (required, 1..1000), items?: [{ product, quantity }] }
```

Handler flow:
1. Load order. 404 if missing or not owner.
2. Guards (all 400/409 on fail):
   - `orderStatus === "Delivered"`.
   - `deliveredAt` set AND `Date.now() - deliveredAt ≤ RETURN_WINDOW_DAYS * 86400000`, else "Return window has expired".
   - No existing `Return` for this order in `Requested` status (app check; partial unique index backstops).
3. Build `items` snapshot: default to the full `order.orderItems`; if `items` provided, validate each `product` exists on the order and `quantity ≤` ordered quantity.
4. **Transaction** (two docs): `Return.create([{...}], { session })` with `status:"Requested"`, and set `order.orderStatus = "Return-Requested"`, `order.activeReturn = return._id`. Either both or neither (prevents an order marked requested with no RMA, or an orphan RMA).
5. Post-commit: `publishOrderUpdate` + `publishAdminOrderEvent('return:requested', { orderId, returnId })`. (Add this event name; the dashboard refetches.)

Response: `201 { success: true, return }`.

No refund is computed or issued here — only on admin approval.

### 5.3 Admin — List returns

```
GET /api/v1/admin/returns?status=Requested&page=1
Auth: isAuthenticatedUser, authorizeRoles("admin")
```

- Served by the `{ status: 1, createdAt: -1 }` index. Filter by `status` (default: all or `Requested`-first).
- Paginate (the orders list is unpaginated by design, but the returns queue should paginate — flag for query-optimizer if volume grows). Populate `order` (id, totalPrice, orderStatus) and `user` (name, email) lightly.

Response: `200 { success: true, returns, count }`.

### 5.4 Admin — Decide return (approve / reject)

```
PUT /api/v1/admin/return/:id
Auth: isAuthenticatedUser, authorizeRoles("admin")
Body: { action: "approve" | "reject", adminNote?: string }
```

Handler flow:
1. Load `Return` by id (+ its order). 404 if missing.
2. Guard: `return.status === "Requested"`, else `409` "Return already processed" (idempotency — blocks double-approve).
3. **action === "reject"**: **Transaction**: `Return.status = "Rejected"`, `processedBy`, `processedAt`, `adminNote`; `order.orderStatus = "Delivered"` (revert), `order.activeReturn = null`. No stock, no refund. Commit. Post-commit emits.
4. **action === "approve"**: compute `refundAmount` server-side (§4.1) and resolve method. **Transaction** atomically:
   - `restoreStock(item.product, item.quantity, session)` for every `return.items` line (§2.1).
   - `return.status = "Approved"`, `refundAmount`, `refund.status = method==="COD" ? "Pending" : "Pending"`, `processedBy`, `processedAt`.
   - `order.orderStatus = "Returned"`, `order.refund = { status:"Pending", amount: refundAmount }`, `order.activeReturn` kept (points to the completed RMA).
   - Commit (all-or-nothing — §2.3).
   - **Post-commit**: `issueRefund({ returnId, orderId, amount, method, idempotencyKey: returnId })`; patch `return.refund` + `order.refund` with result (`Succeeded`/`Pending`/`Failed`, `gatewayRefundId`, `processedAt`). Emit `publishOrderUpdate(orderId, { orderStatus:"Returned", ... })` and `publishAdminOrderEvent('return:resolved', { orderId, returnId, action })`.

Response: `200 { success: true, return }`.

### 5.5 Transaction boundary summary

| Endpoint | Multi-doc txn? | What's atomic | Side effects (post-commit) |
|----------|----------------|---------------|----------------------------|
| `PUT /order/:id/cancel` | No (single-doc save) | order status + refund summary | prepaid `issueRefund`, emits |
| `POST /order/:id/return` | Yes | `Return.create` + order status/activeReturn | emits |
| `GET /admin/returns` | n/a (read) | — | — |
| `PUT /admin/return/:id` reject | Yes | Return status + order revert | emits |
| `PUT /admin/return/:id` approve | Yes | restoreStock(all lines) + Return status/amount + order status/refund | `issueRefund`, emits |

---

## 6. Implementer contract

### CREATE
- `backend/models/returnModel.js` — schema in §3.1.
- `backend/services/refundService.js` — `issueRefund` hook in §4.3 (the Paytm integration seam).
- `backend/controllers/returnController.js` — `requestReturn`, `getAllReturns`, `processReturn`. Export `restoreStock` or duplicate the mirror; cleanest is to move both `updateStock` and `restoreStock` into a small `backend/services/stockService.js` and import from both controllers (flag this minor refactor — keeps the atomic-stock pattern in one place).
- `backend/routes/returnRoute.js` — routes in §5, mounted under `/api/v1`.

Decision: **fold `cancelOrder` into `orderController.js`** (it operates on the order
and reuses `restoreStock`/emit plumbing already there); put **return** logic in a
dedicated `returnController.js` (it owns the `Return` collection). This keeps the order
controller from absorbing the whole RMA surface while keeping cancel next to the order
lifecycle it mutates.

### MODIFY
- `backend/models/orderModel.js`:
  - Add `enum` to `orderStatus`: `["Processing","Shipped","Delivered","Cancelled","Return-Requested","Returned"]` (+ any F3 COD statuses — coordinate with F3 to merge enums, don't clobber).
  - Add `refund` sub-doc + `activeReturn` (§4.4).
- `backend/controllers/orderController.js`:
  - Add `exports.cancelOrder` (§5.1).
  - Add `restoreStock` next to `updateStock` (or import from `stockService`).
  - Defensive note: `updateOrder` already rejects re-deliver; ensure it also won't move a `Cancelled`/`Returned`/`Return-Requested` order to `Shipped` — add those to its guard so admin can't ship a cancelled order. (Currently it only blocks `Delivered`.) **This is a required guard hardening, not optional.**
- `backend/routes/orderRoute.js`: add `router.route('/order/:id/cancel').put(isAuthenticatedUser, cancelOrder)`. (Owner check is in the handler, like the other order routes.)
- `backend/app.js`: `const returns = require('./routes/returnRoute'); app.use('/api/v1', returns);`
- `backend/config/config.env.example`: add `RETURN_WINDOW_DAYS=7`.

### Reuse (do not reinvent)
- `updateStock`'s atomic guarded-`$inc` pattern → mirror it for `restoreStock` (§2.1).
- `session.withTransaction` lifecycle (`startSession`/`try`/`finally endSession`) exactly as in `updateOrder`/`newOrder`.
- `publishOrderUpdate` + `publishAdminOrderEvent` for all status emits, **post-commit only**.
- Ownership/404 pattern from `getSingleOrderDetails`.

---

## 7. Handoffs / synchronization points

- **api-architect**: confirm endpoint paths, the `action` enum on `PUT /admin/return/:id`, pagination shape on `GET /admin/returns`, and whether the org's `{ error: { code, message, details } }` envelope must be adopted (this repo currently emits `{ success, message }` — adopting it is a global middleware change, out of F4 scope but flagged).
- **database-architect**: review `returnModel` indexes, the **partial unique index** on `{ order, status:"Requested" }`, and the order-side `refund`/`activeReturn` denormalization.
- **auth-engineer**: confirm owner-or-admin for cancel, owner-only for return-request, admin-only for the two admin endpoints; confirm 404-not-403 leak policy is acceptable for return resources too.
- **F3 / payment-engineer**: own the real Paytm refund call behind `refundService.issueRefund`; agree on the `paymentMethod` field name and COD status names so the enum merge and prepaid/COD detection don't conflict.
- **test-engineer** — surfaces needing tests (branching / money / mutation):
  - Cancel guard (allowed only in `Processing`; rejected after Shipped/Delivered).
  - **Cancel does NOT restore stock** (assert `Product.stock` unchanged).
  - Return window boundary (just inside vs just outside `RETURN_WINDOW_DAYS`).
  - **Approve restores stock exactly once**; concurrent/double approve restores zero extra (idempotency via state + partial unique index).
  - Refund amount math: full refund == `totalPrice` with a coupon applied; partial = proportional share.
  - Reject reverts to `Delivered`, no stock/refund movement.
  - Transaction atomicity: forced failure mid-approve leaves stock, Return, order, and refund all unchanged.
- **query-optimizer**: `GET /admin/returns` pagination + the `{ status:1, createdAt:-1 }` index as the queue grows; populate fan-out on that list.

---

## 8. Decisions recap (the asks, answered)

- **State machine + guards**: §1. Cancel: user/admin, only from `Processing`. Return: owner, only from `Delivered` within `RETURN_WINDOW_DAYS` of `deliveredAt`. Approve/reject: admin. `Cancelled`/`Returned` terminal. `Refunded` tracked separately, not as `orderStatus`.
- **Stock restore rule + why cancel doesn't restore**: §2. Restore only on approved return (mirror `updateStock` with unconditional `$inc` add-back, inside a txn). Cancel never restores because `Processing` provably never decremented — restoring would create phantom stock and enable oversell. Double-restore prevented by terminal-state + Return-status guards inside the commit + partial unique index.
- **Return schema**: separate `Return` collection (§3.1), justified in §3, with a thin `refund`/`activeReturn` pointer on the order.
- **Endpoints + transaction boundaries**: §5, summarized in §5.5. Cancel = single-doc update; return-request, reject, and approve = multi-doc transactions; approve is the heavy one (restoreStock all lines + Return + order + refund, atomic). All side effects (email, gateway refund, realtime) post-commit.
