# F5 Wave 3 — Payment Vault Schemas: Gift Cards, Saved UPI, Saved Cards

Design spec only. **No application code is changed by this document.** All three
features are additive (one new collection + two new user-embedded arrays). No
migration, no backfill, no schema-version field — see "Migration" at the end.

These are **OUR-OWN-VERSION demo instruments**. There is no real payment rail, no
real money movement, no external PSP. Everything below is mock stored-value /
display-token data.

## Targets

| Feature | Storage | New target |
| --- | --- | --- |
| 3A Gift Cards | **Standalone `GiftCard` collection** | new `backend/models/giftCardModel.js` |
| 3B Saved UPI | **User-embedded** `savedUpi: [upiSchema]` | add subdoc + array to `backend/models/userModel.js` |
| 3C Saved Cards | **User-embedded** `savedCards: [cardSchema]` | add subdoc + array to `backend/models/userModel.js` |

## Conventions inherited (must match)

From `addressController.js` and `couponModel.js`, the house style is:

- **`serialize()` exposes `id`, never `_id`/`__v`.** Map fields explicitly; never
  spread the raw doc (so internal fields can't leak — same rule the coupon
  `available` endpoint follows).
- **Mutating endpoints return the full updated list** (`addresses: [...]`), not
  just the one changed item.
- **Caps enforced in the controller**, not the schema (addresses cap at 10 in
  `addressController`, not in `addressSchema`).
- **Exactly-one-`isDefault` invariant** maintained controller-side: first entry is
  forced default; setting a new default clears the others; deleting the default
  promotes index 0.
- **Code-based instruments** (coupon) use a top-level `unique`, `uppercase`,
  `trim` String `code` plus a secondary index on `expiresAt`.

---

# 3A — Gift Cards (standalone `GiftCard` collection)

## Embed vs. collection decision: STANDALONE COLLECTION

Same reasoning that makes `Coupon` a collection rather than an embedded array:

1. **Independent lifecycle.** A gift card exists and is created (by an
   admin/system) *before* any user owns it. `owner` is null until claimed. It
   cannot be born inside a user document because at creation time there is no user
   to embed it in.
2. **Mutable balance counter.** A gift card carries a `balance` that decrements as
   it is spent — a hot, independently-updated field. Embedding it in the user doc
   would force a full-user-document write for every balance change and create
   write contention on the user document. A standalone doc is the unit of update.
3. **Look-up by code, not by owner.** The primary read is "redeem code `X`", a
   global lookup by a unique human code (`{ code }`), exactly like coupon apply.
   You cannot index-serve that from inside user documents.
4. **Many-to-one over time / transferability.** A card's owner can change (claim).
   Reference (`owner: ObjectId ref User`, nullable) models this cleanly; embedding
   does not.

This is a textbook *reference* case: unbounded set, independent lifecycle, lookup
by its own key. Mirror the coupon model.

## Access patterns (drives the index set)

| # | Query | Filter / sort | Index that serves it | Access path |
| --- | --- | --- | --- | --- |
| GC-1 | Redeem / claim a code | `findOne({ code })` | `unique` on `code` (inline) | index seek (1 doc) |
| GC-2 | List my gift cards | `find({ owner: userId })` sort `createdAt:-1` | compound `{ owner: 1, createdAt: -1 }` | index scan, owner-bounded |
| GC-3 | Sum my balance | same docs as GC-2, sum `balance` app-side or `$group` | reuses GC-2 index for the match | index scan then in-memory sum |
| GC-4 | Expiry sweep (optional, demo) | `find({ status:'active', expiresAt:{ $lt: now } })` | `{ expiresAt: 1 }` (coupon parity) | index range scan |

GC-2 is the load-bearing one: never `find({})` and filter in app code. The
`{ owner: 1, createdAt: -1 }` compound is equality-on-`owner` then sort-on-
`createdAt`, the correct equality→sort field order.

## Mongoose definition (paste-ready) — `backend/models/giftCardModel.js`

```js
const mongoose = require('mongoose');

const giftCardSchema = new mongoose.Schema({
    // Human-readable redeemable code. Unique, uppercase, trimmed — coupon parity.
    code: {
        type: String,
        required: [true, 'Gift card code is required'],
        unique: true,
        uppercase: true,
        trim: true,
        minlength: 8,
        maxlength: 24,
    },
    // Face value at issuance (rupees, integer). Immutable after creation.
    initialBalance: {
        type: Number,
        required: true,
        min: 1,
    },
    // Current spendable balance. Starts == initialBalance. DEMO: never actually
    // decremented by a payment rail in this wave; see "Atomicity" below.
    balance: {
        type: Number,
        required: true,
        min: 0,
    },
    currency: {
        type: String,
        default: 'INR',
        enum: ['INR'],          // single-currency demo; enum locks it down
        uppercase: true,
        trim: true,
    },
    // Null until a user claims the code. Reference, not embed (see decision).
    owner: {
        type: mongoose.Schema.ObjectId,
        ref: 'User',
        default: null,
    },
    status: {
        type: String,
        enum: ['active', 'redeemed', 'expired'],
        default: 'active',
    },
    expiresAt: {
        type: Date,
        required: true,
    },
    createdAt: {
        type: Date,
        default: Date.now,
    },
});

// GC-2 / GC-3: "list my gift cards", newest first. Equality(owner) -> sort(createdAt).
giftCardSchema.index({ owner: 1, createdAt: -1 });
// GC-4: optional expiry sweep + "soonest expiring" admin views (coupon parity).
giftCardSchema.index({ expiresAt: 1 });
// `code` unique index is declared inline via `unique: true`.

module.exports = mongoose.model('GiftCard', giftCardSchema);
```

## serialize() public shape

```js
// Public shape: expose `id`, never `_id`/`__v`. `owner` is intentionally NOT
// exposed (it is always the requesting user on the "my cards" path; on the
// claim path the client already knows it is theirs).
const serialize = (g) => ({
    id: g._id,
    code: g.code,
    initialBalance: g.initialBalance,
    balance: g.balance,
    currency: g.currency,
    status: g.status,
    expiresAt: g.expiresAt,
    createdAt: g.createdAt,
});
```

## Validation rules

- `code`: 8–24 chars, uppercase, trimmed, unique. Generate server-side (e.g.
  `crypto.randomBytes` → base32) so codes are non-guessable; never accept a
  client-chosen code on claim other than to look it up.
- `initialBalance`: integer ≥ 1.
- `balance`: integer ≥ 0; on creation must equal `initialBalance` (enforce in the
  controller, not the schema — schema can't reference a sibling at default time
  cleanly across update paths).
- `currency`: enum `['INR']`.
- `expiresAt`: required future date; on claim/redeem reject if `expiresAt < now`
  (and flip `status` to `'expired'`).
- `status` transitions (controller-enforced): `active → redeemed` (balance hits 0
  or fully claimed-and-spent in a richer version), `active → expired` (past
  `expiresAt`). No transition out of `redeemed`/`expired`.

## User flows

### (a) Redeem / claim a gift-card code — `POST /api/v1/giftcards/claim { code }`

DEMO semantics: **no money movement.** Claiming only *attaches ownership*.

1. Normalize `code` → `String(code).trim().toUpperCase()`.
2. `GiftCard.findOne({ code })`. 404 if absent.
3. Reject if `status !== 'active'` (already redeemed/expired) → 400.
4. Reject if `expiresAt < now`; opportunistically set `status='expired'` → 400.
5. Reject if already owned by *another* user (`owner` set and `!owner.equals(req.user.id)`) → 409. (Idempotent if already owned by the same user.)
6. Set `owner = req.user.id`, `save()`. No balance change.
7. Return `serialize(card)`.

### (b) List my gift cards + total balance — `GET /api/v1/giftcards`

```js
const cards = await GiftCard.find({ owner: req.user.id })
    .sort({ createdAt: -1 })
    .lean();                       // read-only list, lean is fine
const totalBalance = cards.reduce((s, c) => s + (c.balance || 0), 0);
res.status(200).json({
    success: true,
    giftCards: cards.map(serialize),
    totalBalance,                  // INR; single-currency demo so a scalar is correct
});
```

`totalBalance` is computed at read time, NOT denormalized onto the user. Reason:
it changes whenever any card balance changes; a stored aggregate would need
synchronous fan-in updates and could drift. The card set per user is small
(bounded by how many a demo user claims), so the read-time sum is cheap and
always correct.

## Atomicity concern on `balance` (even though demo)

Stated explicitly as required:

- **Even in this demo, never read-modify-write `balance` in application code**
  (`card.balance = card.balance - amount; await card.save()`). Two concurrent
  spends can both read the old value and double-spend (lost update). MongoDB gives
  you per-document atomic operators — **use a conditional `$inc`**:

  ```js
  // Authoritative, race-safe debit (for whenever spend is implemented):
  const updated = await GiftCard.findOneAndUpdate(
      { _id: cardId, status: 'active', balance: { $gte: amount } },
      { $inc: { balance: -amount } },
      { new: true }
  );
  if (!updated) throw new ErrorHandler('Insufficient gift-card balance', 400);
  ```

  The `balance: { $gte: amount }` guard in the *filter* is what prevents
  overdraft: the decrement and the sufficiency check are one atomic document
  operation. This is the exact pattern the coupon model uses for `usedCount`
  (atomic `$inc` at placement, not a read-then-write).
- A single gift card is a single document, so **one card's debit needs no
  multi-document transaction.** A transaction would only be needed if a single
  checkout split payment across a gift card *and* mutated an order doc and needed
  all-or-nothing — out of scope this wave (no spend path yet).
- **Hot-document note:** a single gift card spent rapidly is a hot document. Demo
  scale makes this a non-issue, but the `$inc` pattern is what keeps it correct
  under contention; flagged so a future spend feature doesn't regress to
  read-modify-write.

---

# 3B — Saved UPI (user-embedded `savedUpi: [upiSchema]`)

## Embed vs. reference decision: EMBED

- **Read together, always.** Saved UPI handles are only ever read as part of "my
  saved payment methods" for the owning user — the exact `addresses` access
  pattern. Never queried globally, never by VPA across users.
- **Bounded.** Capped at 10 (controller-enforced, addresses parity). A 10-element
  array of tiny subdocs is nowhere near the 16MB document ceiling and has no
  unbounded-growth risk.
- **Same lifecycle as the user.** Deleted with the user; no independent existence.

This is the canonical *embed* case (read together + bounded + shared lifecycle),
identical to `addresses`. Mirror it exactly.

## Access patterns

| # | Query | Index | Access path |
| --- | --- | --- | --- |
| UPI-1 | List my UPI | `User.findById(req.user.id)` | `_id` (default) — already loaded with user | single-doc fetch |
| UPI-2 | add/update/delete/setDefault | same single-doc load + `subdoc.id()` | `_id` | single-doc fetch + `save()` |

**No new index.** `savedUpi` is never a filter or sort key — it rides along on the
existing by-`_id` user fetch. Adding a secondary index would be waste (an index
without a query, per the house rule).

## Mongoose definition (paste-ready) — add to `backend/models/userModel.js`

```js
// Saved UPI handle (VPA). Demo only — a VPA is a public payment ADDRESS, not a
// secret/credential, so storing the handle is safe. Mirrors addressSchema:
// embedded, capped in controller, exactly-one isDefault.
const upiSchema = new mongoose.Schema({
    // Virtual Payment Address, e.g. "name@bank". Stored lowercase, trimmed.
    vpa: {
        type: String,
        required: [true, 'UPI ID (VPA) is required'],
        trim: true,
        lowercase: true,
        // local-part@handle : letters/digits/.-_ then @ then alpha bank handle.
        match: [/^[a-z0-9.\-_]{2,256}@[a-z]{2,64}$/i, 'Please enter a valid UPI ID (name@bank)'],
    },
    isDefault: { type: Boolean, default: false },
});
```

Then add the array to `userSchema` (additive field):

```js
    // Saved UPI handles (capped in the controller). Exactly one isDefault.
    savedUpi: [upiSchema],
```

## serialize() public shape

```js
const serialize = (u) => ({
    id: u._id,
    vpa: u.vpa,
    isDefault: u.isDefault,
});
```

## Validation rules

- `vpa`: required; regex `^[a-z0-9.\-_]{2,256}@[a-z]{2,64}$` (case-insensitive),
  trimmed + lowercased. Exactly one `@`. No spaces.
- Duplicate guard (controller): reject adding a `vpa` already present for that user
  (case-insensitive) → 400. The cap and dedupe are controller responsibilities,
  matching the addresses template.
- Cap: `MAX_UPI = 10`, enforced in controller before push (addresses parity).

## Default-invariant handling (copy from addressController)

- First entry pushed is forced `isDefault = true`.
- Adding with `isDefault === true` clears the others first.
- `setDefault`: clear all, set the chosen one.
- Delete: if the removed entry was default and entries remain, promote index 0.

Endpoints mirror addresses 1:1 (`GET /upi`, `POST /upi`, `PUT /upi/:id`,
`DELETE /upi/:id`, `PUT /upi/:id/default`), each returning the full
`savedUpi: [...]` list.

---

# 3C — Saved Cards (user-embedded `savedCards: [cardSchema]`) — SECURITY-CRITICAL

## THE GUARDRAIL (read this first)

**This is a TOKEN-ONLY display vault. The schema is physically incapable of
holding a full PAN (card number) or CVV — there is NO field that could hold
either, by design.** The only persisted card data are non-sensitive *display
tokens*: `last4`, `brand`, expiry, holder name. These are exactly what a payment
processor returns to a merchant for display; they are not secret and cannot be
used to charge a card on their own.

Concretely, the schema MUST NOT contain — now or ever — any of:
`cardNumber`, `pan`, `number`, `cvv`, `cvc`, `cvv2`, `pin`, `cardNumberEncrypted`,
`fullNumber`, or any free-form string field that an integrator could repurpose to
stash a PAN. **`last4` is constrained to exactly 4 digits so it cannot smuggle a
full PAN even by accident** (see validation). If a future PR adds such a field,
that PR must be rejected in review — this is a hard architectural constraint, not
a preference.

### The full card number must NEVER reach the server

This is a constraint the **api-architect and frontend MUST honor**:

1. The full card number (PAN) and CVV are entered **client-side only** and stay in
   the browser. They are used to *derive* `last4` (last 4 chars of the PAN) and
   `brand` (from the IIN/BIN prefix) **in the client**.
2. The client sends **only** `{ last4, brand, expiryMonth, expiryYear,
   holderName, isDefault }` to the server. The raw PAN/CVV are **never** placed in
   any request body, query string, log, or header.
3. The server has **no endpoint and no field** that accepts a full PAN or CVV. If
   one ever appears in a request body, the controller must drop it on the floor
   (whitelist-`pick()` only the six fields above — never spread `req.body`).
4. CVV is never stored by anyone, ever (even real PCI vaults don't store CVV).
   There is no CVV field here at all.

Because we never receive or store the PAN/CVV, this demo vault is **out of PCI-DSS
storage scope by construction** — the safest possible posture for a demo.

## Embed vs. reference decision: EMBED

Same rationale as Saved UPI: read together with the user, bounded (capped at 10),
shared lifecycle, never queried globally or by any card field across users. The
stored payload is tiny (a handful of short scalars), far from the 16MB ceiling.
Embed, mirroring `addresses`.

## Access patterns

| # | Query | Index | Access path |
| --- | --- | --- | --- |
| CARD-1 | List my cards | `User.findById(req.user.id)` | `_id` (default) | single-doc fetch |
| CARD-2 | add/update/delete/setDefault | single-doc load + `subdoc.id()` | `_id` | single-doc fetch + `save()` |

**No new index** — same justification as UPI. Never a filter/sort key.

## Mongoose definition (paste-ready) — add to `backend/models/userModel.js`

```js
// Saved CARD — TOKEN-ONLY DISPLAY VAULT. Demo only.
// SECURITY GUARDRAIL: this subdocument stores ONLY non-sensitive display tokens.
// There is intentionally NO field for the full card number (PAN) and NO field for
// CVV/CVC/PIN, and there must never be one. The full PAN/CVV are derived and
// discarded CLIENT-SIDE; only the tokens below ever reach the server.
const cardSchema = new mongoose.Schema({
    // Last 4 digits ONLY. Constrained to exactly 4 digits so it is physically
    // incapable of holding a full PAN. String (preserves leading zeros).
    last4: {
        type: String,
        required: [true, 'Card last4 is required'],
        trim: true,
        match: [/^\d{4}$/, 'last4 must be exactly 4 digits'],
    },
    // Derived client-side from the IIN/BIN. Enum locks the allowed set.
    brand: {
        type: String,
        required: [true, 'Card brand is required'],
        lowercase: true,
        trim: true,
        enum: ['visa', 'mastercard', 'rupay', 'amex'],
    },
    expiryMonth: {
        type: Number,
        required: [true, 'Expiry month is required'],
        min: 1,
        max: 12,
    },
    // 4-digit year. Lower bound validated in the controller against the CURRENT
    // year at request time (a schema-static min would rot over time).
    expiryYear: {
        type: Number,
        required: [true, 'Expiry year is required'],
        min: 2000,
        max: 2099,
    },
    holderName: {
        type: String,
        required: [true, 'Card holder name is required'],
        trim: true,
        maxlength: 100,
    },
    isDefault: { type: Boolean, default: false },
}, { _id: true });
```

Then add the array to `userSchema` (additive field):

```js
    // Saved cards — TOKEN-ONLY display vault (capped in controller, one isDefault).
    // NEVER stores PAN or CVV. See cardSchema guardrail.
    savedCards: [cardSchema],
```

## serialize() public shape — NEVER expose anything beyond the tokens

```js
// Public shape: expose `id`, never `_id`/`__v`. There is nothing sensitive to
// hide here because nothing sensitive is stored — but we still whitelist
// explicitly (never spread the raw subdoc) so the contract is locked.
const serialize = (c) => ({
    id: c._id,
    last4: c.last4,
    brand: c.brand,
    expiryMonth: c.expiryMonth,
    expiryYear: c.expiryYear,
    holderName: c.holderName,
    isDefault: c.isDefault,
});
```

A display label like `•••• 1234` should be built **client-side** from `last4`; do
not store a pre-masked full number (there is no full number to mask).

## Validation rules

- `last4`: **exactly** `^\d{4}$`. This is both a format rule and the structural
  guardrail against PAN storage.
- `brand`: enum `['visa','mastercard','rupay','amex']`, lowercased.
- `expiryMonth`: integer 1–12.
- `expiryYear`: 4-digit; **controller** check `expiryYear >= currentYear`, and if
  `expiryYear === currentYear` then `expiryMonth >= currentMonth` (reject already-
  expired cards) → 400. Schema keeps a loose `min:2000/max:2099` sanity bound;
  the live "not in the past" rule lives in the controller because "current year"
  is request-time data, not a static schema value.
- `holderName`: required, trimmed, ≤ 100 chars.
- **Whitelist `pick()`** — the controller must build the persisted object from
  exactly the six allowed keys and never `Object.assign(card, req.body)` /
  spread, so a stray `cardNumber`/`cvv` in the body can never be written.
- Cap: `MAX_CARDS = 10`, enforced in controller before push (addresses parity).

## Default-invariant handling (copy from addressController)

Identical to UPI/addresses: first card forced default; new default clears others;
`setDefault` clears all then sets one; delete-default promotes index 0. Each
mutating endpoint returns the full `savedCards: [...]` list (token shape only).

---

# Migration / backfill — NONE required for any of the three

- **3A Gift Cards:** brand-new standalone collection. Nothing to migrate; cards
  come into existence via the create/seed path. Existing data untouched.
- **3B Saved UPI / 3C Saved Cards:** purely additive embedded arrays on
  `userSchema`. Existing user documents simply lack the keys; Mongoose reads a
  missing array field as `[]` (or `undefined`, normalized to `[]` on first
  access), so every existing read and `findByIdAndUpdate` keeps working. No
  reshaping of existing data, so **no schema-version field is needed** (the
  schema-versioning pattern is only for in-place transformation of existing
  documents — not the case here).
- Validators only fire for paths present in an update payload, so existing users
  who never touch these features never trip the new required-field rules.

# Integrity gaps MongoDB will NOT enforce (owned by controllers)

1. **Exactly-one-`isDefault`** across `savedUpi` and `savedCards` — application
   invariant, identical to `addresses`. Not expressible as a Mongo constraint.
2. **Caps (10)** on both embedded arrays and dedupe of UPI VPAs — controller-side.
3. **Gift card `balance == initialBalance` at creation** and **status transition
   legality** — controller-side.
4. **Gift card overdraft / lost-update** — must use the conditional `$inc`
   pattern (filter guard `balance: { $gte: amount }`), never read-modify-write.
   Single document, so no transaction needed for a single-card debit.
5. **`owner` referential consistency** on `GiftCard` — Mongo won't cascade. If a
   user is deleted, their claimed cards keep a dangling `owner`. For this demo,
   acceptable (cards are listed by owner; orphaned cards just stop being listed).
   Flagged, not fixed.
6. **PAN/CVV exclusion** — enforced structurally (no field exists) AND by
   whitelist `pick()` in the controller. Both layers required.

# Prioritized remediation / build checklist

1. **(Security, P0)** Implement `savedCards` controller with whitelist `pick()` of
   the six token fields only; never spread `req.body`. Confirm no route/body ever
   carries `cardNumber`/`cvv`. This is the load-bearing guardrail.
2. **(P0)** `last4` regex `^\d{4}$` and `brand`/expiry validation wired before
   push; reject expired cards using request-time year/month.
3. **(P1)** Gift card claim/list endpoints with the `{ owner: 1, createdAt: -1 }`
   index; total balance computed at read time.
4. **(P1)** Any future gift-card spend path MUST use conditional `$inc`; add a
   review note so it can't regress to read-modify-write.
5. **(P1)** UPI/card default-invariant + cap + dedupe logic copied verbatim from
   `addressController` (first=default, setDefault clears others, delete promotes
   index 0).
6. **(P2)** Optional gift-card expiry sweep using the `{ expiresAt: 1 }` index, or
   a TTL index ONLY if you want hard deletion (do not TTL-delete if you want
   expired cards to remain visible as `status:'expired'` — prefer the status flip
   over physical TTL removal for this demo).
