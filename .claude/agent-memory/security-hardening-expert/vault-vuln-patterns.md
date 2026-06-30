---
name: vault-vuln-patterns
description: Recurring validation/injection anti-patterns and security control gaps in this MERN backend
metadata:
  type: project
---

Recurring security patterns and gaps in the Flipkart MERN backend (relevant to any
user-input-handling feature).

**Masked-display round-trip bug (recurring class).** A display MASK can satisfy the
same regex that validates the real value, so an edit form submitting the masked value
back overwrites stored data with garbage that still "validates." Confirmed incident:
PAN mask `XXXXX1234X` passes `PAN_RE` — guarded at `backend/controllers/userController.js:247-252`.
The F5-wave3 vault design generalizes the fix: make identifying fields immutable on
update, or add an explicit anti-mask guard. **Why:** prior wave shipped this bug.
**How to apply:** whenever output is masked and the same field is editable, never let
the masked form validate back into storage.

**Object/array injection past regex.** `/re/.test(['1234'])` returns true (array
coerces to string), so regex-only validation stores arrays/objects. **There is no
`express-mongo-sanitize` in `backend/app.js`** (verified absent) — `$`/`.` operator
keys reach Mongoose; string-typed fields and `findOne({field})` lookups are exposed.
**How to apply:** require `typeof === 'string'` BEFORE any regex; string-coerce query
inputs (`String(x||'')`, as `couponService.validateCoupon` does); recommend adding
global mongo-sanitize. See [[vault-security-conventions]].

**No `helmet` / security headers middleware** observed in `app.js` as of 2026-06-28
(CSP, HSTS, X-Content-Type-Options not set there). Deployment is same-origin (Express
serves React build), cookies SameSite=Lax. Worth flagging if hardening headers.
