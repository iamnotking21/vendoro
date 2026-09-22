---
name: vault-security-conventions
description: Established backend security conventions to match (ownership, serialization, rate-limit, race-safety)
metadata:
  type: project
---

Idiomatic security controls already in this backend — match these in new features
rather than inventing new patterns.

**Ownership / IDOR.** Embedded subdocs (addresses, and the F5-wave3 savedCards/savedUpi)
are scoped via `User.findById(req.user.id)` then `.subdoc.id(req.params.id)` — physically
owner-scoped, no cross-user query. Standalone collections must filter `owner: req.user._id`
IN the query. Pattern reference: `backend/controllers/addressController.js`.

**Output serialization.** Never `res.json(doc)` raw. Explicit whitelist serializers
expose `id` (never `_id`/`__v`/owner). Refs: `addressController.serialize`,
`couponController` projection.

**Rate limiting.** `makeLimiter({windowMs,max,prefix,message})` factory in
`backend/middlewares/rateLimit.js`; Redis-backed when `REDIS_URL` set, else MemoryStore.
Add new limiters here (e.g. gift-card redeem, vault writes). Env-tunable max via
`RATE_LIMIT_*` vars. `DISABLE_RATE_LIMIT=true` for tests.

**Race-safety.** Concurrency-critical mutations use a single atomic guarded
`findOneAndUpdate` (filter encodes the precondition, e.g. `$lt: usedCount<usageLimit`).
Ref: `couponService.validateAndRedeemCoupon`. F5-wave3 gift-card claim/debit reuse this
(`{owner:null,status:'unclaimed'}` for claim; `{balance:{$gte:amount}}` for debit).

**Auth.** `isAuthenticatedUser` (cookie JWT + tokenVersion revocation) gates protected
routes; `authorizeRoles('admin')` for admin. See [[vault-vuln-patterns]].

Design doc for the vault feature: `docs/F5-wave3-vault-security.md`.
