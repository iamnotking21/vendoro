---
name: project-dead-link-audit
description: Audit of account/admin/footer dead links — most are wiring-to-existing-features, not missing builds
metadata:
  type: project
---

User identified account/admin/footer menu items rendered with no functionality (dead `to="/"` or inert `href="#"` links). Audit done 2026-06-28.

Key finding — the **address book is the cheapest quick win**: full backend (userModel.addresses subdoc + addressController CRUD + addressRoute) AND full redux (addressAction/Reducer/constants) already exist and are consumed in `Shipping.jsx` checkout. The only gap is a standalone "Manage Addresses" account page + route; the sidebar link points to "/". Same pattern for Wishlist (works at /wishlist via localStorage redux) and Coupons (applyCoupon works in cart) — the dropdown/sidebar entries just aren't pointed at the existing routes.

Why: distinguishes near-zero-effort UI wiring from real builds so effort estimates stay honest.

How to apply: before estimating any of these items, check `frontend/src/actions` + `backend/routes` for an existing implementation. Net-new items needing schema work: Mobile Number edit + PAN Card (userModel has no top-level phoneNo/PAN field), Notifications (no model/route at all), My Reviews list (productModel embeds reviews but no per-user "my reviews" endpoint).

UPDATE 2026-06-28 — user OVERRODE the "leave as external links" recommendation. The former-vanity items (Sell on Flipkart, Advertise, 24x7 Customer Care, Gift Cards, Saved UPI, Saved Cards) are now IN scope as "build our own version, never depend on real Flipkart URLs." Hard guardrail: Saved Cards / Saved UPI / Gift Cards store ONLY non-sensitive tokens (card last4/brand/expiry/holder, UPI VPA, gift-card code+balance) — NEVER full PAN or CVV. F5 orchestration in `docs/F5-account-menu-orchestration-plan.md`.

UPDATE 2026-06-28 (wave 2) — **F5 has since been largely BUILT.** As of now these components+routes exist: UpdatePassword (`/password/update`), GiftCards (`/account/gift-cards`), SavedUpi (`/account/upi`), SavedCards (`/account/cards`), MyCoupons (`/account/coupons`), MyReviews (`/account/reviews`), Notifications + NotificationPreferences, SellOnFlipkart (`/sell`), Advertise (`/advertise`), CustomerCare (`/support`). Backend: supportController (tickets: create/get/reply), sellerController, adLeadController in `leadRoute.js`; notificationRoute, vaultRoute. **Admin panel is FULLY functional** (CRUD products/orders/users/reviews via redux thunks + DataGrid + confirm dialogs + MainData analytics) — any "admin has no functionality" claim is OUTDATED; audit, don't rebuild.

Consequence for the latest (footer + My Chats) request: nearly every "non-functional" item is now a DEAD LINK to an EXISTING page, i.e. pure FE wiring. Genuinely net-new = **My Chats only** (no chat/conversation/message model anywhere). Footer About/Help/Policy group still renders inert `href="#"` with the `redirect` array pointing at real flipkart.com (unused) — needs our-own static content pages (recommend ONE generic ContentPage + slug config, not 16 components). Real small gap: admin support-ticket inbox (`replyToTicket` exists, no admin list view). Full plan: `docs/feature-strategy/non-functional-features-plan.md`.
