# F1 — Frontend Integration Plan: Persistent Cart + Address Book

Owner: frontend-architect
Stack: React 18 + classic Redux + redux-thunk (NOT Redux Toolkit) + MUI + Tailwind
Date: 2026-06-27
Scope: state strategy, merge-on-login, cartAction changes, Address Book UI, minimal-diff guidance.
Out of scope: building components / writing reducer code (ui-component-designer + implementers).

---

## 0. Verified current state (baseline — what exists today)

- `frontend/src/store.js` — `initialState` hydrates `cart.cartItems`, `cart.shippingInfo`, `saveForLater.saveForLaterItems`, `wishlist.wishlistItems` from `localStorage` at boot.
- `frontend/src/reducers/cartReducer.js` — state shape `{ cartItems: [], shippingInfo: {} }`. Handles `ADD_TO_CART` (upsert by `product`), `REMOVE_FROM_CART` (filter by `product`), `EMPTY_CART`, `SAVE_SHIPPING_INFO`.
- `frontend/src/actions/cartAction.js` — 4 thunks: `addItemsToCart(id, quantity)` (GETs the product, then dispatches the full line item), `removeItemsFromCart(id)`, `emptyCart()`, `saveShippingInfo(data)`. **All write to `localStorage` only.**
- `frontend/src/constants/cartConstants.js` — `ADD_TO_CART`, `REMOVE_FROM_CART`, `EMPTY_CART`, `SAVE_SHIPPING_INFO`.
- Cart line item shape (canonical, do not change): `{ product, name, seller, price, cuttedPrice, image, stock, quantity }`.
- `frontend/src/actions/userAction.js` — `loginUser(email,password)` → `LOGIN_USER_SUCCESS`; `loadUser()` → `LOAD_USER_SUCCESS` (dispatched once on App mount in `App.js` line 60); `registerUser` → `REGISTER_USER_SUCCESS`; `logoutUser` → `LOGOUT_USER_SUCCESS`.
- Auth flag lives at `state.user.isAuthenticated` (boolean).
- `frontend/src/components/Cart/Cart.jsx` reads `state.cart.cartItems`; `CartItem.jsx` drives quantity via `addItemsToCart(id, newQty)` for both +/−; `Shipping.jsx` (a `ProtectedRoute`, authenticated-only) builds a local form and dispatches `saveShippingInfo({address,city,country,state,pincode,phoneNo})` then navigates to `/order/confirm`.
- `shippingInfo` shape consumed downstream by `OrderConfirm.jsx` / `Payment.jsx` / `orderAction.newOrder`: `{ address, city, country, state, pincode, phoneNo }`.

### Envelope mismatch — FLAG for api-architect
Legacy endpoints return **bare** bodies (`data.user`, `data.product`, `data.products`). The fleet F1 contract uses the envelope `{ data, meta }` / `{ error: { code, message, details } }`. F1 fetchers must NOT assume the legacy bare shape. We isolate this with one unwrap helper (see §3.0) so the rest of the code stays envelope-agnostic. **Synchronization point: confirm the exact envelope + cart item field names with `docs/F1-cart-address-api.md` (not yet present at time of writing).**

---

## 1. STATE STRATEGY — dual-mode, backend-synced for auth, localStorage for guest

### Decision: keep cart in Redux, single shape, dual-mode persistence side-effect.

Cart stays in Redux `state.cart` with the **exact existing shape**. What changes is only the *persistence side-effect* inside each thunk — not the reducer, not the components, not the action types.

**Dual-mode rule (precise):**

| Mode | Detector | Read source of truth | Write target | localStorage role |
|------|----------|----------------------|--------------|-------------------|
| Guest | `getState().user.isAuthenticated === false` | `localStorage('cartItems')` (hydrated into Redux at boot) | Redux + `localStorage` | **source of truth** |
| Authenticated | `getState().user.isAuthenticated === true` | Backend `GET /api/v1/cart` (mirrored into Redux) | Backend API → Redux from response | **dropped** (cleared on merge; never written while authed) |

Rationale for the "dropped" choice over write-through:
- Cart is **server state** for logged-in users (multi-device, survives cache clear). Write-through caching duplicates server state into a second store and invites drift: two devices, two stale `localStorage` copies, last-writer-wins surprises. The backend is authoritative — we mirror, we do not cache a competing copy.
- Redux already acts as the in-memory mirror/render cache. A second on-disk copy buys nothing for an authed user and creates a known failure mode (stale local cart bleeding back in after logout/login). So: **while authenticated, do not write `cartItems` to localStorage; clear it once at merge time.**
- Guests have no server identity, so `localStorage` remains their only durable store — unchanged from today.

`shippingInfo` follows the same split but is **superseded by the Address Book for authed users** (see §4). Guests keep the localStorage `shippingInfo` path unchanged.

This is the lowest-churn approach: reducer untouched, component props untouched, action type names untouched. The dual-mode branch lives entirely inside the thunks.

### Why not move cart out of Redux into React Query/SWR?
This app has no server-cache library and uses classic redux-thunk throughout. Introducing a fetch-cache lib for one feature would fracture the data-flow model and balloon the blast radius. The pragmatic, coherent choice is: **treat Redux `state.cart` as the mirror of server cart**, with thunks owning fetch + invalidation. Revisit only if more server-state surfaces adopt a cache lib fleet-wide.

---

## 2. MERGE-ON-LOGIN

### Hook location: `loginUser` and `registerUser` thunks in `frontend/src/actions/userAction.js`.

Hook the merge **immediately after** `LOGIN_USER_SUCCESS` / `REGISTER_USER_SUCCESS` is dispatched, before the thunk resolves. Do **not** hook it inside the `Login.jsx` component's `useEffect` (that couples view to data-flow and races the `navigate`).

Also hook a **silent fetch** (no merge) after `loadUser` success in the same file, so an already-authenticated user who reloads the app gets their server cart into Redux on boot (App.js dispatches `loadUser()` on mount). Guard it so it never runs for guests.

### Exact flow (login / register):

```
loginUser(email, password):
  dispatch(LOGIN_USER_REQUEST)
  POST /api/v1/login           -> data.user
  dispatch(LOGIN_USER_SUCCESS, data.user)
  // --- F1 merge hook ---
  await dispatch(syncCartAfterAuth())   // see thunk below
  // thunk resolves; Login.jsx useEffect sees isAuthenticated -> navigate(redirect)
```

### New thunk: `syncCartAfterAuth()` — lives in `frontend/src/actions/cartAction.js`, imported by userAction.

```
syncCartAfterAuth() => async (dispatch, getState):
  const guestItems = JSON.parse(localStorage.getItem('cartItems') || '[]')

  if (guestItems.length > 0) {
    // POST merge — body shape per contract, e.g. { items: [{ product, quantity }, ...] }
    await axios.post('/api/v1/cart/merge', { items: toMergePayload(guestItems) })
  }

  const { data } = await axios.get('/api/v1/cart')          // envelope: { data: { items:[...] } }
  dispatch({ type: SET_CART, payload: unwrap(data).items.map(toCartLineItem) })

  // authed cart is now server-authoritative -> drop the guest copy
  localStorage.removeItem('cartItems')
```

- `SET_CART` is the **one new action type** (see §3) — a wholesale replace, which the merge result and every authed fetch use.
- Merge is server-side union/sum (api-architect owns the merge semantics: sum quantities vs. max-quantity vs. server-wins). Frontend only sends the guest items and trusts the returned canonical cart. **Sync point with api-architect: confirm merge body shape and conflict resolution.**
- `toCartLineItem(serverItem)` maps the server cart row to the canonical `{ product, name, seller, price, cuttedPrice, image, stock, quantity }`. If the server cart stores only `{ product, quantity }`, the contract must either (a) populate product display fields server-side on `GET /cart`, or (b) the frontend hydrates per-product — **(a) is strongly preferred** to avoid an N+1 client fetch waterfall. **Flag to api-architect: `GET /cart` should return display-ready line items.**
- Error handling: if merge or fetch fails, fall back to keeping the current Redux cart and surface a snackbar via the existing notistack pattern; do **not** clear `localStorage` until a successful `GET /cart`.

### loadUser path (reload while already authed):

```
loadUser():
  dispatch(LOAD_USER_REQUEST)
  GET /api/v1/me -> data.user
  dispatch(LOAD_USER_SUCCESS, data.user)
  await dispatch(fetchCart())   // authed branch -> GET /cart -> SET_CART; guard inside fetchCart
```

### Logout: clear the mirror.
In `logoutUser`, after `LOGOUT_USER_SUCCESS`, dispatch `{ type: EMPTY_CART }` so the previous user's server cart does not linger in Redux for the next (possibly guest) session. Do not repopulate localStorage on logout — a fresh guest starts empty.

---

## 3. ACTION CHANGES — `frontend/src/actions/cartAction.js`

Principle: **action TYPE names stay stable** so reducer + components barely change. Each thunk gains an `isAuthenticated` branch. Only ONE new type (`SET_CART`) and (optionally) `SET_CART_ERROR` are added.

### 3.0 New helpers (top of file or `utils/`)
- `unwrap(data)` — returns `data.data` if the envelope is present, else `data` (tolerates legacy + F1 shapes during transition). One place to absorb the envelope mismatch from §0.
- `toCartLineItem(serverItem)` — server row → canonical line item.
- `toMergePayload(items)` — canonical items → merge body (`[{ product, quantity }]`).

### 3.1 New constants — `frontend/src/constants/cartConstants.js`
```
export const SET_CART = "SET_CART";              // wholesale replace (fetch + merge result)
export const SET_CART_ERROR = "SET_CART_ERROR";  // optional: surface API failure
```
(Keep `ADD_TO_CART`, `REMOVE_FROM_CART`, `EMPTY_CART`, `SAVE_SHIPPING_INFO` exactly as-is.)

Reducer adds **one case** (`SET_CART` → `{ ...state, cartItems: payload }`). Everything else in `cartReducer.js` is untouched. (`SET_CART_ERROR` optional.)

### 3.2 Thunk-by-thunk

| Thunk | Signature | Guest branch (today's behavior) | Authed branch (new) | Dispatched type |
|-------|-----------|---------------------------------|---------------------|-----------------|
| `addItemsToCart` | `(id, quantity = 1)` | GET product → `ADD_TO_CART` → write `localStorage` | `POST /api/v1/cart` `{ product:id, quantity }` (upsert) → dispatch `SET_CART` from response (or `ADD_TO_CART` optimistic + reconcile) | `ADD_TO_CART` / `SET_CART` |
| `removeItemsFromCart` | `(id)` | `REMOVE_FROM_CART` → write `localStorage` | `DELETE /api/v1/cart/:productId` → `SET_CART` from response | `REMOVE_FROM_CART` / `SET_CART` |
| `setQuantity` **(NEW, optional)** | `(id, quantity)` | alias to `addItemsToCart` (reducer upserts) | `PUT /api/v1/cart/:productId` `{ quantity }` → `SET_CART` | `ADD_TO_CART` / `SET_CART` |
| `emptyCart` → keep name; add `clearCart` alias | `()` | `EMPTY_CART` → write `localStorage` | `DELETE /api/v1/cart` (clear) → `EMPTY_CART` (or `SET_CART` with `[]`) | `EMPTY_CART` |
| `fetchCart` **(NEW)** | `()` | no-op (Redux already hydrated from localStorage) | `GET /api/v1/cart` → `SET_CART` | `SET_CART` |
| `syncCartAfterAuth` **(NEW)** | `()` | see §2 (merge + fetch + drop localStorage) | — | `SET_CART` |
| `saveShippingInfo` | `(data)` | `SAVE_SHIPPING_INFO` → write `localStorage` | `SAVE_SHIPPING_INFO` (Redux only; address persistence handled by Address Book §4) | `SAVE_SHIPPING_INFO` |

Notes:
- **Branch detector** inside every cart-mutating thunk: `const { isAuthenticated } = getState().user;`. Guest path = current code verbatim. Authed path = API call, then `SET_CART` from the unwrapped response.
- **`addItemsToCart` keeps its existing product GET only in the guest branch** (it needs display fields to build the line item locally). In the authed branch, the server returns the canonical cart, so the client need not GET the product first IF the contract returns display-ready items (see §2). If it does not, keep the product GET in both branches and send display fields on `POST /cart` — confirm with api-architect.
- **`CartItem.jsx` needs NO change**: it still calls `addItemsToCart(product, newQty)` and `removeItemsFromCart(product)`. The +/− handlers already pass the absolute new quantity, which both the guest upsert and the authed `PUT/POST` accept. (Optional polish: switch the increment/decrement handlers to `setQuantity` for semantic clarity — not required.)
- **Optimistic vs. server-confirmed:** default to **server-confirmed** (dispatch `SET_CART` from the response) for correctness across devices. If `frontend-performance-optimizer` flags the quantity-button latency, add optimistic `ADD_TO_CART` first then reconcile with `SET_CART` — keep that decision behind the same thunk so components are unaffected.

### 3.3 store.js
No structural change required. The localStorage hydration in `initialState` stays — it correctly seeds the **guest** cart on boot, and for an authed reload `loadUser → fetchCart` overwrites it via `SET_CART`, after which `syncCartAfterAuth`/login already removed the localStorage copy. Optional hardening: leave as-is; the merge flow's `localStorage.removeItem('cartItems')` is what prevents stale bleed-back.

---

## 4. ADDRESS BOOK UI

Saved addresses are **server state for authenticated users only** (`Shipping` is already a `ProtectedRoute`). New Redux slice `state.address` behind thunks — NOT localStorage.

### 4.1 New constants/reducer/actions
- `frontend/src/constants/addressConstants.js` — `ALL_ADDRESS_REQUEST/SUCCESS/FAIL`, `NEW_ADDRESS_*`, `UPDATE_ADDRESS_*`, `DELETE_ADDRESS_*`, `SET_DEFAULT_ADDRESS_*`.
- `frontend/src/reducers/addressReducer.js` — `addressesReducer` → `{ loading, addresses: [], error }`; optionally a separate `addressActionReducer` for create/update/delete status. Register both in `store.js` `combineReducers` (`addresses`, `addressAction`).
- `frontend/src/actions/addressAction.js` — thunks:
  - `getAddresses()` → `GET /api/v1/addresses` → `ALL_ADDRESS_SUCCESS` (payload = `unwrap(data).addresses`)
  - `addAddress(addr)` → `POST /api/v1/address`
  - `updateAddress(id, addr)` → `PUT /api/v1/address/:id`
  - `deleteAddress(id)` → `DELETE /api/v1/address/:id`
  - `setDefaultAddress(id)` → `PUT /api/v1/address/:id/default` (or `POST /api/v1/addresses/default`)
  - After any mutation, re-dispatch `getAddresses()` (simple invalidation; list is small).
  - **Sync point with api-architect:** confirm singular vs. plural route segments (`/address` vs `/addresses`) and the address object shape — must include `{ _id, name, address, city, state, country, pincode, phoneNo, isDefault }` to map cleanly onto the existing `shippingInfo` shape.

### 4.2 New components (built by ui-component-designer)
- `frontend/src/components/Cart/Address/AddressList.jsx` — presentational + container split: lists `state.addresses.addresses` as selectable cards (radio-style), shows the default badge, exposes Edit / Delete / Set-default actions, and an "Add new address" affordance. Emits the chosen address up via `onSelect(address)`.
- `frontend/src/components/Cart/Address/AddressForm.jsx` — MUI form reused for **add and edit** (same fields currently inline in `Shipping.jsx`: address, pincode, phoneNo, city, state, country). Pre-fills when editing. On submit dispatches `addAddress`/`updateAddress`.

### 4.3 `Shipping.jsx` changes (mount point)
`Shipping.jsx` becomes a **container** that orchestrates the Address Book and keeps the existing flow intact:
1. On mount: `useEffect(() => dispatch(getAddresses()), [])`.
2. Render branching:
   - If `addresses.length > 0` → render `<AddressList onSelect={...} />` plus an "Add new address" toggle that reveals `<AddressForm />`.
   - If `addresses.length === 0` → render `<AddressForm />` directly (first-time user), which on save creates the address and selects it.
3. **Selected address → existing flow (unchanged downstream):** when the user picks an address and clicks "Deliver here", dispatch the **existing** `saveShippingInfo({ address, city, country, state, pincode, phoneNo })` mapped from the chosen address object, then `navigate('/order/confirm')` — exactly as today. `OrderConfirm.jsx`, `Payment.jsx`, and `orderAction.newOrder` keep reading `state.cart.shippingInfo` with **zero changes**.
4. Keep the current inline form code path reachable as `AddressForm` so guests/edge cases are unaffected (though this route is auth-only).

This makes the Address Book purely additive: it feeds the **same** `shippingInfo` channel the order pipeline already consumes. The address book is the new *source* of shipping info; `saveShippingInfo` remains the *bridge* into checkout.

### 4.4 Optional: Account section
Mount an `AddressList` (management-only, no select) under the account area (`frontend/src/components/User/Account.jsx` / a new `/account/addresses` route) for standalone address management. Nice-to-have, not required for checkout.

---

## 5. MINIMAL-DIFF GUIDANCE — what NOT to change

Keep blast radius small. Do **not** touch:
- **`cartReducer.js` shape** — keep `{ cartItems, shippingInfo }` and the existing case logic. Add exactly one case (`SET_CART`). No renames.
- **Cart line item shape** `{ product, name, seller, price, cuttedPrice, image, stock, quantity }` — server mapping conforms to this; components index these exact keys.
- **Action type names** `ADD_TO_CART / REMOVE_FROM_CART / EMPTY_CART / SAVE_SHIPPING_INFO` — stable, so `CartItem.jsx`, `Cart.jsx`, `PriceSidebar.jsx`, `SaveForLater*`, `OrderConfirm.jsx`, `Payment.jsx` need no edits.
- **`saveShippingInfo` signature and its `state.cart.shippingInfo` consumers** — the order pipeline stays as-is; Address Book feeds the same channel.
- **Component props** of `CartItem`, `PriceSidebar`, `Stepper`, `OrderConfirm` — unchanged. CartItem's existing `addItemsToCart(id, newQty)` / `removeItemsFromCart(id)` calls work in both modes.
- **`store.js` localStorage hydration** of `initialState.cart` — keep; it correctly seeds guests and is overwritten by `SET_CART` for authed users.
- **Legacy bare-response endpoints** — do not migrate them to the envelope as part of F1; only F1 fetchers use `unwrap()`.

### Files to ADD
- `frontend/src/constants/addressConstants.js`
- `frontend/src/reducers/addressReducer.js`
- `frontend/src/actions/addressAction.js`
- `frontend/src/components/Cart/Address/AddressList.jsx`
- `frontend/src/components/Cart/Address/AddressForm.jsx`

### Files to MODIFY (small, surgical)
- `frontend/src/actions/cartAction.js` — dual-mode branches + `fetchCart`, `setQuantity`(opt), `syncCartAfterAuth`, helpers.
- `frontend/src/constants/cartConstants.js` — add `SET_CART` (+ optional `SET_CART_ERROR`).
- `frontend/src/reducers/cartReducer.js` — add `SET_CART` case.
- `frontend/src/actions/userAction.js` — call `syncCartAfterAuth()` after login/register success; `fetchCart()` after loadUser; `EMPTY_CART` on logout.
- `frontend/src/store.js` — register `addresses` (+ `addressAction`) reducers.
- `frontend/src/components/Cart/Shipping.jsx` — orchestrate AddressList/AddressForm; map selection → `saveShippingInfo`.

---

## 6. Coherence audit — failure modes addressed

- **Server state duplicated into a store:** avoided — authed cart is mirrored, not double-cached; localStorage cleared on merge; logout clears the mirror. Prevents stale-cart bleed-back across sessions.
- **Client fetch waterfall:** `GET /cart` must return display-ready line items (flagged to api-architect) so we don't fan out N per-product GETs on the authed path.
- **Re-render storms:** no new React Context introduced; address/cart live in Redux with narrow `useSelector` slices. `AddressList` selects only `state.addresses`.
- **Race on login navigate:** merge is awaited inside the thunk before it resolves; `Login.jsx`'s `navigate` fires on `isAuthenticated` after the thunk chain — cart is populated before checkout screens mount. (If a flash is observed, gate the redirect on a `cartSynced` flag — keep as a fallback, not default.)
- **Envelope drift:** all F1 reads go through `unwrap()`; one choke point if the contract shape shifts.

## 7. Synchronization points
- **api-architect (`docs/F1-cart-address-api.md`):** confirm (a) envelope `{data,meta}`/`{error}`; (b) `GET /cart` returns display-ready line items in the canonical shape; (c) `/cart/merge` body + conflict resolution; (d) address route singular/plural + address object shape incl. `isDefault`.
- **ui-component-designer:** component API for `AddressList` (`addresses`, `selectedId`, `onSelect`, `onEdit`, `onDelete`, `onSetDefault`, `onAddNew`) and `AddressForm` (`initialValues`, `onSubmit`, `submitting`).
- **frontend-performance-optimizer:** decide server-confirmed vs. optimistic quantity updates if button latency is flagged; both fit behind the unchanged thunk API.
