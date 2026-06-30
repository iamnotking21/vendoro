---
name: vault-security-model
description: Wave 3 account vault (Saved Cards, Saved UPI, Gift Cards) security architecture and enforcement points
metadata:
  type: project
---

Wave 3 "account vault" = token-only display vault. Design contract: docs/F5-wave3-vault-security.md (merge gate is §6). Non-negotiable principle (§0): even a full DB dump must leak nothing that can move money — never store PAN/CVV.

**Where enforcement lives:**
- `backend/controllers/cardController.js` is SECURITY-CRITICAL. `assertNoForbiddenKeys(req.body)` runs FIRST in `addCard` (recursive, case-insensitive normalized key reject-list: number/pan/cvv/track/pin/iin/bin/emv...). Then typeof-first allowlist `validateCard`, then `pick()` whitelist build. Cards have NO update endpoint (last4/brand immutable → avoids masked round-trip trap).
- `backend/models/userModel.js`: `cardSchema` (last4 `/^\d{4}$/`, brand enum, no PAN/CVV field), `upiSchema`. Schemas rely on default `strict:true`.
- Gift cards: standalone `giftCardModel.js`, `code` is `select:false` bearer secret, CSPRNG-generated (`giftCardController.generateGiftCardCode`, ~100 bits). Redeem = single atomic guarded `findOneAndUpdate({code, owner:null, status:'unclaimed', expiresAt:{$gt:now}})`. Generic identical 400 on every failure path (no enumeration oracle).
- Ownership: cards/upi via `user.savedX.id(req.params.id)` (owner-scoped subdoc); gift cards via `{owner: req.user._id}` query filter. `req.user` is the full Mongoose doc (auth.js), so `req.user.id` and `req.user._id` both valid.

**Cross-cutting gaps (verified, as of 2026-06-28 audit):**
- NO `express-mongo-sanitize` in `backend/app.js`. Vault is protected anyway by typeof-first validators + `String()`-coercion of gift code + ObjectId-cast lookups. Operator injection into vault queries is not reachable. Still a project-wide follow-up for other controllers.
- NO dedicated gift-card-redeem rate limiter or vault-write limiter in `routes/vaultRoute.js` — only the global 600/15min limiter applies. `makeLimiter` factory exists in `middlewares/rateLimit.js`.
- `upiController.normalizeVpa` has NO 12–19 digit content sweep (cardController does for last4/holderName) — a PAN-shaped value can be stored in the `vpa` field. See [[auth-token-model]].
