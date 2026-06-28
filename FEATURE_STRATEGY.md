# Flipkart MERN — Feature Strategy & Competitive Roadmap

**Author:** ecommerce-feature-strategist
**Date:** 2026-06-27
**Target platform:** Flipkart MERN clone (this repository)
**Benchmarked against:** Amazon, Lazada, Alibaba, Shopee
**Status:** Grounded in a direct read of the current codebase (backend controllers/models/routes + frontend components). Anything not directly observed in code is explicitly labelled as an *inference* or *assumption*.

---

## 1. Scope & Assumptions

- **Goal:** (1) inventory features that actually exist in this codebase, (2) benchmark the gap vs. four major marketplaces, (3) produce a prioritized backlog with mini-PRDs, and (4) map each proposed feature to the specialist agents in this fleet that should build it.
- **Stack observed:** MERN — Express + MongoDB/Mongoose backend (`/api/v1`), React 18 + Redux + MUI + Tailwind frontend, Cloudinary for media, SendGrid for transactional email, Paytm for payments, Server-Sent Events (SSE) for real-time order/admin updates.
- **Assumption:** This is a single-vendor storefront clone (one `admin` role acts as the sole merchant). There is no multi-seller marketplace layer today.
- **Assumption:** "Competitor has X" claims below reflect well-known, observable product capabilities of those platforms as of the knowledge cutoff. No proprietary metrics or revenue figures are used or invented.
- **Legend:** ✅ Has · 🟡 Partial · ❌ None.

---

## 2. Existing Feature Inventory (grounded in code)

### 2.1 Authentication & User Accounts
- Register with name/email/gender/password + **required avatar** upload to Cloudinary (`userController.registerUser`).
- Login / logout via **JWT in an httpOnly cookie** (`sendToken`, `userModel.getJWTToken`), bcrypt password hashing (`userModel` pre-save hook).
- Forgot/reset password via hashed token + SendGrid email, 15-min expiry (`forgotPassword`, `resetPassword`, `getResetPasswordToken`).
- Update profile (with avatar replacement) and update password (`updateProfile`, `updatePassword`).
- **Two roles only:** `user` and `admin` (`authorizeRoles`, `userModel.role`). No seller/staff roles.
- Account pages, protected routes, admin-gated routes on the frontend (`ProtectedRoute`, `App.js`).

### 2.2 Product & Catalog
- Product model with name, description, **highlights[], specifications[] (title/description), price, cuttedPrice** (MRP strike-through), images[], **brand (name + logo)**, category (free-string), stock, warranty, ratings, numOfReviews, reviews[] (`productModel`).
- Admin CRUD for products with multi-image + brand-logo upload to Cloudinary (`createProduct`, `updateProduct`, `deleteProduct`).
- Public product detail endpoint (`getProductDetails`) and slider feed (`getProducts`).
- Indexes for category+price, createdAt, and a **text index on name+description** (`productModel`).
- Frontend: product details page, deal/product sliders, home banners, category bar (`ProductDetails`, `DealSlider`, `ProductSlider`, `Banner`, `Categories`).
- **Fixed category list** (6 categories) hardcoded in `utils/constants.js`. No category taxonomy/collection in DB.

### 2.3 Search, Filter & Discovery
- Keyword search via MongoDB **`$text`** index (`searchFeatures.search`).
- Filtering by **price range and category** + `gt/gte/lt/lte` operator translation (`searchFeatures.filter`).
- Server-side **pagination** (12/page) with filtered counts (`getAllProducts`).
- Frontend filters: price slider, category radios, ratings (≥4/3/2/1) filter, MUI pagination (`Products.jsx`).
- Search bar in header (`Searchbar.jsx`).

### 2.4 Reviews & Ratings
- Create-or-update review per user, auto-recompute average rating (`createProductReview`).
- Admin review moderation: list + delete reviews (`getProductReviews`, `deleteReview`).
- **Inference:** No verified-purchase gating, no review images, no helpful/upvote signal.

### 2.5 Cart, Wishlist & Save-for-Later
- Cart, wishlist, and save-for-later are **client-side only**, persisted in **`localStorage`** (`cartAction`, `wishlistAction`, `saveForLaterAction`, reducers).
- **No backend cart/wishlist models or endpoints** → no cross-device sync, no server-side abandoned-cart visibility.

### 2.6 Checkout & Orders
- Multi-step checkout: shipping → confirm → payment → status (`Stepper`, `Shipping`, `OrderConfirm`, `Payment`, `OrderStatus`).
- Order creation **recomputes prices/total server-side from DB** (never trusts the client) and **batches product lookups** to avoid N+1 (`newOrder`).
- **Idempotency** on `paymentInfo.id` (app check + unique index) prevents duplicate orders (`newOrder`, `orderModel` unique index).
- Order confirmation email via SendGrid template (`newOrder`).
- My-orders, single-order detail with **owner-or-admin authorization** (`myOrders`, `getSingleOrderDetails`).
- Admin: list all orders + revenue total, update status, delete (`getAllOrders`, `updateOrder`, `deleteOrder`).
- **Atomic stock decrement in a transaction** on "Shipped", with conditional `$gte` guard to prevent oversell (`updateOrder`, `updateStock`).
- Order statuses: Processing → Shipped → Delivered (`orderModel`, `TrackStepper`).

### 2.7 Payments
- **Paytm checkout** integration with checksum signing, callback verification, and order-status fetch (`paymentController.processPayment`, `paytmResponse`, `getPaymentStatus`).
- Payment record stored with txn details (`paymentModel`).
- **Stripe code is commented out** (`paymentController`, `App.js`, `paymentRoute`) — not active.
- **No COD, no UPI-direct, no wallet, no EMI/BNPL, no card vaulting.**

### 2.8 Real-time
- **SSE** for live customer order tracking (`/order/:id/stream`) and live admin order metrics (`/admin/orders/stream`) via an in-process/Redis-capable pub/sub bus (`streamController`, `realtime/bus`, `realtime/orderEvents`).
- Per-user stream cap (5), heartbeats, snapshot-on-connect self-healing (`streamController.openStream`).
- Frontend hooks consume the streams (`useOrderStatusStream`, `useAdminOrdersStream`).

### 2.9 Admin / Operations
- Dashboard with sales/metrics aggregated client-side, product/order/user/review tables, user role management (`Dashboard`, `MainData`, `*Table.jsx`, `updateUserRole`).
- Cloudinary media management, SendGrid email utility.

### 2.10 Notable hardening already present
- Server-side price authority, idempotent orders, transactional stock, indexed text search, projected/`.lean()` reads, route-level code splitting, JSON 404 fallback for unknown API routes.

---

## 3. Competitive Feature-Gap Analysis

Severity = business impact of the gap for an India-first marketplace (H/M/L).

### 3.1 Discovery & Search
| Feature | Flipkart (this repo) | Amazon | Lazada | Alibaba | Shopee | Severity | Notes |
|---|---|---|---|---|---|---|---|
| Keyword full-text search | 🟡 ($text, exact tokens) | ✅ | ✅ | ✅ | ✅ | M | No typo-tolerance, synonyms, or relevance tuning |
| Autocomplete / suggestions | ❌ | ✅ | ✅ | ✅ | ✅ | H | No suggest endpoint |
| Faceted filters (brand, attributes, dynamic) | 🟡 (price/category/rating only) | ✅ | ✅ | ✅ | ✅ | H | Brand exists on product but not a facet |
| Sort (price/popularity/newest) | ❌ (default only) | ✅ | ✅ | ✅ | ✅ | M | No sort param exposed |
| Personalized recommendations | ❌ | ✅ | ✅ | ✅ | ✅ | H | "Random products" placeholder only |
| Category taxonomy / browse tree | 🟡 (6 hardcoded) | ✅ | ✅ | ✅ | ✅ | M | Not data-driven |

### 3.2 Catalog & Product
| Feature | Flipkart | Amazon | Lazada | Alibaba | Shopee | Severity | Notes |
|---|---|---|---|---|---|---|---|
| Rich PDP (specs/highlights/images) | ✅ | ✅ | ✅ | ✅ | ✅ | — | Strong |
| Product variants (size/color/SKU) | ❌ | ✅ | ✅ | ✅ | ✅ | H | No variant model |
| Q&A on product | ❌ | ✅ | ✅ | ✅ | ✅ | M | — |
| Verified-purchase reviews + media | 🟡 (text only) | ✅ | ✅ | ✅ | ✅ | M | No purchase gating/images |
| Video / rich media | ❌ | ✅ | ✅ | ✅ | ✅ | L | — |

### 3.3 Pricing, Offers & Loyalty
| Feature | Flipkart | Amazon | Lazada | Alibaba | Shopee | Severity | Notes |
|---|---|---|---|---|---|---|---|
| Coupons / promo codes | ❌ | ✅ | ✅ | ✅ | ✅ | H | Only static cuttedPrice MRP |
| Cart-level offers / bank offers | ❌ | ✅ | ✅ | 🟡 | ✅ | H | India-critical |
| Loyalty / coins / cashback | ❌ | ✅ | ✅ (LazCoins) | ❌ | ✅ (Shopee Coins) | M | — |
| Flash sales / time-boxed deals | ❌ | ✅ | ✅ | ✅ | ✅ | M | Sliders are static |

### 3.4 Cart, Checkout & Payments
| Feature | Flipkart | Amazon | Lazada | Alibaba | Shopee | Severity | Notes |
|---|---|---|---|---|---|---|---|
| Server-side persistent cart (cross-device) | ❌ (localStorage) | ✅ | ✅ | ✅ | ✅ | H | No sync, no abandoned-cart |
| Saved addresses (multiple) | ❌ (single, per order) | ✅ | ✅ | ✅ | ✅ | H | No address book model |
| Payment gateway | 🟡 (Paytm only) | ✅ | ✅ | ✅ | ✅ | M | Stripe disabled |
| COD | ❌ | ✅ | ✅ | 🟡 | ✅ | H | India-critical |
| UPI / Wallet / Cards / Netbanking | 🟡 (via Paytm) | ✅ | ✅ | ✅ | ✅ | M | — |
| EMI / BNPL (Pay Later) | ❌ | ✅ | ✅ | ✅ | ✅ | M | India-relevant |

### 3.5 Fulfillment, Returns & Post-purchase
| Feature | Flipkart | Amazon | Lazada | Alibaba | Shopee | Severity | Notes |
|---|---|---|---|---|---|---|---|
| Order tracking (live) | ✅ (SSE) | ✅ | ✅ | ✅ | ✅ | — | Strong differentiator already |
| Returns / refunds / RMA | ❌ | ✅ | ✅ | ✅ | ✅ | H | No return flow at all |
| Cancellations (customer-initiated) | ❌ | ✅ | ✅ | ✅ | ✅ | H | Admin-only status change |
| Invoices / order documents | ❌ | ✅ | ✅ | ✅ | ✅ | M | — |
| Shipment carrier integration | ❌ | ✅ | ✅ | ✅ (Cainiao) | ✅ | M | Status is manual/admin-set |

### 3.6 Seller / Merchant Platform
| Feature | Flipkart | Amazon | Lazada | Alibaba | Shopee | Severity | Notes |
|---|---|---|---|---|---|---|---|
| Multi-seller marketplace | ❌ | ✅ | ✅ | ✅ | ✅ | H (strategic) | Single admin only |
| Seller onboarding/KYC | ❌ | ✅ | ✅ | ✅ | ✅ | H | — |
| Seller dashboard / payouts | ❌ | ✅ | ✅ | ✅ | ✅ | H | — |
| Seller ads / promotions | ❌ | ✅ | ✅ | ✅ | ✅ | L | Depends on marketplace |

### 3.7 Engagement, Social & Support
| Feature | Flipkart | Amazon | Lazada | Alibaba | Shopee | Severity | Notes |
|---|---|---|---|---|---|---|---|
| Notifications (email/push/in-app) | 🟡 (email only) | ✅ | ✅ | ✅ | ✅ | M | SendGrid only |
| Live commerce / live streaming | ❌ | 🟡 | ✅ | ✅ | ✅ | L | Shopee/Lazada core |
| In-app chat / customer support | ❌ | ✅ | ✅ | ✅ | ✅ | M | No support model |
| Gamification (games/coins/spin) | ❌ | 🟡 | ✅ | ❌ | ✅ | L | Shopee strength |
| Internationalization / multi-currency | ❌ (INR only) | ✅ | ✅ | ✅ | ✅ | L | Single-market |

### 3.8 Platform & Trust
| Feature | Flipkart | Amazon | Lazada | Alibaba | Shopee | Severity | Notes |
|---|---|---|---|---|---|---|---|
| Rate limiting / abuse protection | ❌ (only stream cap) | ✅ | ✅ | ✅ | ✅ | H | No global throttle |
| Refresh-token rotation / session mgmt | 🟡 (single JWT cookie) | ✅ | ✅ | ✅ | ✅ | M | No refresh/revoke |
| SEO (SSR/metadata/structured data) | 🟡 (CRA SPA, MetaData) | ✅ | ✅ | ✅ | ✅ | M | CSR limits crawlability |
| Public API / webhooks | ❌ | ✅ | ✅ | ✅ | ✅ | L | — |

**Top competitor strengths this repo most visibly lacks:** persistent cross-device cart, returns/refunds, COD, coupons/offers, search autocomplete + sort + facets, product variants, address book, and (strategically) a multi-seller layer.

---

## 4. Prioritized Feature Backlog

Scored with **RICE** (Reach 1-10 × Impact 1-3 × Confidence 0.5-1 ÷ Effort in T-shirt-as-number S=1/M=2/L=3/XL=5). Higher = do sooner. Grouped via MoSCoW.

| # | Feature | MoSCoW | Reach | Impact | Conf | Effort | RICE | Primary metric |
|---|---|---|---|---|---|---|---|---|
| F1 | Server-side persistent cart + address book | Must | 9 | 3 | 0.9 | M | 12.2 | Conversion, cross-device retention |
| F2 | Coupons / promo codes + cart-level offers | Must | 8 | 3 | 0.8 | M | 9.6 | AOV, conversion |
| F3 | COD + payment-method expansion (UPI/EMI) | Must | 8 | 3 | 0.7 | L | 5.6 | Conversion (India) |
| F4 | Returns / cancellations / refund (RMA) | Must | 7 | 3 | 0.8 | L | 5.6 | Trust, repeat purchase, CSAT |
| F5 | Search autocomplete + sort + brand facets | Must | 9 | 2 | 0.8 | M | 7.2 | Search→cart conversion |
| F6 | Product variants (size/color/SKU) | Should | 7 | 3 | 0.7 | L | 4.9 | Conversion, catalog depth |
| F7 | Personalized recommendations | Should | 8 | 2 | 0.6 | L | 3.2 | AOV, session depth |
| F8 | Global rate limiting + auth hardening (refresh tokens) | Should | 10 | 2 | 0.9 | S | 18.0 | Security, uptime |
| F9 | Notifications service (in-app + push, beyond email) | Should | 7 | 2 | 0.7 | M | 4.9 | Re-engagement, retention |
| F10 | Verified-purchase reviews + review images + Q&A | Should | 6 | 2 | 0.7 | M | 4.2 | Trust, conversion |
| F11 | Flash sales / time-boxed deals engine | Could | 6 | 2 | 0.6 | M | 3.6 | GMV spikes, urgency |
| F12 | Loyalty / cashback coins | Could | 6 | 2 | 0.5 | L | 2.0 | Retention, LTV |
| F13 | SEO: SSR/structured data + invoices/PDF | Could | 7 | 2 | 0.6 | L | 2.8 | Organic traffic |
| F14 | Multi-seller marketplace (onboarding, payouts) | Won't (now) | 5 | 3 | 0.5 | XL | 1.5 | GMV, supply (strategic, phase 2) |
| F15 | Live commerce / gamification | Won't (now) | 4 | 2 | 0.5 | XL | 0.8 | Engagement (Shopee parity) |

**Quick wins (high RICE, low effort):** F8 (rate limiting + auth hardening), then F1, F5, F2.

---

## 5. Mini-PRDs (top priorities)

### F1 — Server-side Persistent Cart + Address Book
- **Objective:** Move cart/wishlist/save-for-later off `localStorage` into the DB so they sync across devices and survive sessions; add a multi-address book.
- **User stories:**
  - As a shopper, I want my cart to follow me across devices so I don't lose items.
  - As a shopper, I want to save multiple addresses so checkout is one tap.
- **Acceptance criteria:**
  - Given a logged-in user adds an item on device A, when they log in on device B, then the item appears in their cart.
  - Given a guest with a localStorage cart logs in, when login completes, then guest and server carts merge without duplicates.
  - Given a saved address, when checking out, then it is selectable and the order snapshots it.
- **Functional:** `Cart` + `Address` models keyed by user; merge-on-login; cart endpoints (GET/PUT/DELETE); address CRUD.
- **Non-functional:** Cart read < 100ms p95; optimistic UI; backward-compatible migration from localStorage.
- **KPIs:** Cart abandonment ↓, cross-device conversion ↑, checkout time ↓.
- **Risks:** Merge conflicts (guest vs. server); stock/price drift between add-time and checkout (already mitigated by server-side recompute in `newOrder`).

### F2 — Coupons / Promo Codes + Cart-level Offers
- **Objective:** Introduce a discount engine: code-based and rule-based (cart total, category, first-order).
- **User stories:** As a shopper, I want to apply a promo code at checkout and see the discount reflected before paying.
- **Acceptance criteria:**
  - Given a valid, unexpired, usage-eligible code, when applied, then the order total recomputes server-side and the discount is itemized.
  - Given an invalid/expired/over-limit code, when applied, then a clear error is returned and the total is unchanged.
  - Discount is validated **server-side at order creation**, never trusted from the client.
- **Functional:** `Coupon` model (type, value, min cart, expiry, usage caps, per-user caps); validation service; apply/remove in cart; integrate into `newOrder` total recomputation.
- **Non-functional:** Atomic usage-count increments to prevent over-redemption under concurrency (mirror the existing `$gte` stock pattern).
- **KPIs:** AOV, conversion on cart page, promo redemption rate.
- **Risks:** Stacking rules; abuse — needs per-user caps + rate limiting (F8).

### F3 — COD + Payment Method Expansion
- **Objective:** Add Cash-on-Delivery and broaden online methods (UPI/cards/netbanking/EMI) alongside existing Paytm.
- **User stories:** As a shopper, I want to pay cash on delivery so I can buy without prepaying.
- **Acceptance criteria:**
  - Given COD is eligible (pincode/amount rules), when selected, then an order is created with `paymentInfo.status = "COD-Pending"` and no gateway call.
  - Given COD order delivered, when admin marks delivered, then payment status updates to collected.
  - Idempotency on order creation is preserved for both COD and prepaid.
- **Functional:** Payment-method abstraction; COD eligibility rules; reconcile COD in order lifecycle; keep Paytm path intact.
- **Non-functional:** Money paths must be exactly-once and auditable.
- **KPIs:** Conversion (esp. tier-2/3), payment-failure drop-off.
- **Risks:** COD fraud/RTO; needs cancellation + returns (F4).

### F4 — Returns / Cancellations / Refunds (RMA)
- **Objective:** Customer-initiated cancellations (pre-ship) and returns (post-delivery) with refund tracking.
- **User stories:** As a shopper, I want to cancel before shipping and return within a window so I'm protected.
- **Acceptance criteria:**
  - Given an order in `Processing`, when the user cancels, then status → `Cancelled` and any reserved stock is restored atomically.
  - Given a delivered order within the return window, when a return is requested, then an RMA is created and tracked to refund.
  - Refund amount is computed server-side from the order, not the client.
- **Functional:** Return/cancellation states added to order lifecycle; `Return`/RMA entity; stock restoration (reverse of `updateStock`); refund record + gateway refund hook.
- **Non-functional:** Reversible, transactional stock changes; full audit trail.
- **KPIs:** Repeat purchase rate, CSAT, refund cycle time.
- **Risks:** Refund-gateway reconciliation; window-policy abuse.

### F5 — Search Autocomplete + Sort + Brand Facets
- **Objective:** Upgrade discovery: typeahead suggestions, sort options, and brand/attribute facets on top of the existing `$text` search.
- **User stories:** As a shopper, I want suggestions as I type and to sort by price/popularity so I find items faster.
- **Acceptance criteria:**
  - Given 2+ typed characters, when typing, then ranked suggestions return in < 150ms.
  - Given a results page, when I choose a sort, then results reorder server-side and pagination stays correct.
  - Given brand facets, when I select brands, then results filter and counts update.
- **Functional:** `/products/suggest` endpoint; `sort` query param (price asc/desc, newest, popularity by ratings/numOfReviews); brand facet aggregation; consider Atlas Search/Algolia for typo-tolerance (decision flagged for data validation).
- **Non-functional:** Index-backed; no full collection scans (consistent with current `$text` discipline).
- **KPIs:** Search→cart conversion, zero-result rate, search exit rate.
- **Risks:** Index/source drift if an external engine is added — needs sync pipeline.

### F8 — Global Rate Limiting + Auth Hardening (quick win)
- **Objective:** Add global request throttling and refresh-token rotation/revocation; today only SSE streams are capped and a single JWT cookie is issued.
- **Acceptance criteria:**
  - Given excessive requests from an IP/user, when the limit is exceeded, then a 429 is returned with backoff headers.
  - Given a refresh token, when used, then it rotates and the old one is revoked; logout revokes server-side.
- **Functional:** Express rate-limit middleware (login/forgot-password/order/payment endpoints prioritized); refresh-token store; revocation on logout/password change.
- **Non-functional:** Throttle store survives multi-instance (Redis — the bus already supports Redis).
- **KPIs:** Abuse/credential-stuffing incidents, auth-related error rate.
- **Risks:** Over-throttling legitimate bursts; tune per route.

---

## 6. Agent Task Distribution & Orchestration

Specialist agents available in this fleet are mapped to each feature. Each task has an **input/output contract** so handoffs are clean and no output is orphaned.

### 6.1 Agent roles (this fleet)
- **project-context-manager** — single source of truth; loads/records shared state, domain model, decisions.
- **orchestrator** — sequences agents, resolves cross-agent conflicts, assembles deliverables.
- **api-architect** — endpoint contracts, OpenAPI, error envelopes, client/server parity.
- **backend-engineer** — service/business logic, validation, transactional boundaries.
- **database-architect** / **data-migration-engineer** — schema/index design; zero-downtime migrations & backfills.
- **payment-integration-engineer** — money paths (COD/refunds/gateways), idempotency.
- **search-engineer** — search index, suggest, relevance, sort/facets.
- **auth-engineer** — refresh tokens, session/revocation, RBAC.
- **caching-strategist** — read caching + invalidation (cart, suggest, facets).
- **realtime-engineer** — SSE/pub-sub for notifications (extends existing bus).
- **integration-engineer** — third-party (push/SMS, carriers) wiring, retries, webhooks.
- **frontend-architect** + **ui-component-designer** + **responsive-css-specialist** — UI layer.
- **accessibility-engineer** / **seo-engineer** — a11y & crawlability gates.
- **test-engineer** — test strategy across layers.
- **code-reviewer** — pre-merge quality gate.

### 6.2 Feature → agent map (with contracts)

| Feature | Lead | Supporting | Key contract (in → out) |
|---|---|---|---|
| F1 Persistent cart + addresses | database-architect | api-architect, backend-engineer, frontend-architect, data-migration-engineer, test-engineer | Schema → cart/address API contract → service + merge logic → migration → UI binding |
| F2 Coupons/offers | backend-engineer | database-architect, api-architect, payment-integration-engineer, ui-component-designer | Coupon schema → validation/apply service → total recompute hook in `newOrder` → cart UI |
| F3 COD + payments | payment-integration-engineer | api-architect, backend-engineer, frontend-architect | Method abstraction contract → COD lifecycle + reconcile → checkout UI |
| F4 Returns/refunds | backend-engineer | payment-integration-engineer, database-architect, api-architect, frontend-architect | Lifecycle states → RMA service + stock restore → refund hook → returns UI |
| F5 Search suggest/sort/facets | search-engineer | api-architect, backend-engineer, caching-strategist, frontend-architect | Index/analyzer design → suggest+sort+facet contract → cached endpoints → UI |
| F8 Rate limit + auth | auth-engineer | backend-engineer, caching-strategist (Redis store), test-engineer | Throttle policy + token model → middleware + revocation → tests |
| F9 Notifications | realtime-engineer | integration-engineer, backend-engineer, frontend-architect | Channel contract (in-app via SSE bus + push) → emitters on order events → UI tray |
| F6/F7/F10+ | (later phase) | per above | Driven after F1–F5 land |

### 6.3 Dependency graph (textual)

```
project-context-manager (load shared state)
        │
        ▼
   orchestrator (plan + sequence)
        │
   ┌────┴───────────────────────────────────────────────┐
   ▼                                                     ▼
[F8 auth + rate limit]                          [F5 search suggest/sort/facets]
 auth-engineer → backend-engineer                search-engineer → api-architect
        │ (foundation: protects all new endpoints)        → backend-engineer → caching → FE
        │                                                  (parallel to F8; shares no blocker)
        ▼
[F1 persistent cart + addresses]
 database-architect → api-architect → backend-engineer → data-migration-engineer → FE
        │ (cart is the substrate offers/checkout build on)
        ▼
[F2 coupons]  ── depends on F1 cart total path
 database-architect/backend-engineer → api-architect → payment-integration → FE
        │
        ▼
[F3 COD + payments] ── depends on F1 (addresses) + F2 (final total)
 payment-integration-engineer → api-architect → backend-engineer → FE
        │
        ▼
[F4 returns/refunds] ── depends on F3 (payment/refund path) + order lifecycle
 backend-engineer + payment-integration-engineer → api-architect → FE
        │
        ▼
[F9 notifications] ── consumes order/return events (extends existing realtime bus)
 realtime-engineer + integration-engineer
        │
        ▼
   code-reviewer (gate) ──► test-engineer (gate) ──► project-context-manager (record)
```

**Parallelizable (no shared blocker):** F8 and F5 can run fully in parallel from the start (auth/throttling vs. search). Within F1, schema (database-architect) must precede API contract (api-architect) which must precede service logic (backend-engineer) — sequential.

**Strictly sequential chain:** F1 → F2 → F3 → F4 (each builds on the prior's cart/total/payment surface). F9 is last (it consumes events the others emit).

**No circular dependencies:** every arrow flows forward; F9 only consumes, never feeds back.

### 6.4 RACI

| Activity | Responsible | Accountable | Consulted | Informed |
|---|---|---|---|---|
| Schema & migrations | database-architect / data-migration-engineer | orchestrator | backend-engineer | project-context-manager |
| API contracts | api-architect | orchestrator | frontend-architect, backend-engineer | test-engineer |
| Business logic | backend-engineer | orchestrator | api-architect, database-architect | code-reviewer |
| Money paths (COD/refunds/coupons total) | payment-integration-engineer | orchestrator | backend-engineer | test-engineer |
| Search index/relevance | search-engineer | orchestrator | caching-strategist | frontend-architect |
| Auth/rate limiting | auth-engineer | orchestrator | backend-engineer | all |
| UI implementation | frontend-architect + ui-component-designer | orchestrator | accessibility-engineer | — |
| Quality gates | code-reviewer + test-engineer | orchestrator | all leads | project-context-manager |
| Shared state of record | project-context-manager | project-context-manager | all | all |

### 6.5 Synchronization points & cadence
- **SSOT:** `project-context-manager` holds the canonical domain model, decisions, and open questions. Every agent reads it at task start and writes findings at task end.
- **Handoff gates:** (1) schema frozen → API contract; (2) API contract frozen → parallel BE + FE build against the contract; (3) feature complete → code-reviewer → test-engineer → record in SSOT.
- **Shared artifacts:** OpenAPI spec (api-architect), schema/migration docs (database-architect), error-envelope standard (api-architect) reused by all.
- **Cadence:** orchestrator runs a sync at each gate; daily async standup recorded to SSOT; conflicts escalated to orchestrator for resolution.

---

## 7. Risks, Open Questions & Next Steps

### Risks / anti-patterns to avoid
- **Trusting client values for money** — already correctly avoided in `newOrder`; coupons/COD/refunds must follow the same server-side-authority rule.
- **localStorage as source of truth** — F1 must define a clean guest→server **merge** strategy or carts will duplicate/clobber.
- **Search index drift** — if F5 adopts an external engine (Algolia/Atlas Search), a sync pipeline + reindex job is mandatory.
- **Concurrency on counts** — coupon usage caps need the same atomic `$gte`/`$inc` discipline already used for stock.
- **Unthrottled endpoints** — F8 should land early; login/forgot-password/payment routes are currently unprotected from abuse.

### Open questions (need product/data validation before committing engineering)
1. Is the long-term target a **single-vendor store** or a **multi-seller marketplace** (F14)? This changes data model fundamentals.
2. Which **payment methods** are in scope first (COD vs. UPI vs. EMI), and which gateway (continue Paytm vs. re-enable Stripe vs. Razorpay)?
3. **Returns policy** windows and refund SLAs — policy decision blocks F4 acceptance criteria.
4. Search relevance: is **MongoDB Atlas Search** acceptable, or is a dedicated engine (Algolia/Elasticsearch) warranted? Needs query-volume data.
5. Notification channels: in-app + email only, or add **web push / SMS / WhatsApp**?

### Recommended next steps
1. Confirm the five open questions with product.
2. Sprint 0: land **F8** (quick win, protects everything) in parallel with **F5 phase 1** (sort + facets, no external engine yet).
3. Sprint 1–2: **F1** (persistent cart + address book) as the substrate.
4. Sprint 3+: **F2 → F3 → F4** sequentially, then **F9**.
5. Defer **F14/F15** (marketplace, live commerce) to a phase-2 strategic track.

---

*Every backlog item above traces to a specific gap in Section 3 and a business metric in Section 4. The orchestration graph in Section 6 has no orphaned outputs and no cycles. Items marked inference/assumption require validation before engineering commitment.*
