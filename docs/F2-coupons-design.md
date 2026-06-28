# F2 — Coupons / Offers: Database & Backend Design

Status: design + audit only. Does not mutate live data or create indexes against a running DB.
Stack: Mongoose 6 + MongoDB, Express (CJS), routes under `/api/v1`, responses `{ success, ... }`, errors via `ErrorHandler` + `error.js`.

---

## 0. Code reality check (verified against the repo)

Two statements in the feature brief were checked against the source and one is wrong — the design below is built on the verified behavior:

- `orderController.newOrder` **recomputes** `totalPrice` server-side from live `Product.price` (never trusts the client). VERIFIED — this is exactly where the discount must hook in.
- `newOrder` does **NOT** decrement stock and has **NO transaction**. Stock decrement happens later in `updateOrder` when `orderStatus` becomes `"Shipped"` (that is where the existing `session.withTransaction` lives). So introducing the coupon increment means introducing a transaction into `newOrder` for the first time.
- Idempotency in `newOrder` is enforced two ways: an app-level `Order.findOne({ "paymentInfo.id": ... })` pre-check, and a unique index `{ "paymentInfo.id": 1 }`. Both must stay intact and both interact with coupon counting (see §3).
- Money is plain integer rupees (no cents). All discount math rounds to integers.
- Cart subtotal is computed server-side in `cartController.hydrate()` from live product prices — the coupon preview endpoint must reuse that, not a client number.

---

## 1. Coupon schema

### Embed vs. separate collection — decision: SEPARATE collection.

Justification (access-pattern driven, not relational instinct):

- A coupon has an **independent lifecycle** from any order or user. It is created/edited/deactivated by admins on its own cadence and is read by every checkout, not owned by one document.
- It is **many-to-many**: one coupon applies across many orders/users; one user redeems many coupons. Embedding it anywhere (order, user, cart) would duplicate it N times and make "deactivate this coupon" or "has the global limit been hit" a fan-out scan instead of a single-document write/read.
- `usedCount` is a **hot counter** that must be incremented atomically and globally. That demands a single canonical document — impossible if the coupon is embedded copies.
- The order stores only a **denormalized snapshot** of what was applied (`couponCode` + `discountAmount`), so historical orders stay correct even if the coupon is later edited or deleted. That is the correct embed: a small, bounded, read-together snapshot. The coupon *rules* are referenced.

### `backend/models/couponModel.js`

```js
const mongoose = require('mongoose');

const couponSchema = new mongoose.Schema({
    code: {
        type: String,
        required: [true, 'Coupon code is required'],
        unique: true,
        uppercase: true,
        trim: true,
        minlength: 3,
        maxlength: 30,
    },
    description: {
        type: String,
        trim: true,
        maxlength: 200,
        default: '',
    },
    discountType: {
        type: String,
        required: true,
        enum: ['percentage', 'flat'],
    },
    // For 'percentage': 1..100 (a percent). For 'flat': integer rupees (> 0).
    discountValue: {
        type: Number,
        required: true,
        min: 1,
        validate: {
            validator: function (v) {
                if (this.discountType === 'percentage') return v > 0 && v <= 100;
                return v > 0; // flat
            },
            message: 'percentage must be 1..100; flat must be > 0',
        },
    },
    // Minimum cart subtotal (rupees) required to use the coupon.
    minCartValue: {
        type: Number,
        default: 0,
        min: 0,
    },
    // Caps the rupee discount for 'percentage' coupons. Ignored for 'flat'.
    // null/undefined = no cap.
    maxDiscountAmount: {
        type: Number,
        default: null,
        min: 0,
    },
    startsAt: {
        type: Date,
        default: Date.now,
    },
    expiresAt: {
        type: Date,
        required: true,
    },
    isActive: {
        type: Boolean,
        default: true,
    },
    // Total redemptions allowed across ALL users. null = unlimited.
    usageLimit: {
        type: Number,
        default: null,
        min: 1,
    },
    // Canonical global redemption counter. Incremented atomically at placement.
    usedCount: {
        type: Number,
        default: 0,
        min: 0,
    },
    // Redemptions allowed per user. null = unlimited. Default 1.
    perUserLimit: {
        type: Number,
        default: 1,
        min: 1,
    },
    createdBy: {
        type: mongoose.Schema.ObjectId,
        ref: 'User',
        required: true,
    },
    createdAt: {
        type: Date,
        default: Date.now,
    },
});

// --- Indexes (each justified by a query) ---

// Lookup-by-code is THE hot path: every apply/preview and every checkout does
// findOne({ code }). unique also enforces no duplicate codes at the DB layer.
// (Declared inline via `unique: true` on `code`; do NOT also declare it here or
//  Mongoose 6 warns about a duplicate index.)

// Admin "list coupons, soonest-expiring first" + lets a future TTL/cleanup job
// or "active now" filter use an index instead of a collection scan.
couponSchema.index({ expiresAt: 1 });

// Optional, only if an admin "active coupons" screen filters on it heavily:
// couponSchema.index({ isActive: 1, expiresAt: 1 });

module.exports = mongoose.model('Coupon', couponSchema);
```

### Why NOT a TTL index on `expiresAt`

A TTL index would **delete** expired coupons. We must keep them: historical orders reference the code, and admins need to see/reactivate past offers. Expiry is a *validation rule*, not a *deletion trigger*. Plain `{ expiresAt: 1 }` for query support only.

### Index ↔ query map

| Query | Filter / sort | Index used | Access path |
|---|---|---|---|
| apply/preview, checkout validate | `findOne({ code })` | unique `{ code: 1 }` | index seek (1 doc) |
| atomic redemption guard | `findOneAndUpdate({ _id, isActive, ...usedCount guard })` | `_id` | index seek (1 doc) |
| admin list | `find().sort({ expiresAt: 1 })` | `{ expiresAt: 1 }` | index scan, no in-memory sort |
| per-user count | `Order.countDocuments({ user, couponCode })` | see §3 | index seek — **needs new Order index** |

---

## 2. Validation rules — ordered checklist (the `validateCoupon` service)

The service runs these in this exact order and **stops at the first failure**, throwing an `ErrorHandler(message, status)`. It is called from both the preview endpoint and `newOrder`. It NEVER trusts a client-sent amount — `subtotal` is always the server-computed cart/order subtotal.

Input: `{ code, subtotal, userId, session? }`. Output on success: `{ coupon, discountAmount }`.

| # | Check | Failure message | Status | Justification |
|---|---|---|---|---|
| 1 | Coupon with this `code` exists | `"Coupon not found"` | **404** | A typo'd/non-existent code is a missing *resource*, distinct from a real coupon that fails a rule. The frontend can render "invalid code" vs. "doesn't qualify" differently. |
| 2 | `isActive === true` | `"This coupon is no longer available"` | 400 | Admin deactivated it; the resource exists but is disabled — a rule failure, not a 404. |
| 3 | `now >= startsAt` | `"This coupon is not yet active"` | 400 | Time-window rule failure. |
| 4 | `now <= expiresAt` | `"This coupon has expired"` | 400 | Time-window rule failure. |
| 5 | `subtotal >= minCartValue` | `` `Add ₹${minCartValue - subtotal} more to use this coupon` `` (or `` `Minimum cart value of ₹${minCartValue} required` `` if you prefer not to leak the delta) | 400 | Eligibility rule failure. Uses **server** subtotal. |
| 6 | Global limit: `usageLimit == null` OR `usedCount < usageLimit` | `"This coupon has reached its usage limit"` | 400 | Capacity rule failure. NOTE: this is a *pre-check for the preview path*; the binding enforcement is the atomic guard in §3. |
| 7 | Per-user limit: `perUserLimit == null` OR userRedemptions `< perUserLimit` | `"You have already used this coupon"` | 400 | Per-user capacity. Counting query defined below. |

All failures are **400 except #1 which is 404**. Rationale for the split: 404 means "this code does not name any coupon" (client should clear the field / show "invalid code"); 400 means "this coupon exists but your cart/account/timing doesn't qualify" (client should show the specific reason). This mirrors REST resource semantics and the repo's own pattern (`productController` returns 404 for unknown product id, 400 for business-rule violations).

### Per-user counting query (rule #7)

Count the user's prior **successfully placed** orders that carry this coupon:

```js
const userRedemptions = await Order.countDocuments(
    { user: userId, couponCode: coupon.code },
    session ? { session } : {}
);
if (coupon.perUserLimit != null && userRedemptions >= coupon.perUserLimit) {
    throw new ErrorHandler('You have already used this coupon', 400);
}
```

This requires a new compound index on `Order` (see §4): `{ user: 1, couponCode: 1 }`. Equality on both fields → pure index seek, count served from the index.

Counting by Order documents (not a separate ledger) is correct here because **an order is the single source of truth that a redemption happened** — it is created atomically with the discount and is never half-applied. A separate redemption ledger would add a second write that could diverge from the order.

### Discount computation (after all checks pass) — integer rupees

```js
let discount;
if (coupon.discountType === 'percentage') {
    discount = Math.round((subtotal * coupon.discountValue) / 100);
    if (coupon.maxDiscountAmount != null) {
        discount = Math.min(discount, coupon.maxDiscountAmount);
    }
} else { // 'flat'
    discount = coupon.discountValue;
}
// Never discount below zero or above the subtotal (a flat coupon larger than the
// cart, or rounding, must never produce a negative payable total).
discount = Math.max(0, Math.min(discount, subtotal));
return { coupon, discountAmount: discount };
```

Rounding: `Math.round` on the percentage so a 10% off ₹999 = ₹100 (not ₹99.9). Cap applied **after** rounding. Flat clamped to subtotal so `totalPrice` is always `>= 0`.

---

## 3. Per-user usage counting + race safety

### What must be exactly-once

`usedCount` (global counter) must increment exactly once per successfully placed order, and a coupon at its `usageLimit` must never be over-redeemed under concurrency.

### Recommended approach: atomic conditional `$inc` guard, inside a transaction with the order insert.

`newOrder` has no transaction today, so we add one. The transaction wraps: (a) the guarded global increment, (b) the per-user count, (c) the `Order.create`. Either all three commit or none do — so a failed order insert (e.g. the unique `paymentInfo.id` index firing on a double-submit) automatically rolls back the `$inc`. No orphaned increments, no manual compensation.

The global increment is the **atomic guard** — this is what actually prevents oversell, not the read-check in §2 #6:

```js
// Only matches (and therefore only increments) while capacity remains.
const updated = await Coupon.findOneAndUpdate(
    {
        _id: coupon._id,
        isActive: true,
        $or: [
            { usageLimit: null },
            { $expr: { $lt: ['$usedCount', '$usageLimit'] } },
        ],
    },
    { $inc: { usedCount: 1 } },
    { new: true, session }
);
if (!updated) {
    throw new ErrorHandler('This coupon has reached its usage limit', 400);
}
```

Because the filter and the `$inc` are a single atomic document operation, two concurrent checkouts on the last remaining redemption: one matches and increments, the other's filter no longer matches → it throws. No lost update, no oversell. This is the same pattern the repo already trusts for stock (`updateStock`: conditional `updateOne` with `$gte` guard).

### The per-user residual race (called out honestly)

The per-user check (§2 #7) is a `countDocuments` inside the transaction. MongoDB transactions use **snapshot isolation**, so a concurrent sibling transaction's not-yet-committed order is invisible to the count. Therefore two *simultaneous* checkouts by the **same user** on a `perUserLimit: 1` coupon could both pass the count and both commit — a one-over breach for a single double-submitting user.

Mitigations, in order of cost:

1. **Free, already present:** the unique `{ "paymentInfo.id": 1 }` index. A genuine double-submit reuses the same payment id, so the second `Order.create` throws a duplicate-key error and its whole transaction (including the `$inc`) rolls back. This catches the common real-world case (user double-clicks "Pay").
2. **If strict per-user enforcement is required** (distinct payments, same user, same coupon, racing): add a dedicated guard collection `CouponRedemption { coupon, user, order }` with a **unique partial index** that encodes the per-user cap, written inside the same transaction. This converts the per-user limit from a count-check into an atomic unique-index insert (same guarantee class as the global `$inc`). Documented as an optional hardening, not built by default — the count-in-transaction + payment-id uniqueness is sufficient for this app's scale and keeps the model to "count Order documents" as specified.

Decision: ship approach with atomic global `$inc` guard + count-in-transaction per-user + payment-id uniqueness. Note the residual race in code comments and the checklist.

---

## 4. Order model & `newOrder` integration

### `backend/models/orderModel.js` — add two fields + one index

```js
// ... inside orderSchema, alongside totalPrice ...
couponCode: {
    type: String,
    uppercase: true,
    trim: true,
    default: null,   // snapshot of the applied code; null = no coupon
},
discountAmount: {
    type: Number,
    default: 0,      // integer rupees actually discounted
    min: 0,
},
```

```js
// Per-user redemption counting (validateCoupon rule #7): equality on user +
// couponCode → index-only count, no collection scan.
orderSchema.index({ user: 1, couponCode: 1 });
```

`couponCode` + `discountAmount` are a **denormalized snapshot**: the order records exactly what was applied so history is immutable even if the coupon is later edited/deleted. `totalPrice` is stored already-discounted (consistent with how the dashboard sums `totalPrice`).

### Exact integration point in `newOrder`

Current flow (verified): build `productById` map → loop items recomputing `totalPrice` (this is the **subtotal**) → `Order.create({...totalPrice...})`.

There is currently **no shipping/tax** in the order model — `totalPrice` today equals the sum of line items. So `totalPrice = subtotal - discount`. (If shipping/tax are added later, apply discount to the merchandise subtotal, then add shipping/tax — noted for the implementer.)

Insert the coupon logic **after** the recompute loop completes (so `totalPrice` holds the verified subtotal) and **wrap the increment + create in a transaction**:

```js
// ... after the for-loop, totalPrice now holds the server-recomputed subtotal ...

const subtotal = totalPrice;          // rename for clarity
let couponCode = null;
let discountAmount = 0;

const session = await mongoose.startSession();
let order;
try {
    await session.withTransaction(async () => {
        if (req.body.couponCode) {
            // validateCoupon runs the §2 checklist (incl. per-user count) AND
            // performs the atomic guarded $inc (§3) inside this session.
            const result = await validateAndRedeemCoupon({
                code: req.body.couponCode,
                subtotal,
                userId: req.user._id,
                session,
            });
            couponCode = result.coupon.code;
            discountAmount = result.discountAmount;
        }

        order = await Order.create([{
            shippingInfo,
            orderItems: verifiedItems,
            paymentInfo,
            totalPrice: subtotal - discountAmount,   // discounted, never < 0
            couponCode,
            discountAmount,
            paidAt: Date.now(),
            user: req.user._id,
        }], { session });
        order = order[0];   // Model.create with a session takes/returns an array
    });
} finally {
    session.endSession();
}

// sendEmail + publishAdminOrderEvent stay AFTER the commit (a rollback must not
// send a confirmation or emit a phantom dashboard event) — mirrors the existing
// post-commit pattern in updateOrder.
```

Notes for the implementer:
- The app-level `Order.findOne({ "paymentInfo.id" })` idempotency pre-check stays **before** the transaction (cheap early-out). The unique index remains the in-transaction backstop; a duplicate insert aborts the txn and rolls back the `$inc` — idempotency intact, no double-count.
- `Model.create(..., { session })` requires the **array form** and returns an array; use `order[0]`.
- If `req.body.couponCode` is absent, behavior is identical to today (`discountAmount = 0`, `couponCode = null`). The transaction still wraps a single `Order.create`, which is harmless.
- `validateCoupon` (no redeem) is the read-only variant for the preview endpoint; `validateAndRedeemCoupon` additionally does the atomic `$inc`. Share the checklist; differ only in the increment step.

---

## 5. Implementer contract

### Files to CREATE

**`backend/models/couponModel.js`** — schema from §1.

**`backend/services/couponService.js`** — pure logic, throws `ErrorHandler`, no `req`/`res`:
```js
// Read-only: runs the §2 checklist + computes discount. No mutation.
// Returns { coupon, discountAmount }. Throws ErrorHandler on any failure.
async function validateCoupon({ code, subtotal, userId, session })

// validateCoupon + the atomic guarded $inc (§3). Must be called inside a session.
// Returns { coupon, discountAmount }. Throws on failure / capacity exhausted.
async function validateAndRedeemCoupon({ code, subtotal, userId, session })

module.exports = { validateCoupon, validateAndRedeemCoupon };
```

**`backend/controllers/couponController.js`** — all `asyncErrorHandler`-wrapped:
```js
// POST /api/v1/coupon/apply   body: { code }   (auth user)
// Loads the user's server cart, computes subtotal via the SAME hydrate() logic
// cartController uses (export/reuse it), runs validateCoupon (read-only), returns
// a preview. Never trusts a client subtotal.
exports.applyCoupon = asyncErrorHandler(async (req, res, next) => { ... })
//   -> { success: true, coupon: { code, discountType, discountValue },
//        subtotal, discountAmount, payable: subtotal - discountAmount }

// --- Admin CRUD (isAuthenticatedUser + authorizeRoles("admin")) ---
exports.createCoupon = asyncErrorHandler(...)   // POST /admin/coupon/new   sets createdBy = req.user._id
exports.getAllCoupons = asyncErrorHandler(...)  // GET  /admin/coupons      sort { expiresAt: 1 }
exports.updateCoupon = asyncErrorHandler(...)   // PUT  /admin/coupon/:id
exports.deleteCoupon = asyncErrorHandler(...)   // DELETE /admin/coupon/:id
```

**`backend/routes/couponRoute.js`** — mirrors `productRoute.js` style:
```js
router.route('/coupon/apply').post(isAuthenticatedUser, applyCoupon);
router.route('/admin/coupons').get(isAuthenticatedUser, authorizeRoles('admin'), getAllCoupons);
router.route('/admin/coupon/new').post(isAuthenticatedUser, authorizeRoles('admin'), createCoupon);
router.route('/admin/coupon/:id')
    .put(isAuthenticatedUser, authorizeRoles('admin'), updateCoupon)
    .delete(isAuthenticatedUser, authorizeRoles('admin'), deleteCoupon);
```

### Files to MODIFY

**`backend/models/orderModel.js`** — add `couponCode`, `discountAmount` fields + `{ user: 1, couponCode: 1 }` index (§4).

**`backend/controllers/orderController.js`** — `require('mongoose')` is already imported; add the transaction + `validateAndRedeemCoupon` call in `newOrder` (§4). Keep email/realtime emits post-commit.

**`backend/app.js`** — register the route alongside the others:
```js
const coupon = require('./routes/couponRoute');
app.use('/api/v1', coupon);
```

### Reuse note (avoid an N+1 / duplicate subtotal logic)

`applyCoupon` must compute the cart subtotal exactly like `cartController.hydrate()` (live product prices, single `$in` query). Export `hydrate` (or a thin `getCartSubtotal(userId)`) from `cartController` / a shared cart util and call it — do not reimplement subtotal math, and do not loop products one-by-one.

---

## Prioritized remediation / build checklist

1. **[correctness]** Create `couponModel.js` with unique `code` (uppercase/trim) + `{ expiresAt: 1 }` index. No TTL index.
2. **[correctness]** `couponService.validateCoupon` implementing the §2 ordered checklist with exact messages/statuses (404 only for unknown code).
3. **[concurrency]** `validateAndRedeemCoupon` using the atomic guarded `$inc` (§3) — this, not the read-check, is what prevents oversell.
4. **[concurrency]** Wrap `newOrder`'s coupon redeem + `Order.create` in `session.withTransaction` so a rolled-back order rolls back `usedCount`. Keep email/emit post-commit.
5. **[performance]** Add `{ user: 1, couponCode: 1 }` index on `Order` before shipping per-user counting, else it is a collection scan on every coupon checkout.
6. **[integrity]** Store `couponCode` + `discountAmount` snapshot on the order; compute `totalPrice = subtotal - discount`, clamped `>= 0`.
7. **[integrity]** Reuse server cart subtotal in `applyCoupon`; never trust a client amount.
8. **[hardening, optional]** If strict per-user enforcement under concurrent distinct payments is required, add the `CouponRedemption` unique-index guard (§3). Otherwise rely on count-in-transaction + the existing `paymentInfo.id` unique index.
9. **[ops]** Admin CRUD guarded by `authorizeRoles("admin")`; `createCoupon` stamps `createdBy = req.user._id`.
```
