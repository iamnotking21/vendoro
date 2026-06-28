# F5 — Account / Admin Menu Dead-Links: Orchestration & Task-Distribution Plan

Status: **plan only — no build this round.** This document is the synchronization keystone the fleet reads from before any chain starts.
Decision date: 2026-06-28.
Stack: MongoDB + Mongoose 6, Express (CJS) under `/api/v1` with `{ success, ... }` envelope, React + Redux (thunks in `frontend/src/actions`), same-origin deploy.

---

## 0. Decisions locked this round

1. **Scope of execution:** produce and record the orchestration plan only. Do **not** spawn build agents yet.
2. **Vanity items are now IN scope as our-own-version features.** Earlier audit recommended leaving Sell / Advertise / Customer Care / Gift Cards / Saved UPI / Saved Cards as external Flipkart links. **Overridden by user:** build self-contained versions, **never depend on real Flipkart URLs** and never store real payment data. (This supersedes the "leave as external links" note in the dead-link audit memory.)
3. **Payment-data guardrail (non-negotiable):** Saved Cards / Saved UPI / Gift Cards are demo features that store **only non-sensitive tokens** — card `last4`, brand, expiry month/year, cardholder name; UPI VPA string; gift-card code + balance. **Never** full PAN, **never** CVV. `auth-engineer` + a security pass own enforcement. This keeps them legitimate portfolio features with zero PCI exposure.

---

## 1. Verified per-feature backlog (grounded in repo)

Class: **(a)** backend exists, wire UI · **(b)** partial, short backend chain · **(c)** net-new · **(c-own)** net-new "our own version" of a former-vanity item.

| # | Feature | Class | What exists today | Gap to close |
|---|---------|-------|-------------------|--------------|
| 1 | Manage Address | (a) | `userModel.addresses[]`, `addressController` CRUD, `addressRoute`, full redux (`addressAction/Reducer/constants`), used in `Cart/Shipping.jsx` | Account page `/account/addresses` + route + repoint `Sidebar.jsx` link |
| 9 | My Wishlist | (a) | Works at `/wishlist`, `wishlistAction.js` (localStorage) | Repoint dead sibling links; **optional** server persistence (`userModel.wishlist[]`) |
| 6 | My Coupons | (b) | `couponModel`, `couponController`, `applyCoupon` in cart | New `GET /coupons/available` (active + in-window) → page |
| 7 | My Reviews & Ratings | (b) | `productModel.reviews[]` (user ref), `/review` PUT, `/admin/reviews` | New per-user aggregation endpoint `GET /reviews/me` → page |
| 10 | Mobile Number edit | (b) | `updateProfile` (`/me/update`) handles name/email/avatar/gender | Add `phoneNo` to `userModel`; extend update flow + UI field |
| 2 | PAN Card info | (c) | none | Add `pan` field (masked) to `userModel`; bundle with profile update |
| 3 | Gift Cards | (c-own) | none | Own `giftCardModel` (code, balance, owner); issue/redeem mock flow + page |
| 4 | Saved UPI | (c-own) | none | Own VPA store on user (validated `name@bank` strings); CRUD + page |
| 5 | Saved Cards | (c-own) | none | Own card-token store (**last4/brand/expiry/holder only**); CRUD + page |
| 12 | Sell on Flipkart | (c-own) | external link only | Own seller-onboarding page + lead/application model |
| 13 | 24x7 Customer Care | (c-own) | external link only | Own help-center + support-ticket model/flow |
| 14 | Advertise | (c-own) | external link only | Own "advertise with us" info + lead-capture page |
| 8 | All Notifications | (c) | SSE layer exists (`backend/realtime/`, `useOrderStatusStream`) — reusable plumbing, no entity | `notificationModel` + routes + bell/feed UI; push via existing SSE |
| 11 | Notification Preferences | (c) | none | Per-channel prefs on user; **depends on #8** |

---

## 2. Wave plan (sequencing + parallelism contract)

**Within a feature:** strict chain — `database-architect` → `api-architect` → `backend-engineer` → `auth-engineer` (ownership) → `frontend-architect` → `ui-component-designer` → `test-engineer`. No stage starts until its dependency is recorded in shared context. Quick-wins skip the data/contract/logic stages.

**Across features:** independent chains run concurrently (no shared data boundary). `project-context-manager` records each landing so the next agent is never stale. `code-reviewer` gates each wave merge.

```
WAVE 0 — pure wiring (no backend, ship first)
  frontend-architect: repoint dead Sidebar/dropdown links to existing routes
                      (addresses page, /wishlist, cart coupons). Remove reliance
                      on any real Flipkart URL.

WAVE 1 — P0 Manage Address (backend already done → fast path)
  frontend-architect → ui-component-designer: /account/addresses page reusing
                      existing address thunks.
  test-engineer: CRUD + default-invariant component tests.

WAVE 2 — P1 short-chain features (run concurrently)
  2A My Coupons:   api-architect → backend-engineer (GET /coupons/available)
                   → frontend-architect → ui-component-designer → test-engineer
  2B Mobile+PAN:   database-architect (phoneNo, pan) → backend-engineer (extend
                   updateProfile) → auth-engineer (self-scope only) →
                   frontend-architect (UpdateProfile.jsx) → test-engineer
  2C My Reviews:   api-architect → query-optimizer (index/agg plan over
                   products.reviews) → backend-engineer → frontend-architect →
                   ui-component-designer → test-engineer

WAVE 3 — our-own-version features (former vanity; concurrent chains)
  3A Gift Cards:   database-architect → api-architect → backend-engineer →
                   auth-engineer (ownership + balance integrity) → FE → tests
  3B Saved UPI:    database-architect → api-architect → backend-engineer →
                   auth-engineer (VPA validation, owner scope) → FE → tests
  3C Saved Cards:  database-architect → api-architect → backend-engineer →
                   auth-engineer + SECURITY (token-only, never PAN/CVV) → FE → tests
  3D Sell:         database-architect (seller-application) → api-architect →
                   backend-engineer → frontend-architect → ui-component-designer → tests
  3E Customer Care: database-architect (support-ticket) → api-architect →
                   backend-engineer → FE → ui-component-designer → tests
  3F Advertise:    database-architect (ad-lead) → api-architect → backend-engineer
                   → frontend-architect → ui-component-designer → tests

WAVE 4 — P2 Notifications (largest, last)
  4A: database-architect (notificationModel) + api-architect (list, mark-read)
      → backend-engineer → realtime-engineer (reuse SSE) →
        frontend-architect + ui-component-designer (bell + feed) → test-engineer
  4B Notification Preferences: depends on 4A → database-architect (prefs) →
        backend-engineer → frontend-architect → tests
```

**Phase 0 (before any wave):** `project-context-manager` loads canonical state; `ecommerce-feature-strategist` registers this backlog as the source of truth.

---

## 3. RACI (condensed)

- **A** on every contract: `api-architect`. **R** on server logic: `backend-engineer`. **R** on schema: `database-architect`.
- **R** on UI: `frontend-architect` / `ui-component-designer`. **R** on verification (consulted every wave): `test-engineer`.
- **C** on ownership/security: `auth-engineer` (mandatory gate on all user-scoped resources, hard gate on Saved Cards/UPI). **C** on query shape: `query-optimizer` (Reviews, Notifications).
- Merge gate every wave: `code-reviewer`.

**No orphans / no cycles:** every contract output is consumed downstream; Wave 0 + Wave 1 need zero new backend and are safe to start first.

---

## 4. Risks

- **Saved Cards is the highest-risk feature.** Treat as token-only demo; any code path that could accept a full PAN/CVV is a defect. Security pass is a release blocker for 3C.
- **Wishlist is localStorage-only** — fine for a demo; server persistence is an optional add, not assumed.
- **Notification Preferences cannot start before Notifications (#8) lands.**
- This plan is recorded for review; building begins only on explicit go-ahead, feature-by-feature or wave-by-wave.
