# API Contract Audit — Flipkart MERN E-commerce Backend

Date: 2026-06-27
Scope: `backend/` Express + MongoDB REST API and the React Redux service layer (`frontend/src/actions/**`) that consumes it.
Mount prefix: all routers are mounted at `/api/v1` in `backend/app.js` (lines 24-27).

This is a read-only audit. No source files were modified.

---

## 1. Endpoint Inventory

Auth legend: **Public** = no middleware, **Auth** = `isAuthenticatedUser`, **Admin** = `isAuthenticatedUser` + `authorizeRoles("admin")`.

### Users (`backend/routes/userRoute.js`, controller `userController.js`)

| # | Method | Full Path | Handler | Auth | Description |
|---|--------|-----------|---------|------|-------------|
| 1 | POST | `/api/v1/register` | `registerUser` | Public | Create user, upload avatar to Cloudinary, set JWT cookie |
| 2 | POST | `/api/v1/login` | `loginUser` | Public | Authenticate by email/password, set JWT cookie |
| 3 | GET | `/api/v1/logout` | `logoutUser` | Public | Clear JWT cookie |
| 4 | GET | `/api/v1/me` | `getUserDetails` | Auth | Current user profile |
| 5 | POST | `/api/v1/password/forgot` | `forgotPassword` | Public | Email a reset token |
| 6 | PUT | `/api/v1/password/reset/:token` | `resetPassword` | Public | Reset password using token |
| 7 | PUT | `/api/v1/password/update` | `updatePassword` | Auth | Change password (old + new) |
| 8 | PUT | `/api/v1/me/update` | `updateProfile` | Auth | Update name/email/avatar |
| 9 | GET | `/api/v1/admin/users` | `getAllUsers` | Admin | List all users |
| 10 | GET | `/api/v1/admin/user/:id` | `getSingleUser` | Admin | Get one user |
| 11 | PUT | `/api/v1/admin/user/:id` | `updateUserRole` | Admin | Update user role/details |
| 12 | DELETE | `/api/v1/admin/user/:id` | `deleteUser` | Admin | Delete user |

### Products (`backend/routes/productRoute.js`, controller `productController.js`)

| # | Method | Full Path | Handler | Auth | Description |
|---|--------|-----------|---------|------|-------------|
| 13 | GET | `/api/v1/products` | `getAllProducts` | Public | Search/filter/paginated product list |
| 14 | GET | `/api/v1/products/all` | `getProducts` | Public | All products (sliders, unpaginated) |
| 15 | GET | `/api/v1/admin/products` | `getAdminProducts` | Admin | All products for admin table |
| 16 | POST | `/api/v1/admin/product/new` | `createProduct` | Admin | Create product (+ image/brand upload) |
| 17 | PUT | `/api/v1/admin/product/:id` | `updateProduct` | Admin | Update product |
| 18 | DELETE | `/api/v1/admin/product/:id` | `deleteProduct` | Admin | Delete product |
| 19 | GET | `/api/v1/product/:id` | `getProductDetails` | Public | Single product details |
| 20 | PUT | `/api/v1/review` | `createProductReview` | Auth | Create or update a review (upsert) |
| 21 | GET | `/api/v1/admin/reviews` | `getProductReviews` | **Public** | List reviews of a product (`?id=`) |
| 22 | DELETE | `/api/v1/admin/reviews` | `deleteReview` | **Auth only** | Delete a review (`?id=&productId=`) |

### Orders (`backend/routes/orderRoute.js`, controller `orderController.js`)

| # | Method | Full Path | Handler | Auth | Description |
|---|--------|-----------|---------|------|-------------|
| 23 | POST | `/api/v1/order/new` | `newOrder` | Auth | Create order + send confirmation email |
| 24 | GET | `/api/v1/order/:id` | `getSingleOrderDetails` | Auth | Order details (any logged-in user) |
| 25 | GET | `/api/v1/orders/me` | `myOrders` | Auth | Current user's orders |
| 26 | GET | `/api/v1/admin/orders` | `getAllOrders` | Admin | All orders + revenue total |
| 27 | PUT | `/api/v1/admin/order/:id` | `updateOrder` | Admin | Update order status, decrement stock |
| 28 | DELETE | `/api/v1/admin/order/:id` | `deleteOrder` | Admin | Delete order |

### Payments (`backend/routes/paymentRoute.js`, controller `paymentController.js`)

| # | Method | Full Path | Handler | Auth | Description |
|---|--------|-----------|---------|------|-------------|
| 29 | POST | `/api/v1/payment/process` | `processPayment` | **Public** | Build signed Paytm params |
| 30 | POST | `/api/v1/callback` | `paytmResponse` | Public | Paytm server-to-server callback |
| 31 | GET | `/api/v1/payment/status/:id` | `getPaymentStatus` | Auth | Get txn status by orderId |

---

## 2. Contract Analysis (current state)

### Success envelopes — inconsistent across the surface
There is no single envelope. Observed shapes:

- Auth (`sendToken`, `backend/utils/sendToken.js:11`): `{ success, user, token }`
- Single resource: `{ success, user }` / `{ success, product }` / `{ success, order }`
- Collections: `{ success, users }` / `{ success, orders }` / `{ success, products, productsCount, resultPerPage, filteredProductsCount }`
- Mutations with no body: `{ success: true }` (most updates/deletes)
- Reviews: `{ success, reviews }`
- Payment process: `{ paytmParams }` — **no `success` flag at all** (`paymentController.js:56`)
- Payment status: `{ success, txn }`

The resource key name changes per endpoint (`user`, `product`, `order`, `txn`, `paytmParams`), so no generic client deserializer is possible.

### Error envelope — mostly consistent, but thin
`backend/middlewares/error.js:31` returns `{ success: false, message }` for every handled error. There is no machine-readable `code` and no `details` array for field-level validation errors. Validation failures surface as raw Mongoose messages.

### Request shapes
- Bodies are read ad hoc from `req.body` with almost no validation (see Findings).
- Reviews mutate via **query string** (`?id=`, `?productId=`) rather than path/body.
- Product list query params: `keyword`, `category`, `price[gte]`, `price[lte]`, `ratings[gte]`, `page` (`productAction.js:42`).

### Status codes
- `register`, `login`, `updatePassword` all return **201** (`userController.js:31,54,158`). 201 Created is wrong for login and password change.
- `updateProduct` and `deleteProduct` return **201** (`productController.js:185,206`). Should be 200, and delete ideally 204.
- Successful order/product creation correctly return 201.
- All error paths use 4xx/5xx via `ErrorHandler`, but a few logic errors return 400 where 409/422 fit better (see Findings).

---

## 3. Findings (prioritized)

### CRITICAL

**C1 — Admin review endpoints are not admin-protected.**
`backend/routes/productRoute.js:21-23`
```js
router.route('/admin/reviews')
    .get(getProductReviews)                       // no auth at all
    .delete(isAuthenticatedUser, deleteReview);   // any logged-in user, not admin
```
`GET /api/v1/admin/reviews` is fully public, and `DELETE /api/v1/admin/reviews` is missing `authorizeRoles("admin")`, so any authenticated user can delete any product's reviews. Recommendation: add `isAuthenticatedUser, authorizeRoles("admin")` to both verbs.

**C2 — `isAuthenticatedUser` crashes (500) when the token references a deleted/unknown user.**
`backend/middlewares/auth.js:14-16` sets `req.user = await User.findById(decodedData.id)` with no null check. If the user was deleted (or the id is stale), `req.user` is `null`; the next `authorizeRoles` (`auth.js:22`) reads `req.user.role` and throws, producing a 500 instead of a clean 401. Recommendation: if `!req.user` return `next(new ErrorHandler("Please Login to Access", 401))`.

**C3 — JWT error branches are dead code (wrong property + duplicated).**
`backend/middlewares/error.js:20-29` checks `err.code === "JsonWebTokenError"` twice. The discriminator is `err.name`, not `err.code`, so neither branch ever fires; the duplicate "expired" block also still checks `JsonWebTokenError`, never `TokenExpiredError`. Result: malformed/expired tokens fall through to a generic 500. Recommendation: switch on `err.name` and handle `TokenExpiredError` separately, returning 401.

### HIGH

**H1 — `POST /api/v1/payment/process` is public and unauthenticated.**
`backend/routes/paymentRoute.js:7`. It builds signed Paytm parameters (MID, order id, amount, customer email/phone) for any anonymous caller and trusts a client-supplied `amount` (`paymentController.js:31,42`). Recommendation: require `isAuthenticatedUser` and derive/validate `amount` server-side against the order, never trust the client amount.

**H2 — Paytm callback hangs the request on checksum mismatch.**
`backend/controllers/paymentController.js:66-132`. When `verifySignature` is false the handler only `console.log`s and never calls `res.*` or `next()`, leaving the connection open until timeout. The async `addPayment` also swallows errors silently (`paymentController.js:134-140`). Recommendation: on mismatch respond 400 with the standard error envelope; surface persistence failures.

**H3 — Reset-token fields are leaked in user responses.**
`resetPasswordToken` / `resetPasswordExpire` are plain schema fields (`backend/models/userModel.js:43-44`) without `select: false`. `getUserDetails`, `getAllUsers`, and `getSingleUser` return the raw Mongoose document, so while a reset is pending those fields are exposed to the client (and to admins listing users). Recommendation: add `select: false` to both, or map to an explicit public DTO. See M1.

**H4 — Missing input validation on write endpoints.**
There is no validation layer; controllers trust `req.body`. Concrete failure: `registerUser` calls `cloudinary...upload(req.body.avatar)` **before** reading any field (`userController.js:12`), so a request without `avatar` throws inside Cloudinary and returns an opaque 500 instead of a 422. `createProduct`/`updateProduct` call `req.body.specifications.forEach` and `req.body.logo.length` unconditionally (`productController.js:108,156`), throwing 500 if those fields are absent. Recommendation: introduce a validation middleware (e.g. Joi/zod/express-validator) returning 422 with `error.details`.

**H5 — No global 404 / JSON fallback for unknown API routes.**
`backend/app.js` registers only the four routers and the error middleware. Unknown `/api/v1/*` paths fall through to the SPA catch-all (`server.js:24`) in production or Express's default HTML 404 in dev — never the JSON error envelope clients expect. Recommendation: add a terminal `app.all('/api/v1/*', ...)` that forwards a 404 `ErrorHandler` before the error middleware.

### MEDIUM

**M1 — Raw Mongo documents (`_id`, `__v`, internal fields) are returned everywhere.**
No endpoint maps to a stable public representation; clients consume `_id` directly. This couples the public contract to the database schema and leaks internal fields (see H3). Recommendation: define DTOs per resource exposing a stable `id` and an explicit field whitelist.

**M2 — Inconsistent success envelopes.**
See Section 2. Same-resource reads/writes return different top-level shapes; `payment/process` omits `success` entirely (`paymentController.js:56`). This forces the client to special-case each call (`productAction.js` alternately reads `data`, `data.product`, `data.products`, `data.success`). Recommendation: adopt the single envelope in Section 4.

**M3 — Wrong HTTP status codes.**
- `login` → 201 (`userController.js:54`); `updatePassword` → 201 (`:158`): should be 200.
- `updateProduct` → 201 (`productController.js:185`): should be 200.
- `deleteProduct` → 201 (`:206`); other deletes → 200: should be 204 (or 200 with body).
- Conflict cases use 400: duplicate order "Order Already Placed" (`orderController.js:20`) and "Already Delivered" (`:113`) should be 409; validation-type failures should be 422.

**M4 — Missing pagination on list endpoints.**
Only `getAllProducts` paginates, and its page size is hard-coded to 12 (`productController.js:10`); the `limit` query param is stripped (`searchFeatures.js:25`) but never honored. `getAllUsers`, `getAllOrders`, `getAdminProducts`, `getProducts`, and `myOrders` return unbounded collections. Recommendation: standard `page`/`pageSize` with a `meta.pagination` block, capped page size.

**M5 — REST naming: verbs in paths and mixed pluralization.**
Verb-in-path routes: `/register`, `/login`, `/logout`, `/order/new`, `/admin/product/new`, `/password/update`, `/me/update`. Mixed singular/plural for the same resource: `/products` vs `/product/:id`, `/orders/me` vs `/order/:id`, `/admin/users` vs `/admin/user/:id`. Recommendation: noun-based, consistently plural collections (`/products`, `/products/:id`, `/orders`, `/orders/:id`, `/users`, `/users/:id`); model auth actions as `/auth/login`, `/auth/logout`, `/auth/register`.

**M6 — Mutations driven by query string instead of path/body.**
`DELETE /admin/reviews?id=&productId=` and `GET /admin/reviews?id=` (`productRoute.js:21-23`, `productController.js:258-312`). Recommendation: `GET /products/:productId/reviews` and `DELETE /products/:productId/reviews/:reviewId`.

**M7 — `getSingleOrderDetails` has no ownership check.**
`backend/orderController.js:51` lets any authenticated user fetch any order by id (IDOR). Recommendation: verify `order.user === req.user._id` unless the caller is admin.

### LOW

**L1 — Auth token returned in both cookie and JSON body** (`sendToken.js:11-15`). Redundant; if the cookie is the auth mechanism, dropping the body token reduces token sprawl.

**L2 — `myOrders`/`getAllOrders` null checks are ineffective** — `Order.find()` returns `[]`, never null, so the `if (!orders)` 404 branches (`orderController.js:71,87`) are dead. An empty list should be 200 `[]`, which already happens; remove the dead checks.

**L3 — `forgotPassword` content-type mismatch.** The client sends `FormData` (`ForgotPassword.jsx:22-24`) but the action sets `Content-Type: application/json` (`userAction.js:206-216`). It currently works only because `express-fileupload` parses the multipart body. Fragile; align the client to send JSON `{ email }`.

**L4 — Versioning strategy undocumented.** The `/api/v1` prefix exists but there is no policy for what forces a `v2`. Document it (see Section 5).

**L5 — `updateProduct` assumes `req.body.logo` is always defined** (`productController.js:156` reads `.length`); throws if omitted. Overlaps with H4.

---

## 4. Recommended standard envelope

Adopt one success and one error envelope across every endpoint.

### Success
```jsonc
// Single resource
{
  "data": { "id": "...", "name": "..." },
  "meta": {}
}

// Collection (paginated)
{
  "data": [ { "id": "..." } ],
  "meta": {
    "pagination": { "page": 1, "pageSize": 12, "totalItems": 240, "totalPages": 20 }
  }
}
```

### Error
```jsonc
{
  "error": {
    "code": "VALIDATION_ERROR",        // stable machine-readable enum
    "message": "Email is required",     // human-readable
    "details": [                          // optional, field-level
      { "field": "email", "issue": "required" }
    ]
  }
}
```

### Status code conventions
| Scenario | Code |
|----------|------|
| Read / successful update | 200 |
| Resource created | 201 |
| Successful delete (no body) | 204 |
| Validation failure | 422 |
| Auth required / bad token | 401 |
| Authenticated but forbidden | 403 |
| Not found | 404 |
| Conflict (duplicate, illegal transition) | 409 |
| Unexpected | 500 |

### Resource DTOs (no raw documents)
Map `_id → id`, drop `__v`, `password`, `resetPasswordToken`, `resetPasswordExpire`. Define explicit `User`, `Product`, `Order`, `Review`, `Transaction` representations.

### Versioning policy
Keep URI versioning (`/api/v1`). Bump to `/v2` only on **breaking** changes: removing/renaming a field, changing a field type, changing status-code semantics, or changing auth requirements. Additive optional fields are non-breaking and ship within `v1`.

---

## 5. Frontend / backend contract-parity notes

The Redux layer is generally tolerant because it reads named keys, but several couplings are worth flagging:

- The client depends on `data.success` (a boolean) as the payload for profile/password/role/review/product updates (`userAction.js:158,189`, `productAction.js:184,202`). Moving to the `{ data, meta }` envelope is a **breaking** change for these reducers — they must read `data.data` (or treat 2xx as success) at the same time the server changes.
- `getProductDetails` reads `data.product` (`productAction.js:89`); `getOrderDetails` reads `data.order`; `getAllOrders` reads `data.orders`; `getPaymentStatus` reads `data.txn`. Each resource key is a separate contract point — consolidating them under `data` is breaking and must be migrated in lockstep.
- The product list reducer consumes the flat `{ products, productsCount, resultPerPage, filteredProductsCount }` shape (`productAction.js:46-51` dispatches the whole `data`). Moving pagination into `meta.pagination` is breaking for `productReducer.js`.
- `error.response.data.message` is read in every `catch` across the action files. Switching to `error.error.message` is breaking for all error handling — do this in one coordinated change with the server envelope.

**Migration ordering:** ship the server envelope behind `/api/v2` (or an opt-in header) first, migrate the action/reducer layer to the new keys, then retire the old shape. Do not flip the shape in place under `v1`.

---

## 6. Suggested remediation order

1. C1, C2, C3 — security/stability fixes; low blast radius, no client change required.
2. H1, H2, H3, H5 — auth + leak + hardening; H3 needs a quick check that admin UI does not rely on the leaked fields.
3. H4 / L5 — add validation middleware (422 + details).
4. M3, M7 — status-code and IDOR corrections.
5. M1, M2, M4 — introduce DTOs, the standard envelope, and pagination behind `/api/v2`; migrate the Redux layer (Section 5) in lockstep.
6. M5, M6 — route renaming under the new version.
7. L1, L2, L3, L4 — cleanup and documentation.
