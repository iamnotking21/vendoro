# F1 — Persistent Cart + Address Book: Data Model Design

Status: DESIGN (Stage 2/3). No live data is mutated by this doc.
Stack: Mongoose 6 + MongoDB. Conventions matched to existing models (plain
`mongoose.Schema`, explicit `createdAt: { type: Date, default: Date.now }`,
`mongoose.Schema.ObjectId` refs, `schema.index()` declarations).

---

## Stage 1 — Access patterns (what the app actually reads/writes)

Cart, save-for-later, and wishlist are currently **frontend-only** (localStorage +
Redux: `frontend/src/store.js` initialState, `frontend/src/actions/cartAction.js`).
There is no backend persistence today. F1 adds server persistence for **cart**,
**save-for-later**, and an **address book**. Wishlist is out of scope for F1.

| # | Operation | Filter | Sort | Notes |
|---|-----------|--------|------|-------|
| Q1 | Load my cart (page load, header badge) | `{ user }` | — | One doc. Must resolve live price/stock per item. |
| Q2 | Add item / change qty | `{ user }` then array upsert | — | Single-doc atomic update. |
| Q3 | Remove item | `{ user }` + `$pull` | — | Single-doc atomic. |
| Q4 | Empty cart (post-checkout) | `{ user }` | — | `$set items: []`. |
| Q5 | Move item cart <-> save-for-later | `{ user }` | — | Two single-doc updates. |
| Q6 | Merge guest cart on login | `{ user }` | — | Upsert + per-item reconcile. |
| Q7 | List my addresses | `{ _id: userId }` projection `addresses` | — | Embedded; no extra query. |
| Q8 | Add / edit / delete address | `{ _id: userId }` | — | Single-doc update. |
| Q9 | Set default address | `{ _id: userId }` | — | Single-doc; clear-then-set invariant. |
| Q10 | Checkout copies address into order | read User.addresses, write Order.shippingInfo | — | Shape must match `orderModel`. |

Every cart/address operation is scoped to **one user document** (cart doc or user
doc). This is the central fact that drives the model: all writes are single-document
and therefore **atomic without transactions**.

---

## 1. CART model

### Decision: one cart document per user, embedded items array, with snapshots

- **One doc per user** (`user` unique index). The whole cart is read together (Q1)
  and every mutation targets the same doc (Q2–Q6) — embedding the items array makes
  every cart operation a single-document atomic update. No `$lookup`, no N+1.
- **Embed the items, reference the product.** Items are read together with the cart
  and are bounded (small list, hard-capped — see risks). The product itself has an
  independent lifecycle (price/stock change constantly, admin edits/deletes), is
  large, and is shared across many carts — so the product is **referenced**, never
  embedded.
- **Snapshot name/price/image at add-time AND look up live on read.** Store both:
  - `priceAtAdd`, `nameAtAdd`, `imageAtAdd` — captured when the item is added.
  - On read (Q1) the service `populate`s the referenced product for **live** name,
    price, stock, and existence.

#### Why store a snapshot if we look up live anyway

The snapshot is not the display source of truth — the live product is. The snapshot
exists to:
1. **Detect drift.** Compare `priceAtAdd` vs live `product.price` to render the
   "price changed since you added this" banner Flipkart-style.
2. **Degrade gracefully when the product is gone.** If the product was deleted, the
   populated ref is `null`; the snapshot still lets the read path render the line
   item (name/image/old price) marked unavailable, instead of a blank row.
3. **Avoid a silent re-price.** The cart never quietly adopts a new price; price
   movement is surfaced, and checkout re-reads live price (see below).

The snapshot is **display/diff metadata only**. It is never trusted for money math
at checkout.

#### Read-path contract (Q1)

For each item, after `populate('items.product')`:

| Live product state | Read path returns |
|--------------------|-------------------|
| Exists, `stock >= quantity` | `available: true`, live price, `priceChanged = (priceAtAdd !== product.price)` |
| Exists, `0 < stock < quantity` | `available: true`, `stockLimited: true`, `maxAvailable: stock` (UI clamps qty) |
| Exists, `stock === 0` | `available: false`, reason `out_of_stock` (kept in cart, not checkout-able) |
| `product === null` (deleted) | `available: false`, reason `removed`; render from snapshot |

The read path **does not delete or mutate** items on read. Unavailable items remain
in the cart and are simply excluded from the checkout-eligible subtotal. Pruning is a
user/checkout action, not a side effect of a GET (keeps Q1 a pure read).

#### Schema — `backend/models/cartModel.js`

```js
const mongoose = require('mongoose');

const MAX_QTY_PER_ITEM = 10;   // per-line quantity cap
const MAX_CART_ITEMS = 50;     // bounds the embedded array (16MB / hot-doc guard)

const cartItemSchema = new mongoose.Schema({
    product: {
        type: mongoose.Schema.ObjectId,
        ref: "Product",
        required: true,
    },
    quantity: {
        type: Number,
        required: true,
        default: 1,
        min: [1, "Quantity cannot be less than 1"],
        max: [MAX_QTY_PER_ITEM, `Quantity cannot exceed ${MAX_QTY_PER_ITEM}`],
    },
    // Add-time snapshot — drift detection + graceful render when product is gone.
    // NOT used for checkout money math; live product is re-read at checkout.
    nameAtAdd: {
        type: String,
        required: true,
    },
    priceAtAdd: {
        type: Number,
        required: true,
    },
    imageAtAdd: {
        type: String,
        required: true,
    },
    addedAt: {
        type: Date,
        default: Date.now,
    },
}, { _id: false });

const savedItemSchema = new mongoose.Schema({
    product: {
        type: mongoose.Schema.ObjectId,
        ref: "Product",
        required: true,
    },
    nameAtAdd: {
        type: String,
        required: true,
    },
    priceAtAdd: {
        type: Number,
        required: true,
    },
    imageAtAdd: {
        type: String,
        required: true,
    },
    savedAt: {
        type: Date,
        default: Date.now,
    },
}, { _id: false });

const cartSchema = new mongoose.Schema({
    user: {
        type: mongoose.Schema.ObjectId,
        ref: "User",
        required: true,
        unique: true,
    },
    items: {
        type: [cartItemSchema],
        validate: [
            (val) => val.length <= MAX_CART_ITEMS,
            `Cart cannot exceed ${MAX_CART_ITEMS} items`,
        ],
        default: [],
    },
    // Save-for-later shares this document (see section 3).
    savedForLater: {
        type: [savedItemSchema],
        validate: [
            (val) => val.length <= MAX_CART_ITEMS,
            `Saved list cannot exceed ${MAX_CART_ITEMS} items`,
        ],
        default: [],
    },
    createdAt: {
        type: Date,
        default: Date.now,
    },
    updatedAt: {
        type: Date,
        default: Date.now,
    },
});

// Q1–Q6: every cart op is keyed by user. Unique = one cart per user + serves the lookup.
cartSchema.index({ user: 1 }, { unique: true });

module.exports = mongoose.model("Cart", cartSchema);
```

Notes:
- `cartItemSchema` uses `_id: false` — the `product` ref is the natural item key
  (mirrors the frontend reducer which dedupes on `el.product === item.product`).
  De-dup is enforced in the service layer (find-then-$set or arrayFilters), not by a
  sub-array unique index (MongoDB does not support unique constraints within an array).
- `seller`/`cuttedPrice` from the guest item are **not** persisted — they are derived
  live from the product on read; only fields needed for drift/fallback are snapshotted.

---

## 2. ADDRESS BOOK

### Decision: embed `addresses[]` as a subdocument array on the User document

- The address list is **small and bounded** (cap 10), read together with the user,
  and has the **same lifecycle** as the user. There is no query that fetches an
  address independent of its owner. -> embed, do not create an `Address` collection.
- A separate collection would add a `$lookup`/second round-trip on every checkout
  and profile load to serve zero independent access pattern. Rejected.
- **Field shape reuses `orderModel.shippingInfo` exactly** so checkout copies an
  address straight into `Order.shippingInfo` with no mapping:
  `address:String`, `city:String`, `state:String`, `country:String`,
  `pincode:Number`, `phoneNo:Number` (all required), matching
  `backend/models/orderModel.js` lines 4–29.

#### `isDefault` invariant: exactly one default

MongoDB will not enforce "exactly one `isDefault: true`" for you. The **service layer**
owns it via a clear-then-set single-document update:

- On **add**: if it is the first address, force `isDefault: true`. Otherwise honor the
  caller; if caller sets `isDefault: true`, clear the flag on all others in the same
  update.
- On **set-default (Q9)**: in one `updateOne`, set every element's `isDefault` to
  `false`, then set the target element's to `true` (use positional/arrayFilters within
  the single user doc — atomic, no transaction needed).
- On **delete**: if the removed address was the default and others remain, promote one
  (e.g. the newest) to default in the same update.

Because all addresses live in one document, every one of these is a single-document
atomic write — the invariant can never be observed half-applied.

#### Schema — address subschema added to `backend/models/userModel.js`

```js
// Reuses orderModel.shippingInfo field shape EXACTLY so checkout can copy
// an address directly into Order.shippingInfo.
const MAX_ADDRESSES = 10;

const addressSchema = new mongoose.Schema({
    address: {
        type: String,
        required: true,
    },
    city: {
        type: String,
        required: true,
    },
    state: {
        type: String,
        required: true,
    },
    country: {
        type: String,
        required: true,
    },
    pincode: {
        type: Number,
        required: true,
    },
    phoneNo: {
        type: Number,
        required: true,
    },
    isDefault: {
        type: Boolean,
        default: false,
    },
});
// addressSchema keeps its own _id so the API can target an address by id for
// edit/delete/set-default (Q8/Q9).
```

Add to the existing `userSchema` object (no other field changes):

```js
    addresses: {
        type: [addressSchema],
        validate: [
            (val) => val.length <= MAX_ADDRESSES,
            `Cannot save more than ${MAX_ADDRESSES} addresses`,
        ],
        default: [],
    },
```

No new index: addresses are always reached via the user's `_id` (Q7), which is already
the primary key.

---

## 3. SAVE-FOR-LATER

### Decision: same document as the cart (`savedForLater[]` on the Cart doc)

- Save-for-later is conceptually "the other bucket of the cart" — items move
  cart <-> saved (Q5) constantly and both are shown on the same cart page (one read).
- Keeping both arrays in the **one cart document** makes a move a single-document
  atomic update (`$pull` from one array, `$push` to the other in the same op) — no
  cross-document consistency problem, no transaction. This is the simplest correct
  design.
- Saved items carry **no quantity** (matches Flipkart behavior — quantity is chosen
  when moved back to cart) and a lighter snapshot. Same `MAX_CART_ITEMS` cap applies
  so the combined doc stays well under any size concern.

Both arrays capped at 50 keeps the cart document tiny (well under 16MB) even in the
worst case.

---

## 4. MERGE-ON-LOGIN (data-level contract)

When an anonymous user with a localStorage cart logs in, the guest cart
(`frontend/src/store.js` -> `cart.cartItems`, each item shaped
`{ product, name, price, image, stock, quantity, ... }`) is sent to the server and
reconciled into the user's server cart. The API/service executes; this is the rule it
must implement.

Let `S` = server cart items, `G` = guest items. For each guest item `g`:

1. **Resolve** `g.product` against the live Product. If the product does not exist or
   live `stock === 0`, **drop** `g` (do not merge unavailable items).
2. **Match** by `product` id against `S`.
3. **Sum on match:** `newQty = serverItem.quantity + g.quantity`.
   **New on no match:** `newQty = g.quantity`, and snapshot
   `nameAtAdd/priceAtAdd/imageAtAdd` from the **live product** (not from guest-supplied
   values — never trust client price/name).
4. **Clamp** `newQty = min(newQty, liveStock, MAX_QTY_PER_ITEM)`.
5. **Capacity:** if adding a *new* product would exceed `MAX_CART_ITEMS`, stop adding
   new lines (existing-line quantity merges still apply); surface a "cart full" notice.
6. **Snapshots on existing lines are left as-is** (server snapshot wins) — merge only
   changes quantity for matched lines. Price drift is surfaced separately on read (Q1).
7. After merge, the client clears its localStorage cart so the server cart is the
   single source of truth.

Properties: **commutative-enough and idempotent in effect** — replaying the same guest
payload after a successful merge yields no further change beyond re-clamping (because
the guest cart was cleared, and clamping is a ceiling). The merge is one
single-document update on the cart doc.

`savedForLater` merge (if a guest saved-list exists): union by `product`, drop
duplicates already present in `S.items` or `S.savedForLater`, clamp to
`MAX_CART_ITEMS`. No quantities to sum.

---

## 5. MIGRATION / BACKFILL

**No backfill required. Lazy-create on first write.**

- Existing users have no cart doc and no `addresses` array. `addresses` defaults to
  `[]` via the schema default the moment the user doc is next loaded/saved — existing
  documents simply read as `[]` for the missing field (Mongoose applies the default on
  read for array paths), so no migration is needed.
- The cart document is created on demand: the cart service uses
  `findOneAndUpdate({ user }, { ...op }, { upsert: true, new: true, setDefaultsOnInsert: true })`
  so the first add-to-cart / first merge-on-login creates the doc. Reads (Q1) for a
  user with no cart return an empty cart (treat "no doc" as "empty cart").
- This keeps the rollout zero-downtime and reversible: dropping F1 leaves only empty
  `addresses` arrays and an unused `carts` collection.

---

## 6. Index list (creation summary)

| Collection | Index | Type | Serves | Rationale |
|------------|-------|------|--------|-----------|
| `carts` | `{ user: 1 }` | unique | Q1–Q6 | One cart per user; the only access key. Unique enforces the 1:1 invariant at the DB layer and backs every cart lookup. |
| `users` | `addresses` | none | Q7–Q9 | Embedded; reached via `_id` (existing PK). No new index needed. |
| `users` | `{ email: 1 }` unique | existing | — | Unchanged. |

No index is added without a query, and every cart query above is served by the unique
`user` index (equality lookup -> single document; no collection scan, no sort needed
since each user reads exactly one doc).

---

## Stage 3 — Integrity & performance audit

**Integrity (things MongoDB will NOT enforce — service layer owns these):**
- One-default-address invariant (section 1, clear-then-set in a single update).
- One cart per user — backed by the unique `user` index as a DB-level backstop.
- No duplicate `product` within `items` / `savedForLater` — enforced by the service
  (find-then-set / arrayFilters); MongoDB cannot do array-element uniqueness.
- Referential consistency cart->product: not enforced by the DB. Handled at read time
  by tolerating `populate` -> `null` (deleted product) via the snapshot fallback.
- **Atomicity:** every cart and address operation is a single-document update, so no
  multi-document transaction is required anywhere in F1. The only cross-document step
  is checkout (read User.address -> write Order), which already copies a value snapshot
  and needs no transaction.

**Performance / risk register:**
- **Unbounded array growth — mitigated.** `items` and `savedForLater` are hard-capped
  at 50 each via schema validators; `quantity` capped at 10. The cart document cannot
  approach the 16MB ceiling.
- **Hot-document write contention — low risk.** A cart doc is written only by its one
  owner; no fan-in. No shared hot document.
- **N+1 on cart read — avoided.** Q1 resolves all line items with a single
  `populate('items.product savedForLater.product')` (one `$in` query), not per-item
  lookups.
- **Money safety.** Snapshots are diff/fallback only; checkout must re-read live
  product price and stock and decrement stock under the existing order flow. The cart
  never authorizes a price.

---

## Implementer checklist (prioritized)

1. Create `backend/models/cartModel.js` exactly as in section 1.
2. Add `addressSchema` + `addresses` array to `backend/models/userModel.js`
   (section 2) — field shape must stay identical to `orderModel.shippingInfo`.
3. Cart service: implement upsert-on-write (lazy create), add/remove/qty with
   per-item and array-size caps, and the read-path availability contract (section 1).
4. Merge-on-login service implementing the exact rule in section 4 (live-product
   snapshots, sum-then-clamp, capacity stop), then client clears localStorage.
5. Address service: enforce the one-default invariant (section 1) on
   add/edit/delete/set-default in single-document updates.
6. Checkout: copy chosen `User.addresses[i]` (the six shippingInfo fields) into
   `Order.shippingInfo`; re-read live product price/stock for totals; empty cart (Q4)
   after successful order.
7. Confirm the unique `{ user: 1 }` index builds on `carts` (Part 2 — index creation
   against the live DB is out of scope for this design agent).
