# F5 Wave 3 — Account Vault Security Model

**Scope:** Saved Cards, Saved UPI, Gift Cards (demo / portfolio features).
**Status:** Design only — no code in this document is merged. This is the
enforceable security contract that the implementing agents and the final
security gate must satisfy before any vault code merges.

## 0. Threat model & non-negotiable principle

These are **demo** features. The hard requirement from the project plan:

> Store ONLY non-sensitive display tokens. ZERO real-payment / PCI exposure.

That means the system is designed so that **even a full database dump leaks
nothing that can move money or be replayed against a real card network.** We
store the kind of data that is already printed on a receipt (last 4 digits,
brand, a VPA handle) — never anything that authorizes a charge.

Trust boundary: every byte in `req.body`, `req.params`, `req.query`, and
`req.cookies` is attacker-controlled until validated. The client is not a
trusted validator — the prior wave proved this (see §2.4: a display *mask*
passed the PAN regex and could have overwritten the stored value). All guards
below are **server-side**.

STRIDE highlights this model addresses:

| Threat | Vector | Control (section) |
|---|---|---|
| Information disclosure | PAN/CVV ever reaching DB or logs | §1 forbidden-data reject-list |
| Tampering | object/array injection past `typeof` checks | §2.3 |
| Tampering | masked display value round-tripped into storage | §2.4 |
| Elevation / IDOR | reading/deleting another user's card or gift card | §3 |
| Spoofing / DoS | gift-card code brute force, double-claim race | §4 |
| Information disclosure | `_id`/`owner`/internal fields in responses | §5 |

---

## 1. FORBIDDEN DATA — what the server must NEVER accept or store

### 1.1 The persisted shapes (the ONLY fields that may exist)

Saved Card subdocument (embedded in `User.savedCards`):

```
{ last4, brand, expiryMonth, expiryYear, holderName, isDefault }
```

Saved UPI subdocument (embedded in `User.savedUpi`):

```
{ vpa, isDefault }
```

Gift Card (standalone collection):

```
{ code, balance, currency, owner, status, createdAt, redeemedAt }
```

No other field is permitted to be persisted. The Mongoose schemas MUST be
declared with `{ strict: true }` (the default — do **not** override it) so
unknown keys are silently dropped by Mongoose. But schema-strictness is the
*last* line, not the first — see 1.2.

### 1.2 The reject-list (primary guard, before any DB call)

The server MUST **reject the entire request** (HTTP 400, generic message) if
the body of a Saved-Card create/update contains ANY of the following keys, at
any nesting depth. This is defense-in-depth: we do not "strip and continue"
(silent stripping hides client bugs and attacker probing); we fail loud and
refuse to process a request that even *mentions* sensitive payment data.

Forbidden key names (case-insensitive, match on normalized key):

```
number, cardnumber, card_number, pan, primaryaccountnumber,
cvv, cvc, cvv2, csc, cid, securitycode, security_code,
track, track1, track2, magstripe, magneticstripe, magnetic_stripe,
pin, fullexpiry, expiry, exp,           // full "MM/YY+PAN" combos & ambiguous expiry blobs
iin, bin,                                // issuer/bank identification number = first 6 of PAN
emv, cryptogram, arqc, dukpt
```

Reference guard (to live in a shared `vaultGuards.js`, called first in every
Saved-Card controller):

```js
const FORBIDDEN_CARD_KEYS = new Set([
  'number','cardnumber','card_number','pan','primaryaccountnumber',
  'cvv','cvc','cvv2','csc','cid','securitycode','security_code',
  'track','track1','track2','magstripe','magneticstripe','magnetic_stripe',
  'pin','fullexpiry','expiry','exp','iin','bin','emv','cryptogram','arqc','dukpt',
]);

// Recursively scan keys so a nested { meta: { cvv } } can't smuggle data in.
function assertNoForbiddenKeys(obj, depth = 0) {
  if (depth > 6 || obj === null || typeof obj !== 'object') return;
  for (const key of Object.keys(obj)) {
    const norm = key.toLowerCase().replace(/[^a-z0-9]/g, '');
    if (FORBIDDEN_CARD_KEYS.has(norm)) {
      // Generic message — never echo the offending key or value back.
      throw new ErrorHandler('Invalid payment data', 400);
    }
    assertNoForbiddenKeys(obj[key], depth + 1);
  }
}
```

> Rationale for "reject, not strip": a legitimate demo client never sends these
> keys. Their presence means either a broken client or an attacker probing what
> the server stores. Either way, refusing is correct and gives us a clean
> signal to log (§4.4) without storing the value.

### 1.3 Content-level forbidden data (not just key names)

A field with an innocent *name* can still carry forbidden data in its *value*.
Specifically, `last4`, `holderName`, and `vpa` must be rejected if their value
looks like a full or partial card number:

- After validation (§2), assert no accepted string field matches a PAN-shaped
  pattern: `/\b\d{12,19}\b/` (a run of 12–19 digits). A `holderName` of
  `"4111 1111 1111 1111"` must be rejected.
- This runs *after* the per-field validators, as a final cross-field sweep.

### 1.4 Never log raw vault bodies

`req.body` for vault endpoints MUST never be passed to a logger. If request
logging exists, vault routes are added to a redaction allowlist (log method +
path + status + user id only). A CVV that is rejected in 1.2 must not then leak
via an error log of the body.

---

## 2. INPUT VALIDATION — exact, allowlist rules

All validators live in the shared `vaultGuards.js` and run **after**
`assertNoForbiddenKeys`. Every rule is allowlist (define what is valid, reject
everything else). Every field validator begins with an explicit
`typeof === 'string'` (or `=== 'number'`) check — see §2.3 for why this is
load-bearing, not cosmetic.

### 2.1 Saved Card fields

| Field | Rule | Notes |
|---|---|---|
| `last4` | `typeof === 'string'` AND `/^\d{4}$/.test(v)` — **exact 4, anchored** | See 2.2: must reject a longer string, never truncate it |
| `brand` | `typeof === 'string'` AND `BRAND_ALLOWLIST.has(v.toLowerCase())` | `['visa','mastercard','amex','rupay','discover','diners']` — closed set |
| `expiryMonth` | `Number.isInteger(v)` AND `1 <= v <= 12` | reject string `"04"`? Accept only if you `Number()` it explicitly and re-check integer & range; prefer requiring a number |
| `expiryYear` | `Number.isInteger(v)` AND `2000 <= v <= currentYear + 25` | bound the upper end (no year 9999999) |
| expiry combined | `expiryYear > nowYear OR (expiryYear === nowYear AND expiryMonth >= nowMonth)` | **not in the past**; compute `now` server-side |
| `holderName` | `typeof === 'string'`, `1..60` chars after `trim()`, charset `/^[\p{L}\p{M}.'\- ]+$/u` | letters/marks/space/`.'-` only; no digits (also caught by 1.3) |
| `isDefault` | `typeof === 'boolean'` only | never accept `"true"` / `1` / `[]` |

`BRAND_ALLOWLIST` is matched case-insensitively but **stored normalized**
(lowercase) so output is consistent and an attacker can't store
`"Visa​"` variants.

### 2.2 The "longer string truncated" trap (explicit)

A naive implementation does `last4 = String(body.last4).slice(-4)`. That
**accepts a full PAN** and silently keeps its last 4 — meaning the server
*received and processed* a full card number. This is forbidden.

Rule: validate the **whole** input against `/^\d{4}$/` (anchored `^...$`).
A 16-digit input fails the anchor and is rejected outright. Never `slice`,
never `substring`, never truncate to coerce an over-long value into shape. The
guard's job is to reject bad input, not to repair it into something storable.

### 2.3 The object/array-injection bypass class (prior-wave lesson)

This is the single most important validation rule. JavaScript regex `.test()`
coerces its argument to a string first:

```js
/^\d{4}$/.test(['1234'])        // → true  (array coerces to "1234")
/^\d{4}$/.test({toString:()=>'1234'}) // → true
```

So if the controller does `if (/^\d{4}$/.test(body.last4)) save(body.last4)`,
an attacker sends `{ "last4": ["1234"] }` and an **array** gets stored. Worse,
because the project has **no `express-mongo-sanitize`** (verified absent from
`backend/app.js`), a value like `{ "vpa": { "$gt": "" } }` reaches Mongoose
and, on query paths, can become an operator-injection. Mongoose casting
catches *typed* fields, but `String`-typed fields and any `findOne({ field })`
lookups are exposed.

Mandatory mitigations:

1. **Type-first validation.** Every validator asserts the primitive type
   *before* the regex:
   ```js
   if (typeof body.last4 !== 'string' || !/^\d{4}$/.test(body.last4)) reject();
   ```
   An array or object fails `typeof === 'string'` and is rejected *before* the
   coercion can save it.
2. **String-coerce query inputs** the way `couponService.validateCoupon`
   already does: `String(code || '')` before `findOne`. Apply the same to the
   gift-card `code` lookup (§4).
3. **Recommended (project-wide, not vault-specific):** add
   `express-mongo-sanitize` (or hand-rolled key-stripping of `$`/`.` keys) in
   `app.js` as a global middleware. This is the proper systemic fix for the
   whole API, and the vault feature is a good forcing function. Flag to the
   team; the per-field `typeof` checks above protect the vault even if this
   slips.

### 2.4 The masked-value round-trip trap (prior-wave bug, confirmed)

`backend/controllers/userController.js:247-252` already documents this exact
incident: the PAN display mask `XXXXX1234X` *satisfies* the PAN regex, so an
edit form that submitted the masked value back would overwrite the real stored
PAN with garbage that still "validates."

The vault has the identical hazard. Output is masked (§5): a card shows as
`•••• 1234` / `last4: "1234"`; a UPI shows `j•••@okhdfc`. If the edit/update
endpoint accepts those display strings back:

- A masked `vpa` like `"j•••@okhdfc"` must NOT pass `VPA_RE` and silently
  replace the stored handle.
- A `last4` is identical masked and unmasked (`"1234"`), so updates to a card
  MUST treat `last4`/`brand` as immutable: a card edit may change only
  `holderName`, `expiryMonth/Year`, `isDefault`. To change `last4`/`brand`,
  delete and re-add. This removes the round-trip ambiguity entirely.

Rule: **never write a value back through the same validator that produced its
masked display form without an explicit "this is not a mask" guard.** Prefer
making identifying fields immutable on update (as above) so the trap can't
exist.

### 2.5 Saved UPI — VPA validation

Provided draft: `/^[\w.\-]{2,256}@[a-zA-Z]{2,64}$/`. Refinements:

- `\w` includes `_` and digits (fine) but the `{2,256}` local part is too long
  for a demo and invites abuse; tighten to `{2,64}`.
- Disallow leading/trailing dot and consecutive dots in the handle (real PSPs
  reject these and it blocks lookalike spoofing).
- Lowercase the whole VPA before store + compare (VPAs are case-insensitive).
- Length cap the whole string at 100 chars before regex (cheap DoS guard
  against a megabyte "VPA").

Refined rule:

```js
const VPA_RE = /^[a-z0-9](?:[a-z0-9.\-]{0,62}[a-z0-9])?@[a-z]{2,64}$/;
function validateVpa(v) {
  if (typeof v !== 'string') return false;
  const vpa = v.trim().toLowerCase();
  if (vpa.length > 100) return false;
  if (vpa.includes('..')) return false;
  return VPA_RE.test(vpa);
}
```

Also enforce a per-user cap (e.g. `MAX_SAVED_UPI = 10`, `MAX_SAVED_CARDS = 10`)
mirroring `addressController`'s `MAX_ADDRESSES`, so a user can't bloat their
document unboundedly (Mongo 16 MB doc limit / DoS).

### 2.6 De-duplication

Reject adding a `last4`+`brand`+`expiryMonth`+`expiryYear` tuple that already
exists for the user (avoids confusing duplicates and a trivial doc-bloat
vector). Same for a duplicate `vpa`. Compare against the user's existing
subdocuments, case-normalized.

---

## 3. OWNERSHIP / IDOR — every operation scoped to the caller

All vault routes sit behind `isAuthenticatedUser` (sets `req.user`). Object
ownership is then enforced as follows — never trust an id from the client to
locate a resource without binding it to `req.user`.

### 3.1 Saved Cards / Saved UPI (embedded — inherently owner-scoped)

Follow the existing `addressController` pattern exactly. Because cards/upi are
embedded subdocuments of the user, the lookup is *physically* scoped to the
owner — you load *this user's* document and search *within* its array. There is
no way to reach another user's subdocument:

```js
const user = await User.findById(req.user.id);   // ← the owner, from the token
const card = user.savedCards.id(req.params.id);  // ← search ONLY this user's array
if (!card) return next(new ErrorHandler('Card not found', 404));
```

A guessed/other user's `:id` simply isn't in *this* user's array →
`card` is `null` → 404. Return the **same** generic 404 whether the id is
malformed, belongs to someone else, or never existed — do not distinguish
"not yours" from "not found" (that distinction is an enumeration oracle).

Never implement these via a top-level query like
`User.findOne({ 'savedCards._id': req.params.id })` — that would search across
all users and reintroduce IDOR.

### 3.2 Gift Cards (standalone collection — explicit owner filter)

Every read/update/delete MUST include `owner: req.user._id` in the query
filter itself (not a post-fetch check that can be forgotten):

```js
// Read one
const gc = await GiftCard.findOne({ _id: req.params.id, owner: req.user._id });
if (!gc) return next(new ErrorHandler('Gift card not found', 404));

// List mine
const cards = await GiftCard.find({ owner: req.user._id });
```

The filter-level scoping means an unowned id can never be fetched, so there is
no window between fetch and authz check. `_id` is cast by Mongoose; still pass
it as a string param (Express gives a string) — combined with §2.3 there's no
operator-injection surface.

Redemption is the one exception where `owner` is not yet set — handled in §4.

### 3.3 No admin backdoor in user routes

Vault routes are user-scoped only. There is no "get any user's cards" endpoint.
If an admin debug view is ever wanted, it is a separate `authorizeRoles('admin')`
route and still must never expose more than the masked display tokens (§5).

---

## 4. GIFT CARD abuse resistance

Gift-card `code` is a bearer secret (whoever knows it can claim the balance), so
it is treated like a credential.

### 4.1 Code generation

- Generate server-side with a CSPRNG: `crypto.randomBytes`, encoded to an
  unambiguous alphabet (Crockford base32, no `O/0/I/1`), length ≥ 16 chars
  (≈ 80 bits) so codes are not brute-forceable or guessable.
- Codes are unique (`code` has a unique index). Store uppercase/normalized.
- The `code` field is **`select: false`** — it is never returned by a list/read
  of an already-owned card (you don't need to re-show a claimed code; §5).

### 4.2 Redemption / claim — `POST /api/v1/giftcard/redeem { code }`

Ordered, atomic algorithm. The guarded `findOneAndUpdate` mirrors
`couponService.validateAndRedeemCoupon` — one atomic document op is what makes
the claim race-safe:

```js
const code = String(req.body.code || '').trim().toUpperCase();
if (!/^[0-9A-HJ-NP-Z]{16,32}$/.test(code)) {          // shape check, typeof-safe
  return next(new ErrorHandler('Invalid or already-used gift card', 400));
}

// Atomic claim: only an UNCLAIMED card with this code transitions to claimed.
// Two requests racing the same code: one matches owner:null and wins; the
// other's filter no longer matches → null → generic error. No double-claim.
const claimed = await GiftCard.findOneAndUpdate(
  { code, owner: null, status: 'unclaimed' },
  { $set: { owner: req.user._id, status: 'active', redeemedAt: new Date() } },
  { new: true }
);

if (!claimed) {
  // Generic: do not reveal whether the code never existed, is mistyped,
  // is already owned by someone else, or owned by the caller. One message.
  return next(new ErrorHandler('Invalid or already-used gift card', 400));
}
```

This single statement defends:

- **Double-claim race:** the filter `owner: null, status: 'unclaimed'` plus the
  atomic `$set` means exactly one concurrent request can match. The loser gets
  `null`. No transaction needed for the claim itself (single-document
  atomicity); if balance debit + order are combined, wrap in a session like
  the coupon path.
- **Claiming someone else's card:** an already-owned card fails the
  `owner: null` filter → generic error. The attacker learns nothing.
- **Re-claiming your own:** also fails the filter → same generic error
  (idempotent-ish from the user's view; the card already shows in their list).

### 4.3 Enumeration / brute-force resistance

- **Generic error, always.** Every failure path (bad shape, unknown code,
  already claimed, wrong owner) returns the **identical** message and **same
  400 status** with no timing-revealing branches before the DB op. No oracle.
- **Rate limit** the redeem endpoint with a dedicated tight limiter built from
  the existing `makeLimiter` factory, keyed per-IP *and* ideally per-user:

  ```js
  const giftCardRedeemLimiter = makeLimiter({
    windowMs: minutes(15),
    max: int(process.env.RATE_LIMIT_GIFTCARD_MAX, 10),
    prefix: 'rl:giftcard:',
    message: 'Too many gift card attempts, please try again later.',
  });
  ```

  Mount it on `POST /giftcard/redeem` *before* `isAuthenticatedUser` won't work
  (needs IP); mount after global limiter, alongside auth. With ≥80-bit codes,
  10 attempts / 15 min makes brute force astronomically infeasible; the limiter
  is belt-and-suspenders + a DoS guard.
- A generic vault write limiter (e.g. `RATE_LIMIT_VAULT_MAX`, 30/15min) should
  also cover card/upi create/update/delete to blunt automated abuse.

### 4.4 Balance integrity

- `balance` is a non-negative integer (store minor units / paise as an integer;
  never floats — mirror the integer-rupee discipline in `couponService`).
- Schema: `balance: { type: Number, min: 0, required: true }`.
- Any debit MUST be a **guarded atomic** decrement that refuses to go negative:

  ```js
  const debited = await GiftCard.findOneAndUpdate(
    { _id: id, owner: req.user._id, status: 'active', balance: { $gte: amount } },
    { $inc: { balance: -amount } },
    { new: true }
  );
  if (!debited) return next(new ErrorHandler('Insufficient gift card balance', 400));
  ```

  The `balance: { $gte: amount }` predicate is inside the atomic filter, so two
  concurrent debits cannot both succeed past zero. Never read-modify-write
  balance in application code.
- `amount` must itself be validated: `Number.isInteger(amount) && amount > 0`
  (a negative `amount` would otherwise *increase* balance — classic sign bug).

### 4.5 Demo boundary

Because this is a demo: a redeemed gift card may be *applied* to an order's
payable as an internal credit, but it must NEVER trigger a real external
payment, refund, or payout. Gift-card balance is play money confined to this
app's own order math. Document this explicitly at the redemption controller so
no future change wires it to a real gateway.

---

## 5. OUTPUT — responses expose only display tokens

Follow the established whitelist-serialize discipline (`addressController.serialize`,
`couponController` explicit projection). **Never** `res.json(doc)` a raw
Mongoose document or spread it.

### 5.1 Serializers (the only shapes that leave the server)

```js
const serializeCard = (c) => ({
  id: c._id,                 // expose `id`, never `_id`/`__v`
  last4: c.last4,            // already non-sensitive
  brand: c.brand,
  expiryMonth: c.expiryMonth,
  expiryYear: c.expiryYear,
  holderName: c.holderName,
  isDefault: c.isDefault,
});

const serializeUpi = (u) => ({
  id: u._id,
  vpa: maskVpa(u.vpa),       // j•••@okhdfc — mask the local part
  isDefault: u.isDefault,
});

const serializeGiftCard = (g) => ({
  id: g._id,
  maskedCode: `••••${g.code ? g.code.slice(-4) : ''}`, // only if code was selected
  balance: g.balance,
  currency: g.currency,
  status: g.status,
  redeemedAt: g.redeemedAt,
  // owner is NEVER serialized
});
```

Rules:

- No `owner`, no `_id` of the user, no `__v`, no `tokenVersion`, no internal
  status flags beyond the public `status`.
- Gift-card `code` is `select:false`; list/read endpoints don't select it, so
  `maskedCode` derives only when intentionally loaded. The full code is shown
  exactly once at creation (if the app issues codes) and never re-returned.
- UPI `vpa` is masked in output (`maskVpa`) so the full handle isn't broadcast;
  recall §2.4 — the masked form must not validate back into storage.
- Error envelopes go through the existing `ErrorHandler`/error middleware so the
  JSON shape matches the rest of the API and stack traces never leak in prod
  (verify `NODE_ENV=production` error branch hides `err.stack`).

### 5.2 No leakage via list endpoints

`GET /giftcards` returns only the caller's cards (§3.2 filter) each through
`serializeGiftCard`. Count/empty responses reveal nothing about other users.

---

## 6. REVIEW CHECKLIST — merge gate

Every box must be checked by the implementing agent and re-verified by the
final security gate before merge. A single unchecked box blocks merge.

### Forbidden data
- [ ] `assertNoForbiddenKeys` is called **first** in every Saved-Card create/update controller, before any validation or DB access.
- [ ] Reject-list covers number/PAN, CVV/CVC/CSC, track/magstripe, PIN, IIN/BIN, EMV/cryptogram — case-insensitive, normalized, **recursive** to nested objects.
- [ ] Request is **rejected** (400 generic), not stripped-and-continued, when a forbidden key is present.
- [ ] Content sweep rejects any accepted string containing a 12–19 digit run (PAN-shaped value in an innocent field).
- [ ] No vault `req.body` is ever passed to a logger; vault routes are in the log-redaction allowlist.
- [ ] Schemas use Mongoose `strict: true` (not overridden) so unknown keys are dropped.

### Validation
- [ ] Every field validator does `typeof === 'string'`/`'number'`/`'boolean'` **before** any regex or comparison (array/object-injection class).
- [ ] `last4` is `/^\d{4}$/` anchored; over-long input is **rejected, never truncated/sliced**.
- [ ] `brand` matched against a closed allowlist; stored normalized.
- [ ] Expiry rejected when in the past, computed against server `now`; `expiryYear` upper-bounded.
- [ ] `holderName` length + charset enforced; no digits.
- [ ] `isDefault` accepts boolean `true`/`false` only.
- [ ] VPA validated with the refined `VPA_RE`, length-capped, lowercased, no `..`/leading-trailing dot.
- [ ] Per-user caps enforced (`MAX_SAVED_CARDS`, `MAX_SAVED_UPI`).
- [ ] Duplicate card-tuple / duplicate VPA rejected.
- [ ] Identifying fields (`last4`, `brand`, `vpa`) are **immutable on update**, OR an explicit anti-mask guard prevents a masked display value (`••••`, `XXXXX…`, `j•••@…`) from being written back (prior-wave round-trip bug).
- [ ] (Recommended, flagged) `express-mongo-sanitize` or equivalent added globally in `app.js`.

### Ownership / IDOR
- [ ] Cards/UPI accessed via `User.findById(req.user.id)` then `.subdoc.id(req.params.id)` — never a cross-user top-level query.
- [ ] Gift-card read/update/delete filters include `owner: req.user._id` **in the query**, not a post-fetch check.
- [ ] Unowned / unknown / malformed id all return the **same generic 404** (no enumeration oracle).
- [ ] No endpoint returns or accepts another user's resource id to act on.

### Gift-card abuse
- [ ] Codes generated with `crypto` CSPRNG, ≥80 bits, unambiguous alphabet, unique index, `select:false`.
- [ ] Redemption uses a single atomic guarded `findOneAndUpdate` on `{ code, owner: null, status: 'unclaimed' }` (no double-claim, no read-modify-write).
- [ ] All redemption failure paths return one identical generic 400 (no oracle on existence/ownership), with no revealing pre-DB branch.
- [ ] Dedicated `giftCardRedeemLimiter` (and a vault write limiter) mounted via `makeLimiter`.
- [ ] `balance` is a non-negative integer (minor units); every debit is an atomic `$inc` guarded by `balance: { $gte: amount }`; `amount` validated `Integer > 0`.
- [ ] Gift-card credit is confined to internal order math — no path to a real gateway/payout (commented at the controller).

### Output
- [ ] Every response goes through an explicit `serialize*` whitelist; no raw document or spread is ever returned.
- [ ] `owner`, user `_id`, `__v`, and internal flags never appear in any response.
- [ ] Full gift-card code is returned at most once (issuance) and never re-returned; lists show masked.
- [ ] Production error responses hide stack traces and never echo a rejected sensitive value.

### Cross-cutting
- [ ] All vault routes are behind `isAuthenticatedUser`.
- [ ] Negative/abuse tests exist: array-injection (`last4: ["1234"]`), object-injection (`vpa: {$gt:""}`), forbidden-key (`{cvv:"123"}`), over-long `last4` (full PAN), masked round-trip, IDOR on another user's id, double-claim race, negative debit amount, balance-to-negative. All must return safe errors and store nothing.
```
