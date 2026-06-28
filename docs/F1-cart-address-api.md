# F1 — Persistent Cart + Address Book: API Contract

Status: design / audit (Part 1). Handlers are NOT implemented here.
Base path: `/api/v1` (URI versioning, matches existing surface).
Auth: every endpoint below requires `isAuthenticatedUser` (cookie JWT). No admin routes.
Rate limiting: the global `/api/v1` limiter (`globalLimiter`, 600/15min) is sufficient — no per-endpoint limiter needed.

## 0. Conventions (envelope) — stated once, never deviated

Success (mirrors existing controllers, e.g. `userController`, `orderController`):

```
res.status(<code>).json({ success: true, <payload key>: <value>, ... })
```

Error (flows through `ErrorHandler` + `middlewares/error.js`) — the ONLY error shape:

```json
{ "success": false, "message": "<human readable>" }
```

There is no `error.code`/`details` object in this codebase; do NOT introduce one for F1. Status code carries the machine meaning. Status codes used by F1:

| Code | Meaning in F1 |
|------|---------------|
| 200  | Read / mutation that returns current state |
| 201  | Address created |
| 400  | Validation failure (bad qty, bad pincode/phone, missing field) |
| 401  | Not authenticated (from `isAuthenticatedUser`) |
| 404  | Product not found / address id not found |
| 409  | Reserved — not used in F1 (cart add is idempotent-merge, not conflict) |

> Note: existing controllers return 400 (not 422) for validation and reuse 400 for most client errors. F1 stays consistent with that house style rather than introducing 422.

### Assumed persistence shape (DB doc absent at design time)

- `Cart`: one document per user — `{ user: ObjectId, items: [{ product: ObjectId, quantity: Number }], updatedAt }`.
- `User.addresses`: embedded array — `[{ _id, name, phoneNo: Number, address, city, state, country, pincode: Number, isDefault: Boolean, landmark? }]`.

If the database-architect's `docs/F1-cart-address-schema.md` lands with different field names, that doc wins for storage — but the **public response shapes below are the contract** and must be mapped to regardless of internal naming. Never leak `_id`/`__v` raw; map `_id` → `id` for addresses (cart line key is the public `productId`).

---

## 1. Public resource representations

### CartLine (hydrated — server joins Cart.items → Product at read time)

```json
{
  "productId": "665f...",
  "name": "Apple iPhone 15",
  "seller": "Apple",
  "image": "https://res.cloudinary.com/.../iphone.jpg",
  "price": 79999,
  "cuttedPrice": 89999,
  "quantity": 2,
  "stock": 14,
  "lineTotal": 159998,
  "outOfStock": false,
  "priceChanged": false
}
```

Field notes:
- `productId` / `name` / `seller` / `price` / `cuttedPrice` / `image` / `stock` / `quantity` exactly match the keys the Redux cart item already uses (`frontend/src/actions/cartAction.js`), so the reducer needs no field renames — only a source swap (localStorage → API). `seller` maps from `product.brand.name`; `image` from `product.images[0].url`.
- `lineTotal = price * quantity` (server-computed; never trust client).
- `outOfStock = stock < 1` (the line is kept, flagged, and excluded from `subtotal`).
- `priceChanged` = `true` when the live `product.price` differs from the price the client last saw. The client passes its last-known price via the optional `seenPrice` body field on add/set (see below); if omitted, `priceChanged` is always `false`. The cart never stores a snapshot price — pricing is always live at read.

### Cart (envelope payload under key `cart`)

```json
{
  "items": [ /* CartLine[] */ ],
  "subtotal": 159998,
  "totalQuantity": 2,
  "hasOutOfStock": false,
  "hasPriceChange": false
}
```

`subtotal` sums `lineTotal` of in-stock lines only. `totalQuantity` sums `quantity` of in-stock lines.

### Address (envelope payload under key `address` / array key `addresses`)

```json
{
  "id": "665a...",
  "name": "Hari Krishna",
  "phoneNo": 9876543210,
  "address": "12, MG Road",
  "landmark": "Near Metro",
  "city": "Bengaluru",
  "state": "KA",
  "country": "IN",
  "pincode": 560001,
  "isDefault": true
}
```

`phoneNo` and `pincode` are numeric (mirrors `orderModel.shippingInfo`). `state` is the 2-letter code from `frontend/src/utils/states.js`, `country` fixed `"IN"`.

---

## 2. CART endpoints

All: `isAuthenticatedUser`. If no cart doc exists for the user, GET returns an empty cart (200, not 404); mutations lazily create it.

### 2.1 GET /api/v1/cart — hydrated cart

- Request: none.
- Server: load `Cart` for `req.user._id`, batch-fetch referenced products (`Product.find({ _id: { $in } }).select('name price cuttedPrice images brand stock')`, single query — no N+1, same pattern as `orderController.newOrder`), build `CartLine[]`, drop lines whose product was deleted (and prune them from the stored cart).
- 200:
```json
{ "success": true, "cart": { /* Cart */ } }
```

### 2.2 POST /api/v1/cart/item — add or increment

- Request body:
```json
{ "productId": "665f...", "quantity": 1, "seenPrice": 79999 }
```
  - `quantity` optional, default `1`, must be integer `>= 1` → else 400 `"Invalid quantity"`.
  - `seenPrice` optional (drives `priceChanged` on the response).
- Behaviour: if the line exists, **increment** by `quantity`; else create the line. After applying, **clamp** the resulting quantity to `product.stock` (if `stock < requested`, set to `stock`). If `stock < 1`, the line is stored at quantity equal to existing (no increment) and returned with `outOfStock: true`.
- 404 `"Product not found"` if `productId` does not resolve.
- 200 (returns the full hydrated cart so the client re-syncs in one shot):
```json
{ "success": true, "cart": { /* Cart */ } }
```

### 2.3 PUT /api/v1/cart/item/:productId — set absolute quantity

- Request body:
```json
{ "quantity": 3, "seenPrice": 79999 }
```
  - `quantity` required, integer `>= 1` → else 400 `"Invalid quantity"`. (To remove, use DELETE, not `quantity: 0`.)
- Behaviour: set the line's quantity to `quantity`, then **clamp to stock**. Clamping is silent in status (still 200) but visible via the returned line (`quantity` may be lower than requested) and `outOfStock`/`stock`.
- 404 `"Product not found"` if `:productId` is not a product, or `"Item not in cart"` if the product exists but is not a cart line.
- 200:
```json
{ "success": true, "cart": { /* Cart */ } }
```

### 2.4 DELETE /api/v1/cart/item/:productId — remove one line

- Request: none.
- 404 `"Item not in cart"` if the line is absent.
- 200:
```json
{ "success": true, "cart": { /* Cart */ } }
```

### 2.5 DELETE /api/v1/cart — clear cart

- Request: none. Idempotent (clearing an empty cart is still 200).
- 200:
```json
{ "success": true, "cart": { "items": [], "subtotal": 0, "totalQuantity": 0, "hasOutOfStock": false, "hasPriceChange": false } }
```

### 2.6 POST /api/v1/cart/merge — one-time guest-cart merge at login

- Request body — array of guest items from localStorage:
```json
{
  "items": [
    { "productId": "665f...", "quantity": 2 },
    { "productId": "777a...", "quantity": 1 }
  ]
}
```
  - `items` required, array (may be empty → no-op, returns current cart). Each entry: `productId` string + `quantity` integer `>= 1`.
- Merge rule: **additive union, quantity = max not sum is NOT used** — quantities are **summed** per product (server cart qty + guest qty), then **clamped to stock**. Products that no longer exist are **skipped silently** (not a 400) so a stale guest cart never blocks login.
- Invalid entries (bad qty / missing productId) are skipped silently; the whole request only 400s if `items` itself is missing or not an array → 400 `"items must be an array"`.
- This endpoint is safe to call exactly once right after login; it is naturally idempotent only if the client clears localStorage afterward (it must — see §4).
- 200 (returns the merged hydrated cart):
```json
{ "success": true, "cart": { /* Cart */ } }
```

---

## 3. ADDRESS endpoints

All: `isAuthenticatedUser`. Addresses live embedded on `User`. **Recommendation: a new `addressRoute.js` + `addressController.js`**, not `userRoute`, so the address book is a self-contained resource (`userRoute` is auth/profile/admin; mixing the CRUD address surface there bloats it). Cart and address are independent resources → independent route files.

Invariant — **exactly one default**: at all times a user with `>= 1` address has exactly one `isDefault: true`. Enforced server-side (single `$set`/clear transaction), never trusted from the client.

### 3.1 GET /api/v1/addresses

- 200:
```json
{ "success": true, "addresses": [ /* Address[] */ ] }
```
Empty array (200) when none.

### 3.2 POST /api/v1/address — create

- Request body:
```json
{
  "name": "Hari Krishna",
  "phoneNo": 9876543210,
  "address": "12, MG Road",
  "landmark": "Near Metro",
  "city": "Bengaluru",
  "state": "KA",
  "country": "IN",
  "pincode": 560001,
  "isDefault": false
}
```
- Validation (mirrors `orderModel.shippingInfo`; controller-level since these are embedded):
  - `name`, `address`, `city`, `state` required non-empty strings → 400 `"Please fill all required address fields"`.
  - `pincode` required, numeric, 6 digits → 400 `"Invalid pincode"`.
  - `phoneNo` required, numeric, 10 digits → 400 `"Invalid phone number"`.
  - `country` defaults `"IN"`.
- Default rule: if this is the user's **first** address, force `isDefault: true` regardless of body. If body `isDefault: true`, clear the flag on all others in the same write.
- 201:
```json
{ "success": true, "address": { /* Address */ } }
```

### 3.3 PUT /api/v1/address/:id — update

- Request body: same fields as create (full replace of the embedded subdoc's editable fields). `isDefault` in the body is **ignored** here — default changes go through §3.5 only, to keep the invariant in one place.
- Same field validation as create.
- 404 `"Address not found"` if `:id` is not one of the user's addresses (also covers `CastError` → handled as 400 by `error.js`; controller should pre-check ownership and return 404).
- 200:
```json
{ "success": true, "address": { /* Address */ } }
```

### 3.4 DELETE /api/v1/address/:id — remove

- 404 `"Address not found"` if absent.
- Invariant repair: if the deleted address was the default and other addresses remain, promote the most-recently-added remaining address to `isDefault: true` in the same write.
- 200:
```json
{ "success": true, "addresses": [ /* remaining Address[] */ ] }
```
(Returns the list so the client re-renders the book without a second GET.)

### 3.5 PUT /api/v1/address/:id/default — set default

- Request: none (the `:id` is the new default).
- Behaviour: set `isDefault: true` on `:id`, `false` on all others — one atomic update. Idempotent.
- 404 `"Address not found"` if absent.
- 200:
```json
{ "success": true, "addresses": [ /* Address[] */ ] }
```

---

## 4. Route table (drop-in)

### `backend/routes/cartRoute.js` (new) — mount: `app.use('/api/v1', cart)`

| Method | Path                          | Middleware chain        | Controller fn        |
|--------|-------------------------------|-------------------------|----------------------|
| GET    | `/cart`                       | `isAuthenticatedUser`   | `getCart`            |
| POST   | `/cart/item`                  | `isAuthenticatedUser`   | `addCartItem`        |
| PUT    | `/cart/item/:productId`       | `isAuthenticatedUser`   | `setCartItemQty`     |
| DELETE | `/cart/item/:productId`       | `isAuthenticatedUser`   | `removeCartItem`     |
| DELETE | `/cart`                       | `isAuthenticatedUser`   | `clearCart`          |
| POST   | `/cart/merge`                 | `isAuthenticatedUser`   | `mergeCart`          |

### `backend/routes/addressRoute.js` (new) — mount: `app.use('/api/v1', address)`

| Method | Path                          | Middleware chain        | Controller fn        |
|--------|-------------------------------|-------------------------|----------------------|
| GET    | `/addresses`                  | `isAuthenticatedUser`   | `getAddresses`       |
| POST   | `/address`                    | `isAuthenticatedUser`   | `addAddress`         |
| PUT    | `/address/:id`                | `isAuthenticatedUser`   | `updateAddress`      |
| DELETE | `/address/:id`                | `isAuthenticatedUser`   | `deleteAddress`      |
| PUT    | `/address/:id/default`        | `isAuthenticatedUser`   | `setDefaultAddress`  |

`app.js` wiring (add alongside existing mounts, before the `app.all('/api/*')` 404 fallback):

```js
const cart = require('./routes/cartRoute');
const address = require('./routes/addressRoute');
app.use('/api/v1', cart);
app.use('/api/v1', address);
```

No new limiter import — `globalLimiter` already covers `/api/v1`.

---

## 5. Frontend contract notes

### 5.1 Merge-on-login flow (one-time)
1. While logged out, cart stays in Redux/localStorage exactly as today (`cartAction.js` unchanged for guests).
2. Immediately after a successful login/register (in the auth thunk, after the user is set), dispatch a `mergeCart` thunk:
   - read `localStorage.cartItems`, map to `[{ productId: item.product, quantity: item.quantity }]`.
   - `POST /api/v1/cart/merge` with that array.
   - on success, replace Redux `cart.cartItems` with `response.cart.items` (already hydrated) and **clear `localStorage.cartItems`** so a second login does not double-count.
3. From then on, the server cart is the source of truth — all cart mutations go through the API thunks below; localStorage is no longer the store of record for logged-in users.

### 5.2 Thunk layer mapping (replaces direct localStorage writes)
- `addItemsToCart(id, qty)` → `POST /cart/item` `{ productId: id, quantity: qty, seenPrice }`, then set `cart.cartItems = res.cart.items`.
- quantity stepper → `PUT /cart/item/:productId` `{ quantity }`.
- `removeItemsFromCart(id)` → `DELETE /cart/item/:id`.
- `emptyCart()` → `DELETE /cart`.
- Every cart response returns the **full hydrated cart**, so the reducer can hard-replace `cartItems` (and stash `subtotal`/flags) instead of re-deriving — no field renames needed; keys already align with the existing reducer.

### 5.3 Optimistic updates
- Optimistic is safe for **remove** and **quantity decrement** (no stock risk): apply locally, fire the request, reconcile to `res.cart.items` on success, roll back to previous `cartItems` on failure.
- Do NOT be optimistic about **add / increment / merge** quantities: the server clamps to stock, so the authoritative quantity can be lower than requested. Show a brief pending state and adopt `res.cart.items` as truth. If `line.quantity < requested`, surface a snackbar: "Only N left in stock."

### 5.4 Handling flags from GET /cart
- `priceChanged: true` on a line → show an inline "Price updated" badge and use the returned `price`/`lineTotal` (live price wins). After the user views it, re-send the new price as `seenPrice` on the next mutation so the flag clears.
- `outOfStock: true` on a line → render the line disabled, exclude from the order (it is already excluded from `subtotal`/`totalQuantity`), block checkout until removed, and prompt removal. Do not auto-delete — let the user decide.
- `cart.hasPriceChange` / `cart.hasOutOfStock` are cart-level shortcuts to render a single banner without scanning lines.

---

## 6. Breaking-change ledger (vs. today)

All F1 endpoints are **new** — there are **no breaking changes** to existing routes; the entire feature is additive (non-breaking) on the server. The only client-side breaking change is internal: for logged-in users the cart's source of truth moves from localStorage to the API. Sequence so the server ships first:

1. (server, non-breaking) Add `cartRoute`/`addressRoute` + controllers + `Cart` model + `User.addresses`. Deploy. Old client keeps working (it simply never calls the new routes).
2. (client) Add merge-on-login thunk + swap cart thunks to the API; keep guest localStorage path. Deploy after step 1 is live.

No version bump (still `/v1`) — additive endpoints do not force a new version.
