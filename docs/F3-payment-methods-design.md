# F3 — COD + Payment Method Expansion (Design + Implementer Contract)

Lead: payment-integration-engineer
Stack: Express CJS + Mongoose 6
Status: design / audit only (no live keys, no real money)

## Goal & guardrails

Add Cash-on-Delivery as a first-class payment method without breaking the
existing Paytm prepaid path, and lay a minimal method abstraction for future
online methods. Money paths stay **server-authoritative**, **exactly-once**,
and **auditable**.

Non-negotiables carried over from F1/F2 that this design must not regress:

- Amounts/line prices/total are recomputed server-side in `newOrder`. The
  client only ever chooses `product + quantity`. COD changes **nothing** here —
  COD must not become a back door for a client-supplied amount.
- Idempotency is keyed on the unique `paymentInfo.id` index plus the app-level
  pre-check. COD must remain protected by that same index.
- Coupon redeem + `Order.create` stay inside the F2 transaction. COD slots into
  that transaction; it does not open a second write path.

---

## 1. Order model changes

### 1.1 What COD breaks in the current schema

Today every order is prepaid, so the schema hard-requires gateway-shaped data:

- `paymentInfo.id` `required: true` — fine, COD will synthesize one (see §5).
- `paymentInfo.status` `required: true` — fine, COD supplies `"COD-Pending"`.
- `paidAt` `required: true` — **this is the blocker.** COD has no gateway
  settlement at order time, so there is no honest `paidAt` to record. We make it
  conditionally required.

### 1.2 Schema diff (`backend/models/orderModel.js`)

Add `paymentMethod` and make `paidAt` conditional. Backward-compatible because:
existing docs are all prepaid and already carry a `paidAt`; the `default`
keeps old/test payloads that omit `paymentMethod` valid (they were Paytm).

```diff
     paymentInfo: {
         id: {
             type: String,
             required: true
         },
         status: {
             type: String,
             required: true
         },
     },
+    // 'PAYTM' = prepaid via gateway txn; 'COD' = pay at delivery, no gateway txn.
+    // default 'PAYTM' keeps every pre-F3 order and existing test payload valid.
+    paymentMethod: {
+        type: String,
+        required: true,
+        enum: ['PAYTM', 'COD'],
+        default: 'PAYTM',
+    },
     paidAt: {
         type: Date,
-        required: true
+        // Prepaid orders settle at creation, so paidAt is mandatory.
+        // COD has no payment at order time -> paidAt stays null until the
+        // order is delivered and cash is collected (set in updateOrder, §3).
+        required: function () {
+            return this.paymentMethod !== 'COD';
+        },
     },
```

No index changes. The existing
`orderSchema.index({ "paymentInfo.id": 1 }, { unique: true })` continues to be
the idempotency backstop and now also protects COD (see §5).

### 1.3 `paymentInfo.status` value scheme

A single, audit-readable status namespace per method:

| paymentMethod | status at create   | status after settle | when settle happens                 |
|---------------|--------------------|---------------------|-------------------------------------|
| PAYTM         | gateway status (e.g. `TXN_SUCCESS`) | unchanged | already settled at create           |
| COD           | `COD-Pending`      | `COD-Paid`          | admin marks order `Delivered` (§3)  |

This keeps prepaid status passthrough exactly as today and gives COD a clean
two-state lifecycle that mirrors `requires_payment` → `succeeded` without
inventing a gateway.

### 1.4 A note on the conditional validator and `validateBeforeSave: false`

`updateOrder` already saves with `validateBeforeSave: false`. That is what lets
us flip a COD order to `COD-Paid`/`paidAt` at delivery without the
conditional-required validator complaining mid-lifecycle. `newOrder` uses
`Order.create`, which **does** validate — so the validator only ever guards the
create path, which is exactly where we want it. No existing test that constructs
a prepaid order (with `paidAt`) is affected.

---

## 2. `newOrder` changes (`backend/controllers/orderController.js`)

### 2.1 Accept the method and branch the payment identity

`newOrder` keeps one code path for price recomputation, coupon, transaction,
email, and realtime. The only branch is **how `paymentInfo` is derived**:

- `PAYTM` (default): behavior **unchanged**. Client supplies
  `paymentInfo {id, status}` from the verified Paytm callback; `paidAt` set to
  `Date.now()` as today.
- `COD`: server derives `paymentInfo = { id: 'COD_' + <clientKey>, status:
  'COD-Pending' }`, and **does not set `paidAt`**.

### 2.2 Request body contract

```jsonc
// Prepaid (unchanged)
{ "shippingInfo": {...}, "orderItems": [...], "couponCode": "SAVE10",
  "paymentMethod": "PAYTM",            // optional; absence => PAYTM
  "paymentInfo": { "id": "<gateway txn id>", "status": "TXN_SUCCESS" } }

// COD
{ "shippingInfo": {...}, "orderItems": [...], "couponCode": "SAVE10",
  "paymentMethod": "COD",
  "paymentInfo": { "id": "<client idempotency uuid>" } } // status ignored/forced
```

For COD the server **ignores any client-sent `status`** and **forces**
`COD-Pending`. The client-sent `id` is treated only as an idempotency key and is
namespaced under the `COD_` prefix (see §5). The client can never set a COD
order to a paid status.

### 2.3 Exact placement in the existing flow

The current ordering is: validate items → require `paymentInfo.id` → idempotency
pre-check → recompute `subtotal`/`verifiedItems` → open session → (coupon
redeem + `Order.create`) → email/realtime.

Insert as follows:

1. **Normalize method up front** (right after destructuring the body):

   ```js
   const paymentMethod = (req.body.paymentMethod || 'PAYTM').toUpperCase();
   if (!['PAYTM', 'COD'].includes(paymentMethod)) {
       return next(new ErrorHandler("Invalid payment method", 400));
   }
   ```

2. **Build `paymentInfo` per method** (replace the current
   `if (!paymentInfo || !paymentInfo.id)` block):

   ```js
   let paymentInfo;
   if (paymentMethod === 'COD') {
       const key = req.body.paymentInfo && req.body.paymentInfo.id;
       // client-supplied idempotency key; required so retries dedupe (see §5)
       if (!key || !/^[0-9a-fA-F-]{8,}$/.test(String(key))) {
           return next(new ErrorHandler("A client idempotency key is required for COD", 400));
       }
       paymentInfo = { id: `COD_${key}`, status: 'COD-Pending' };
   } else {
       paymentInfo = req.body.paymentInfo;
       if (!paymentInfo || !paymentInfo.id) {
           return next(new ErrorHandler("Payment information is required", 400));
       }
   }
   ```

3. **Idempotency pre-check** stays exactly as is (`Order.findOne({ "paymentInfo.id": paymentInfo.id })`) — now covers `COD_*` ids too.

4. **Price recompute** unchanged.

5. **COD eligibility — amount cap — inside the transaction, just before
   `Order.create`**, so it tests the *discounted* `totalPrice` the customer will
   actually owe at the door. Throwing here aborts the txn and rolls back any
   coupon redemption cleanly:

   ```js
   const totalPrice = subtotal - discountAmount;
   if (paymentMethod === 'COD') {
       const cap = Number(process.env.COD_MAX_AMOUNT || 50000);
       if (totalPrice > cap) {
           throw new ErrorHandler(`COD is not available for orders above ${cap}`, 400);
       }
       // optional pincode allowlist (see below)
   }
   ```

6. **`Order.create` payload** — set `paymentMethod`, and gate `paidAt`:

   ```diff
        const created = await Order.create([{
            shippingInfo,
            orderItems: verifiedItems,
            paymentInfo,
            totalPrice: subtotal - discountAmount,
            couponCode,
            discountAmount,
   -        paidAt: Date.now(),
   +        paymentMethod,
   +        paidAt: paymentMethod === 'COD' ? undefined : Date.now(),
            user: req.user._id,
        }], { session });
   ```

Everything after the commit (email, `publishAdminOrderEvent('order:new')`,
`201`) is unchanged and fires for COD too — a COD order is a real placed order.

### 2.4 COD eligibility rules

- **Amount cap (required):** `COD_MAX_AMOUNT` env (default 50000). Checked
  against the discounted total inside the transaction (step 5). Returns `400`.
- **Pincode allowlist (optional, off by default):** if
  `COD_ALLOWED_PINCODES` is set (comma-separated), reject when
  `shippingInfo.pincode` is not in the set. Validate up front (cheap, no DB):

  ```js
  if (paymentMethod === 'COD' && process.env.COD_ALLOWED_PINCODES) {
      const allow = new Set(process.env.COD_ALLOWED_PINCODES.split(',').map(s => s.trim()));
      if (!allow.has(String(shippingInfo.pincode))) {
          return next(new ErrorHandler("COD is not available for this pincode", 400));
      }
  }
  ```

All ineligibility is a clear `400` with a human message. The server is the
authority; any frontend pre-check (§4) is advisory only.

---

## 3. COD reconcile on delivery (`updateOrder`)

When an admin transitions an order to `Delivered`, a COD order's cash is now
collected, so settle it. Prepaid orders are untouched.

### 3.1 Change (in the `Delivered` branch of `updateOrder`)

```diff
     } else {
         order.orderStatus = req.body.status;
         if (req.body.status === "Delivered") {
             order.deliveredAt = Date.now();
+            // COD settles at the door: record cash collection now. No-op for
+            // prepaid orders, which already have paidAt + a gateway status.
+            if (order.paymentMethod === 'COD' && order.paymentInfo.status !== 'COD-Paid') {
+                order.paymentInfo.status = 'COD-Paid';
+                order.paidAt = Date.now();
+            }
         }
         await order.save({ validateBeforeSave: false });
     }
```

### 3.2 Why this stays idempotent and safe

- `updateOrder` already guards at the top: `if (order.orderStatus ===
  "Delivered") return 400 "Already Delivered"`. So the Delivered branch cannot
  execute twice for the same order — `COD-Paid`/`paidAt` are written exactly
  once. The inner `!== 'COD-Paid'` check is a cheap belt-and-braces.
- `validateBeforeSave: false` is already in use here, so flipping status/paidAt
  mid-lifecycle never trips the conditional-required validator.
- Prepaid orders: `paymentMethod !== 'COD'`, so the block is skipped — their
  `paidAt` (set at create) and gateway status are preserved.
- Reuses the existing single `order.save` and the existing post-save realtime
  emits (`publishOrderUpdate`, `publishAdminOrderEvent('order:updated')`). No new
  write path, no new transaction needed (single-document update).

> Note: the `Shipped` branch (which decrements stock in a transaction) is
> untouched — COD and prepaid ship identically, and stock semantics are
> unchanged.

---

## 4. API / contract surface (recommend: minimal)

**Recommendation: do NOT add a payment-methods or eligibility endpoint as a
hard requirement. COD is a `newOrder` body field.** Rationale:

- The authoritative gate is `newOrder`, which already returns a clear `400` for
  every ineligibility reason (method invalid, over cap, bad pincode). A separate
  endpoint would duplicate that logic and create a second place to keep in sync
  — and it can never be authoritative anyway (cart/coupon can change between
  pre-check and submit).
- The set of methods is static and tiny (`PAYTM`, `COD`); the frontend can
  render both without a server round trip.

**Optional, UX-only (not required for correctness):** if the team wants to grey
out the COD button before submit, add a single read-only endpoint:

```
GET /api/v1/payment/cod-eligibility?pincode=...&amount=...
-> { eligible: bool, reason?: string, maxAmount: number }
```

It must be explicitly documented as advisory; `newOrder` remains the real gate.
Ship the minimal surface first (no endpoint); add this only if UX demands it.

No change to `paymentRoute.js` or `orderRoute.js` for the minimal path —
`/order/new` already accepts the new body fields.

---

## 5. Idempotency & audit for COD

### 5.1 The problem

Prepaid dedupes naturally: the gateway txn id is globally unique and the
`paymentInfo.id` unique index rejects a double-submit. COD has **no gateway id**.
If the server minted a fresh `uuid` per request, a user double-tap or a network
retry would create **two** COD orders — a duplicate-order bug (the COD analog of
a double charge).

### 5.2 Decision: client-supplied idempotency key, server-namespaced

- The **client generates one stable idempotency key per checkout attempt** (a
  `uuid`) and sends it as `paymentInfo.id`. It must be generated **once** when
  the user lands on the Payment page / picks COD and persisted for that attempt
  (component state + `sessionStorage`), so that a retry of the *same* checkout
  reuses the *same* key.
- The **server namespaces it**: `paymentInfo.id = 'COD_' + clientKey`. This (a)
  makes COD vs gateway orders trivially distinguishable in audits/queries, and
  (b) guarantees a COD key can never collide with a real gateway txn id.
- The existing app-level pre-check (`Order.findOne`) plus the **unique index**
  on `paymentInfo.id` then make a retry idempotent: the second submit with the
  same key resolves to the existing order (`400 "Order Already Placed"`), and if
  it races past the pre-check, the unique index rejects the insert and the F2
  transaction rolls back the coupon redemption with it. Same guarantee prepaid
  already enjoys.

**Rejected alternative — server-side content dedup** (hash of user+cart within a
time window): fragile (legitimately re-buying the same cart looks like a dup;
cart edits defeat it; window tuning is guesswork). The client-key approach is
deterministic and matches how Stripe-style idempotency keys work. Use it.

### 5.3 Audit properties

- Every order has an explicit `paymentMethod`, so revenue can be split
  prepaid vs COD without inference.
- COD lifecycle is fully reconstructable: `createdAt` (placed, `COD-Pending`,
  `paidAt` null) → `deliveredAt`/`paidAt` (`COD-Pending` → `COD-Paid`).
- `paidAt` is null exactly while cash is uncollected — so "COD outstanding"
  is a clean query: `{ paymentMethod: 'COD', paymentInfo.status: 'COD-Pending' }`.
- The `COD_` id prefix makes gateway-vs-cash unambiguous even from the id alone.

---

## 6. Implementer contract — exact files & changes

| File | Function / location | Change |
|------|--------------------|--------|
| `backend/models/orderModel.js` | schema | Add `paymentMethod` enum `['PAYTM','COD']` default `'PAYTM'`; make `paidAt` `required` a function returning `this.paymentMethod !== 'COD'`. (§1.2) |
| `backend/controllers/orderController.js` | `newOrder` | Normalize `paymentMethod`; build `paymentInfo` per method (`COD_`+clientKey, `COD-Pending`, no `paidAt`); COD eligibility (amount cap inside txn against discounted total, optional pincode up front); add `paymentMethod` to `Order.create`, gate `paidAt`. (§2) |
| `backend/controllers/orderController.js` | `updateOrder` | In the `Delivered` branch, if `paymentMethod === 'COD'` and not already `COD-Paid`, set `paymentInfo.status='COD-Paid'` and `paidAt=Date.now()`. (§3) |
| `backend/config/config.env.example` | — | Add `COD_MAX_AMOUNT=50000` and (optional) `COD_ALLOWED_PINCODES=` with comments. |
| `backend/routes/*` | — | **No change** for the minimal path. (Optional cod-eligibility GET only if UX wants it, §4.) |

### 6.1 `config.env.example` additions

```env
# Cash-on-Delivery (F3). Max order total (discounted) eligible for COD.
COD_MAX_AMOUNT=50000
# Optional comma-separated pincode allowlist for COD. Blank = COD allowed everywhere (subject to the amount cap).
COD_ALLOWED_PINCODES=
```

### 6.2 What the FRONTEND must send / do

- **Payment page:** render a **"Cash on Delivery"** button alongside the
  existing Paytm flow. Selecting COD **skips Paytm entirely** — no
  `/payment/process`, no gateway redirect.
- **Idempotency key:** on entering the Payment page (or when COD is selected),
  generate one `uuid`, persist it in `sessionStorage` for that checkout attempt,
  and reuse it on retries. Send it as `paymentInfo.id`.
- **COD order call:** `POST /api/v1/order/new` with
  `{ shippingInfo, orderItems, couponCode?, paymentMethod: 'COD',
  paymentInfo: { id: <the persisted uuid> } }`. No amount, no status (server
  forces both). On success go to the order-success page; on `400` show the
  returned eligibility message (over cap / bad pincode).
- **Paytm path:** unchanged. Continue sending `paymentInfo {id, status}` from
  the verified callback; `paymentMethod` may be omitted (defaults to `PAYTM`) or
  sent explicitly.

### 6.3 Test guidance (don't break existing suite)

- Existing prepaid tests omit `paymentMethod` and send `paidAt`-producing flow →
  still valid via the `default: 'PAYTM'` and unchanged prepaid branch.
- New tests: (a) COD create sets `COD-Pending`, `paidAt` null, id prefixed
  `COD_`; (b) duplicate COD submit with same key → `400 "Order Already Placed"`;
  (c) COD over `COD_MAX_AMOUNT` → `400`; (d) deliver a COD order → `COD-Paid`
  + `paidAt` set; (e) deliver a prepaid order → status/paidAt unchanged.
```
