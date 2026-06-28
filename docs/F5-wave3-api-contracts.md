# F5 Wave 3 — API Contracts (our-own-version features)

Status: design only. No handlers written. This document defines the HTTP contracts
for six features and must stay consistent with the companion schema designs
(GiftCard collection; user-embedded `savedUpi[]` / `savedCards[]`; SellerApplication,
SupportTicket, AdLead) and the vault security model.

---

## 0. House conventions (inherited, do not deviate)

These are extracted from `backend/controllers/addressController.js`,
`backend/controllers/couponController.js`, and `backend/middlewares/auth.js`.
Every contract below conforms to them.

- **Base path:** everything is mounted under `/api/v1` (see `backend/app.js`).
- **Success envelope:** `{ success: true, ...namedKeys }`. There is **no** generic
  `data` wrapper in this codebase — resources are returned under explicit named keys
  (`addresses`, `address`, `coupon`, `count`). New features follow the same naming:
  a list goes under a plural key, a single resource under a singular key.
- **Error envelope:** produced by `new ErrorHandler(message, statusCode)` →
  `{ success: false, message }`. Always `next(new ErrorHandler(...))`, never throw
  raw. All async handlers wrapped in `asyncErrorHandler`.
- **Public shapes:** every resource is run through an explicit `serialize()` whitelist.
  Never spread a raw Mongo document. `_id` is mapped to `id`; `__v` and any internal
  field (owner, tokenVersion, usedCount, redeemedBy, etc.) **never** appear in a response.
- **User-scoped ownership rule (CRITICAL):** for every user-scoped resource the owning
  user is taken **exclusively** from `req.user._id` / `req.user.id` set by
  `isAuthenticatedUser`. The client never sends an owner id, and any `userId`/`owner`
  field in a request body is ignored. Lookups for `:id` resources are always scoped
  (`{ _id: req.params.id, owner: req.user._id }` for top-level collections, or
  `user.subdoc.id(req.params.id)` for embedded subdocs) so one user can never read or
  mutate another user's row by guessing an id.
- **Embedded-list mutation pattern (from addresses):** for embedded user collections
  (UPI, cards, addresses) every **mutating** call returns the **full updated list** so
  the client can replace its local state in one shot. `POST` additionally returns the
  single created resource under its singular key. The exactly-one-default invariant is
  enforced server-side (first item is forced default; setting a new default clears the rest).
- **Status codes:** `201` on create, `200` on read / update / default-set / delete-returning-list,
  `400` on validation failure, `401` unauthenticated, `403` wrong role, `404` not found.
  `409` is used here for genuine conflicts (e.g. redeeming an already-claimed gift card).
  (Note: pure REST would use `422` for validation; this codebase has standardized on
  `400` for validation across addresses/coupons, so we keep `400` to avoid drift.)
- **Versioning:** URI-versioned under `/v1`. A field rename or removal, an envelope-key
  rename, or a status-code semantics change is **breaking** and forces `/v2`. Adding a new
  optional request field, a new response field, or a new endpoint is **non-breaking**.

### New middleware required (not yet in `backend/middlewares/auth.js`)

Two lead-capture create endpoints (`POST /seller/apply`, `POST /advertise/leads`) accept
**optional** auth: anonymous callers are allowed, but if a valid session cookie is present
the row should be linked to the user. The current `isAuthenticatedUser` hard-401s on a
missing token, so a new middleware is needed:

```js
// backend/middlewares/auth.js  (new export)
exports.attachUserIfPresent = asyncErrorHandler(async (req, res, next) => { ... })
// - no token  -> req.user stays undefined, call next() (NO 401)
// - valid token -> set req.user exactly like isAuthenticatedUser
// - invalid/expired token -> req.user undefined, call next() (treat as anonymous)
```

This is the only auth primitive the wave needs that does not already exist.

---

# Vault (user-scoped)

New route file: **`backend/routes/vaultRoute.js`**, mounted in `backend/app.js` with
`app.use('/api/v1', vault);`. Three controllers, one per sub-feature, to keep files small:
`backend/controllers/giftCardController.js`, `backend/controllers/upiController.js`,
`backend/controllers/cardController.js`.

Router lines (all in `vaultRoute.js`):

```js
const { isAuthenticatedUser } = require('../middlewares/auth');

// 3A Gift cards
router.route('/gift-cards').get(isAuthenticatedUser, listGiftCards);
router.route('/gift-cards/redeem').post(isAuthenticatedUser, redeemGiftCard);

// 3B Saved UPI
router.route('/upi').get(isAuthenticatedUser, getUpis).post(isAuthenticatedUser, addUpi);
router.route('/upi/:id').put(isAuthenticatedUser, updateUpi).delete(isAuthenticatedUser, deleteUpi);
router.route('/upi/:id/default').put(isAuthenticatedUser, setDefaultUpi);

// 3C Saved cards
router.route('/cards').get(isAuthenticatedUser, getCards).post(isAuthenticatedUser, addCard);
router.route('/cards/:id').delete(isAuthenticatedUser, deleteCard);
router.route('/cards/:id/default').put(isAuthenticatedUser, setDefaultCard);
```

---

## 3A — Gift Cards

GiftCard is a **standalone collection** (companion schema). A code exists unowned until a
user redeems it, which assigns `redeemedBy = req.user._id`. Public shape never exposes
`redeemedBy`, `_id`, or `__v`.

Public serialize:

```js
const serializeGiftCard = (g) => ({
  id: g._id, code: g.code, balance: g.balance, status: g.status, expiresAt: g.expiresAt,
});
// status ∈ 'active' | 'expired' | 'depleted'
```

### `GET /api/v1/gift-cards` — list mine + total balance
- **Auth:** required (`isAuthenticatedUser`).
- **Request body:** none.
- **Ownership:** query is `GiftCard.find({ redeemedBy: req.user._id })`. Never accept an
  owner from the client.
- **200 response:**
  ```json
  {
    "success": true,
    "count": 2,
    "totalBalance": 1500,
    "giftCards": [
      { "id": "...", "code": "FLIP-XXXX-XXXX", "balance": 1000, "status": "active", "expiresAt": "2026-12-31T00:00:00.000Z" }
    ]
  }
  ```
  `totalBalance` = sum of `balance` over **active** (non-expired, non-depleted) cards only.
- **Errors:** `401` not logged in.

### `POST /api/v1/gift-cards/redeem` — claim a code
- **Auth:** required.
- **Request body:** `{ "code": "FLIP-XXXX-XXXX" }` (string, required).
- **Ownership:** on success sets `redeemedBy = req.user._id` atomically. Use a guarded update
  (`findOneAndUpdate({ code, redeemedBy: null, ... }, { redeemedBy: req.user._id })`) so two
  users racing on the same code cannot both win.
- **201 response** (the newly claimed card, plus the refreshed list for convenience):
  ```json
  {
    "success": true,
    "giftCard": { "id": "...", "code": "FLIP-XXXX-XXXX", "balance": 500, "status": "active", "expiresAt": "..." },
    "giftCards": [ /* full list incl. the new one */ ],
    "totalBalance": 2000
  }
  ```
- **Errors:**
  - `400` — `code` missing/blank → "Please enter a gift card code".
  - `404` — no card with that code → "Invalid gift card code". (Do NOT distinguish
    "doesn't exist" vs "wrong" to avoid code enumeration — same 404 message.)
  - `409` — code exists but already redeemed (by anyone) → "This gift card has already
    been redeemed". If redeemed by the **current** user, also `409` "You have already
    redeemed this gift card".
  - `409` — card expired or depleted → "This gift card is no longer valid".
- **Controller signatures** (`backend/controllers/giftCardController.js`):
  ```js
  exports.listGiftCards  = asyncErrorHandler(async (req, res) => { ... });
  exports.redeemGiftCard = asyncErrorHandler(async (req, res, next) => { ... });
  ```

---

## 3B — Saved UPI (full CRUD, mirrors addresses)

Embedded array `savedUpi[]` on the User document (companion schema). Each entry:
`{ _id, vpa, isDefault }`. This is the exact addresses pattern applied to a single field.

Public serialize:

```js
const serializeUpi = (u) => ({ id: u._id, vpa: u.vpa, isDefault: u.isDefault });
```

VPA validation: `^[\w.\-]{2,256}@[a-zA-Z]{2,64}$` (handle@psp). Reject otherwise with `400`
"Please provide a valid UPI ID (e.g. name@bank)". Suggest a cap (`MAX_UPI = 10`) mirroring
`MAX_ADDRESSES`.

### `GET /api/v1/upi`
- **Auth:** required. **Body:** none. **Ownership:** `User.findById(req.user.id)`.
- **200:** `{ "success": true, "upis": [ { "id": "...", "vpa": "name@oksbi", "isDefault": true } ] }`

### `POST /api/v1/upi`
- **Auth:** required. **Body:** `{ "vpa": "name@oksbi" }`. (`isDefault` optional boolean;
  first entry is forced default regardless.)
- **201:**
  ```json
  { "success": true, "upi": { "id": "...", "vpa": "name@oksbi", "isDefault": true }, "upis": [ /* full list */ ] }
  ```
- **Errors:** `400` invalid/missing vpa; `400` over `MAX_UPI`; `409` (optional) duplicate vpa
  already saved → "This UPI ID is already saved".

### `PUT /api/v1/upi/:id`
- **Auth:** required. **Body:** `{ "vpa": "new@okhdfc" }`. (Default changes go through the
  dedicated endpoint, same as addresses.)
- **Ownership:** `user.savedUpi.id(req.params.id)` — scoped to the authenticated user's subdoc;
  a foreign id simply resolves to `null` → `404`.
- **200:** `{ "success": true, "upi": { ... }, "upis": [ ... ] }`
- **Errors:** `400` invalid vpa; `404` "UPI ID not found".

### `DELETE /api/v1/upi/:id`
- **Auth:** required. **Body:** none. **Ownership:** scoped subdoc lookup.
- **200:** `{ "success": true, "upis": [ /* full list, default re-promoted if needed */ ] }`
- **Errors:** `404` "UPI ID not found".
- Invariant: if the deleted entry was default and others remain, promote the first.

### `PUT /api/v1/upi/:id/default`
- **Auth:** required. **Body:** none. **Ownership:** scoped subdoc lookup.
- **200:** `{ "success": true, "upis": [ ... ] }` (target `isDefault:true`, all others false).
- **Errors:** `404` "UPI ID not found".

- **Controller signatures** (`backend/controllers/upiController.js`):
  ```js
  exports.getUpis      = asyncErrorHandler(async (req, res) => { ... });
  exports.addUpi       = asyncErrorHandler(async (req, res, next) => { ... });
  exports.updateUpi    = asyncErrorHandler(async (req, res, next) => { ... });
  exports.deleteUpi    = asyncErrorHandler(async (req, res, next) => { ... });
  exports.setDefaultUpi= asyncErrorHandler(async (req, res, next) => { ... });
  ```

---

## 3C — Saved Cards (SECURITY-CRITICAL)

Embedded array `savedCards[]` on the User document (companion schema). **Tokenized
representation only** — the server stores network-tokenized / PCI-safe metadata, never a PAN.
Each entry: `{ _id, brand, last4, expiryMonth, expiryYear, holderName, isDefault, token? }`
where `token` is the PSP card token and is **never** serialized to the client.

Public serialize:

```js
const serializeCard = (c) => ({
  id: c._id, brand: c.brand, last4: c.last4,
  expiryMonth: c.expiryMonth, expiryYear: c.expiryYear,
  holderName: c.holderName, isDefault: c.isDefault,
});
```

### >>> PAN / CVV PROHIBITION (must be enforced, not just documented) <<<

- The `POST /cards` request body MUST accept **only**:
  `{ last4, brand, expiryMonth, expiryYear, holderName }` (plus the PSP `token` if the
  tokenization flow supplies one server-side-verifiable token field).
- The full card number and CVV **never travel to this server.** Tokenization happens
  client-side against the PSP. The backend stores only the last4 + brand + expiry + token.
- The handler MUST **reject** any request whose body contains a forbidden field:
  `number`, `cardNumber`, `pan`, `card_number`, `cvv`, `cvc`, `cvc2`, `securityCode`, `pin`.
  - On detection → `400` "Card number and CVV must never be sent to the server; submit a
    payment token only." Reject (do not silently strip) so client bugs are loud in dev.
  - The `pick()` whitelist is the second line of defense: only the five allowed fields are
    ever read, so even if rejection were bypassed nothing sensitive is persisted.
- `last4` must match `^\d{4}$`; `expiryMonth` 1–12; `expiryYear` >= current year and the
  card must not be already expired; `brand` from an allowed enum
  (`visa|mastercard|amex|rupay|discover`); `holderName` non-empty trimmed string.
- There is intentionally **no PUT to edit the number** — to change a card you delete and
  re-add. Only `:id/default` mutates an existing card.

### `GET /api/v1/cards`
- **Auth:** required. **Body:** none. **Ownership:** `User.findById(req.user.id)`.
- **200:** `{ "success": true, "cards": [ { "id":"...","brand":"visa","last4":"4242","expiryMonth":12,"expiryYear":2028,"holderName":"A Kumar","isDefault":true } ] }`

### `POST /api/v1/cards`
- **Auth:** required. **Body:** `{ "last4":"4242","brand":"visa","expiryMonth":12,"expiryYear":2028,"holderName":"A Kumar" }` (+ optional PSP `token`). First card forced default.
- **201:** `{ "success": true, "card": { ... }, "cards": [ /* full list */ ] }`
- **Errors:** `400` forbidden field present (see prohibition); `400` validation
  (bad last4/expiry/brand/holderName); `400` over `MAX_CARDS`; `409` (optional) same
  `last4 + brand + expiry` already saved.

### `DELETE /api/v1/cards/:id`
- **Auth:** required. **Body:** none. **Ownership:** scoped subdoc lookup.
- **200:** `{ "success": true, "cards": [ /* full list, default re-promoted if needed */ ] }`
- **Errors:** `404` "Card not found".

### `PUT /api/v1/cards/:id/default`
- **Auth:** required. **Body:** none. **Ownership:** scoped subdoc lookup.
- **200:** `{ "success": true, "cards": [ ... ] }`
- **Errors:** `404` "Card not found".

- **Controller signatures** (`backend/controllers/cardController.js`):
  ```js
  exports.getCards      = asyncErrorHandler(async (req, res) => { ... });
  exports.addCard       = asyncErrorHandler(async (req, res, next) => { ... });
  exports.deleteCard    = asyncErrorHandler(async (req, res, next) => { ... });
  exports.setDefaultCard= asyncErrorHandler(async (req, res, next) => { ... });
  ```

---

# Lead-capture

New route file: **`backend/routes/leadRoute.js`**, mounted with `app.use('/api/v1', leads);`.
Controllers: `backend/controllers/sellerController.js`,
`backend/controllers/supportController.js`, `backend/controllers/adLeadController.js`.

Router lines (`leadRoute.js`):

```js
const { isAuthenticatedUser, authorizeRoles, attachUserIfPresent } = require('../middlewares/auth');

// 3D Sell
router.route('/seller/apply').post(attachUserIfPresent, createSellerApplication);
router.route('/seller/applications/mine').get(isAuthenticatedUser, getMySellerApplications);
router.route('/admin/seller/applications').get(isAuthenticatedUser, authorizeRoles('admin'), getAllSellerApplications);

// 3E Customer Care
router.route('/support/tickets').post(isAuthenticatedUser, createTicket).get(isAuthenticatedUser, getMyTickets);
router.route('/support/tickets/:id').get(isAuthenticatedUser, getTicket);
router.route('/support/tickets/:id/reply').post(isAuthenticatedUser, replyToTicket);

// 3F Advertise
router.route('/advertise/leads').post(attachUserIfPresent, createAdLead);
router.route('/admin/advertise/leads').get(isAuthenticatedUser, authorizeRoles('admin'), getAllAdLeads);
```

---

## 3D — Sell (SellerApplication)

Standalone collection. Optional auth on create: `user` is set from `req.user._id` **iff**
present, otherwise `null`. Client never sends the owner.

Public serialize:

```js
const serializeSellerApp = (s) => ({
  id: s._id, businessName: s.businessName, contactName: s.contactName,
  email: s.email, phone: s.phone, gstin: s.gstin, category: s.category,
  status: s.status, createdAt: s.createdAt,
});
// status ∈ 'pending' | 'reviewing' | 'approved' | 'rejected'
```

### `POST /api/v1/seller/apply`
- **Auth:** optional (`attachUserIfPresent`). If logged in, `user = req.user._id`.
- **Body:** `{ "businessName", "contactName", "email", "phone", "gstin"?, "category"? }`
  (required: businessName, contactName, email, phone). Email + 10-digit phone validated.
- **201:** `{ "success": true, "application": { ...public shape... } }`
- **Errors:** `400` missing/invalid required fields.

### `GET /api/v1/seller/applications/mine`
- **Auth:** required. **Ownership:** `find({ user: req.user._id })`. (Anonymous applications
  are not retrievable here — there is no session to key them to; that is acceptable.)
- **200:** `{ "success": true, "count": n, "applications": [ ... ] }`
- **Errors:** `401`.

### `GET /api/v1/admin/seller/applications` (optional, admin)
- **Auth:** required + `authorizeRoles('admin')`.
- **Query (optional):** `?status=pending` filter.
- **200:** `{ "success": true, "count": n, "applications": [ ...public shape... ] }`
  (admin list still uses the whitelist serialize; do not dump raw docs).
- **Errors:** `401`, `403`.

- **Controller signatures** (`backend/controllers/sellerController.js`):
  ```js
  exports.createSellerApplication  = asyncErrorHandler(async (req, res, next) => { ... });
  exports.getMySellerApplications  = asyncErrorHandler(async (req, res) => { ... });
  exports.getAllSellerApplications = asyncErrorHandler(async (req, res) => { ... });
  ```

---

## 3E — Customer Care (SupportTicket)

Standalone collection, **always** auth'd. `user = req.user._id` on create. `:id` reads are
**owner-only**: scoped lookup `findOne({ _id: req.params.id, user: req.user._id })` so a user
cannot read another user's ticket by id (returns `404`, not `403`, to avoid leaking existence).

Public serialize:

```js
const serializeTicket = (t) => ({
  id: t._id, subject: t.subject, category: t.category, status: t.status,
  messages: t.messages.map((m) => ({
    id: m._id, body: m.body, author: m.authorRole, createdAt: m.createdAt,
  })),
  createdAt: t.createdAt, updatedAt: t.updatedAt,
});
// status ∈ 'open' | 'pending' | 'resolved' | 'closed'
// authorRole ∈ 'user' | 'agent'  (never expose the agent's user id)
```

### `POST /api/v1/support/tickets`
- **Auth:** required. **Body:** `{ "subject", "category"?, "message", "orderId"? }`
  (required: subject, message). `orderId`, if present, is validated to belong to the user.
- **201:** `{ "success": true, "ticket": { ...public shape, messages: [ first message ] } }`
- **Errors:** `400` missing subject/message; `404`/`400` if `orderId` is not the user's.

### `GET /api/v1/support/tickets`
- **Auth:** required. **Ownership:** `find({ user: req.user._id })`, newest first.
- **200:** `{ "success": true, "count": n, "tickets": [ ...public shape... ] }`
  (list MAY omit `messages` for payload size — document whichever; default: include only the
  latest message or a `messageCount`. Recommended: list returns ticket head without `messages`,
  detail returns full thread.)
- **Errors:** `401`.

### `GET /api/v1/support/tickets/:id` (owner-only)
- **Auth:** required. **Ownership:** scoped `findOne({ _id, user: req.user._id })`.
- **200:** `{ "success": true, "ticket": { ...full thread... } }`
- **Errors:** `401`; `404` "Ticket not found" (also returned when the ticket exists but
  belongs to someone else — no existence leak).

### `POST /api/v1/support/tickets/:id/reply` (optional)
- **Auth:** required. **Ownership:** scoped lookup. **Body:** `{ "message": "..." }`.
- Appends `{ body, authorRole: 'user', createdAt }`; may flip `status` open→pending.
- **201:** `{ "success": true, "ticket": { ...full thread incl. new message... } }`
- **Errors:** `400` empty message; `404` not found / not owner; `409` (optional) replying to a
  `closed` ticket → "This ticket is closed".

- **Controller signatures** (`backend/controllers/supportController.js`):
  ```js
  exports.createTicket  = asyncErrorHandler(async (req, res, next) => { ... });
  exports.getMyTickets  = asyncErrorHandler(async (req, res) => { ... });
  exports.getTicket     = asyncErrorHandler(async (req, res, next) => { ... });
  exports.replyToTicket = asyncErrorHandler(async (req, res, next) => { ... });
  ```

---

## 3F — Advertise (AdLead)

Standalone collection. Optional auth on create, identical pattern to seller apply.

Public serialize:

```js
const serializeAdLead = (l) => ({
  id: l._id, companyName: l.companyName, contactName: l.contactName,
  email: l.email, phone: l.phone, budget: l.budget, goals: l.goals,
  status: l.status, createdAt: l.createdAt,
});
// status ∈ 'new' | 'contacted' | 'closed'
```

### `POST /api/v1/advertise/leads`
- **Auth:** optional (`attachUserIfPresent`). `user = req.user?._id ?? null`.
- **Body:** `{ "companyName", "contactName", "email", "phone", "budget"?, "goals"? }`
  (required: companyName, contactName, email, phone). Email + phone validated.
- **201:** `{ "success": true, "lead": { ...public shape... } }`
- **Errors:** `400` missing/invalid required fields.

### `GET /api/v1/admin/advertise/leads` (optional, admin)
- **Auth:** required + `authorizeRoles('admin')`. **Query (optional):** `?status=new`.
- **200:** `{ "success": true, "count": n, "leads": [ ...public shape... ] }`
- **Errors:** `401`, `403`.

- **Controller signatures** (`backend/controllers/adLeadController.js`):
  ```js
  exports.createAdLead = asyncErrorHandler(async (req, res, next) => { ... });
  exports.getAllAdLeads= asyncErrorHandler(async (req, res) => { ... });
  ```

---

## Ownership-enforcement checklist (every place it must be enforced)

| Endpoint | How owner is determined | Foreign-id behavior |
|---|---|---|
| `GET /gift-cards` | `find({ redeemedBy: req.user._id })` | n/a — never lists others' cards |
| `POST /gift-cards/redeem` | sets `redeemedBy = req.user._id` via guarded atomic update | race-safe; `409` if already claimed |
| all `/upi*` | `User.findById(req.user.id)` + `user.savedUpi.id(:id)` | foreign id → `null` → `404` |
| all `/cards*` | `User.findById(req.user.id)` + `user.savedCards.id(:id)` | foreign id → `null` → `404` |
| `POST /seller/apply` | `req.user?._id ?? null` (optional) | client `user` field ignored |
| `GET /seller/applications/mine` | `find({ user: req.user._id })` | only own rows |
| `POST /support/tickets` | `user = req.user._id` | client `user` field ignored |
| `GET /support/tickets` | `find({ user: req.user._id })` | only own rows |
| `GET /support/tickets/:id` | `findOne({ _id, user: req.user._id })` | foreign/other → `404` (no existence leak) |
| `POST /support/tickets/:id/reply` | scoped lookup | foreign/other → `404` |
| `POST /advertise/leads` | `req.user?._id ?? null` (optional) | client `user` field ignored |
| admin lists | `authorizeRoles('admin')` | `403` for non-admin |

**Universal rule:** no endpoint trusts an owner/user id from the request body, query, or
params for authorization. The only authority is `req.user` from the auth middleware.

---

## File-change summary (for the implementation wave — out of scope here)

New files:
- `backend/routes/vaultRoute.js`
- `backend/routes/leadRoute.js`
- `backend/controllers/giftCardController.js`
- `backend/controllers/upiController.js`
- `backend/controllers/cardController.js`
- `backend/controllers/sellerController.js`
- `backend/controllers/supportController.js`
- `backend/controllers/adLeadController.js`

Edits:
- `backend/middlewares/auth.js` — add `attachUserIfPresent` (optional auth).
- `backend/app.js` — `require` + `app.use('/api/v1', vault)` and `app.use('/api/v1', leads)`,
  mounted **before** the `/api/*` 404 fallback.

Models (companion agents): `GiftCard` collection; `savedUpi[]` / `savedCards[]` embedded on
User; `SellerApplication`, `SupportTicket`, `AdLead` collections.
