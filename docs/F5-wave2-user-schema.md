# F5 Wave 2 — User Schema: Mobile Number edit + PAN Card

Design spec only. No application code is changed by this document.

Targets:
- `backend/models/userModel.js` — `userSchema` (add two top-level fields)
- `backend/controllers/userController.js` — `updateProfile` (~line 203) accept/persist them; `getUserDetails` (~line 101) surface masked PAN

## Scope of the two features

| Feature | New top-level field | Note |
| --- | --- | --- |
| Mobile Number edit | `phoneNo` | Account contact number. SEPARATE from `addressSchema.phoneNo` (Number, per-shipping-address). Do not conflate. |
| PAN Card info | `pan` | Mildly sensitive. Never returned by default queries. Surfaced to owner masked only. |

No new query patterns are introduced. Both fields are read on the existing single-document fetch `User.findById(req.user.id)` (`/me`) and written on `User.findByIdAndUpdate(req.user.id, ...)` (`/me/update`). Both lookups are by `_id` (the default unique index). No new index is required, and neither field is ever used as a filter or sort key, so adding a secondary index would be waste.

## Decision 1 — `phoneNo`

- Type: **String** (recommended over Number).
  - Rationale: a contact number is an identifier you display and validate, never compute on. String preserves any future `+91`/leading-zero formatting, lets us validate with a single `match` regex, and avoids float/precision edge cases. `addressSchema.phoneNo` is Number for legacy shipping reasons; the account contact is a new, separate concept, so there is no consistency obligation to mirror it.
- Optional (`required: false`). Existing users have no value; forcing required would break every existing-user `findByIdAndUpdate` that runs validators.
- Validation: Indian 10-digit mobile, first digit 6-9: `/^[6-9]\d{9}$/`.
- **NOT `unique`.** Justification:
  1. Every existing document is missing the field. A plain `unique` index indexes missing-as-`null`, so the second existing user would collide on `null` and the index build would fail. It would force a `partial`/`sparse` index just to deploy.
  2. Even with a partial index, shared household/family numbers are a legitimate real-world collision. Uniqueness on a contact number is a business rule we do not want.
  3. A unique constraint turns a normal profile edit into a possible duplicate-key 500. Not worth it.

## Decision 2 — `pan`

- Type: **String**, optional, `trim: true`, `uppercase: true`.
- Validation: `/^[A-Z]{5}[0-9]{4}[A-Z]$/` (5 letters, 4 digits, 1 letter).
- **`select: false`** — never returned by default queries (`/me`, admin list, admin single user). This is the sensitivity guardrail.
- Normalize to UPPERCASE in the controller before assignment (do not rely on the `uppercase` setter firing during `findByIdAndUpdate` — update-path setter behavior is version-sensitive; controller-side `.toUpperCase()` is the robust path, schema `uppercase: true` is defense-in-depth for the `.save()` path).

### Masking strategy

PAN format is `AAAAA1234A`. Masked form reveals only the 4 numeric digits: **`XXXXX1234X`**.

```js
const maskPan = (pan) => (pan ? `XXXXX${pan.slice(5, 9)}X` : undefined);
```

- The raw `pan` is NEVER sent to the client. Only the masked form leaves the server.
- Surfacing path (owner only): in `getUserDetails`, explicitly opt-in with `.select("+pan")`, then replace `user.pan` with `maskPan(user.pan)` (or attach `user.panMasked`) before `res.json`. Use a plain object / delete the raw field so the un-masked value cannot leak via the serialized document.
- Do NOT expose PAN (raw or masked) in admin endpoints `getAllUsers` / `getSingleUser` — they do not `select("+pan")`, so they stay clean by default. Leave them as-is.

## Decision 3 — `updateProfile` changes (partial-update semantics)

Build `newUserData` conditionally so an absent/empty field is never written (no wiping). Validate format up front to return a clean 400 before any Cloudinary work.

- name / email / avatar flow: unchanged.
- `phoneNo`: include in `newUserData` only if `req.body.phoneNo` is a non-empty string. Validate against `/^[6-9]\d{9}$/`; on failure return 400.
- `pan`: include only if `req.body.pan` is a non-empty string. Uppercase + trim it, validate against `/^[A-Z]{5}[0-9]{4}[A-Z]$/`; on failure return 400.
- Keep `runValidators: true` (already set) as a second line of defense.
- To explicitly clear a value, the client must send an explicit sentinel (e.g. `null`) and the controller must `$unset`; plain empty string must be treated as "no change", not "clear". (Empty-string == no-op is the default behavior of the conditional build below.)

## Decision 4 — Migration / backfill

None required. Both fields are optional. Existing documents simply have the keys absent; reads return `undefined`, `maskPan(undefined)` returns `undefined`, and validators do not fire for fields not present in the update payload. No schema-version field needed — there is no in-place reshaping of existing data, only additive optional fields.

## Flagged, not fixed

`updateProfile` does NOT persist `gender` today (the schema marks `gender` required, but the update payload omits it; `findByIdAndUpdate` with `runValidators` only validates supplied paths, so this currently slips through). Out of scope for F5 wave 2 — noted only.
