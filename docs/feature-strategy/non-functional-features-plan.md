# Non-Functional UI Elements — Strategy, Backlog & Orchestration Plan

Author: ecommerce-feature-strategist · Date: 2026-06-28
Stack: MongoDB + Mongoose, Express (CJS) under `/api/v1` with `{ success, ... }` envelope, React + Redux (thunks in `frontend/src/actions`), same-origin deploy, access+refresh JWT cookies with `tokenVersion` revocation.
Status: **strategy + orchestration plan. Build only on explicit go-ahead, wave by wave.**

---

## 0. TL;DR — the single most important finding

The list of "non-functional UI elements" is **mostly dead links pointing at features that already exist in the repo**, not missing features. Grounding the audit in the actual code (App.js routes, controllers, routes/, components) shows:

| Reality | Items |
|---|---|
| **Already fully built — just not linked** (pure UI wiring, hours of work) | Change Password, Gift Cards, Coupons, Notifications, Sell on Flipkart, Advertise, Help Center / Contact Us (support tickets), the footer bottom-tab (Sell / Advertise / Gift Cards / Help Center) |
| **Already fully built — claim is outdated** | **Admin Panel.** It is NOT "no functionalities." It has working CRUD for products, orders, users, and reviews (DataGrid + redux thunks `getAdminProducts`/`deleteProduct`/etc. + confirm dialogs + analytics dashboard `MainData`). See `frontend/src/components/Admin/*` and `backend/routes/userRoute.js` admin routes. |
| **Genuinely net-new (real build)** | **My Chats** (no model, no route, no component anywhere). |
| **Need our-own static content pages** | Footer About/Help/Policy group (About Us, Careers, Flipkart Stories, Press, Flipkart Wholesale, Corporate Information, Payments, Shipping, Cancellation & Returns, FAQ, Return Policy, Terms of Use, Security, Privacy, Sitemap, EPR Compliance) |
| **Legitimate external links** | Social (Facebook, Twitter, YouTube) — real third-party URLs, not Flipkart product URLs, so allowed |
| **Real but small content gap** | A browsable **Help Center hub** landing (today only the ticket form at `/support` exists), and an **admin support-ticket inbox** (the `replyToTicket` endpoint exists but admins have no list view) |

Guardrail carried forward from the F5 plan and memory: **never depend on real `flipkart.com` URLs** for our own features, and **never store full PAN/CVV**. The current `Footer.jsx` `redirect` fields point at real `flipkart.com` pages but are inert (`href="#"` + `preventDefault`), so removing that dependency is mandatory, not optional.

---

## 1. Evidence (what the code actually shows)

- `frontend/src/components/Layouts/Footer/Footer.jsx` — every About/Help/Policy/Social link renders as `<a href="#" onClick={e => e.preventDefault()}>`; the `redirect` array (pointing at real flipkart.com) is **never used**. The bottom tab (Sell / Advertise / Gift Cards / Help Center) is identically inert.
- `frontend/src/components/Layouts/Header/PrimaryDropDownMenu.jsx` — `My Chats`, `Coupons`, `Gift Cards`, `Notifications` all have `redirect: "/"` (dead), while real pages exist at `/account/coupons`, `/account/gift-cards`, `/account/notifications`. Also `Supercoin Zone` / `Flipkart Plus Zone` are vanity placeholders.
- `frontend/src/components/Layouts/Header/SecondaryDropDownMenu.jsx` — already correctly wired to `/sell`, `/support`, `/advertise`, `/account/notifications/preferences`; only `Download App` is intentionally inert.
- `frontend/src/App.js` — routes already exist for `/password/update` (UpdatePassword), `/account/gift-cards`, `/account/coupons`, `/account/notifications`, `/sell`, `/advertise`, `/support`, and the full `/admin/*` suite.
- `backend/routes/userRoute.js` — `PUT /password/update` (updatePassword), full `/admin/users` + `/admin/user/:id` CRUD already wired.
- `backend/routes/leadRoute.js` + `backend/controllers/supportController.js` — support tickets already exist: `POST/GET /support/tickets`, `GET /support/tickets/:id`, `POST /support/tickets/:id/reply`. Seller applications and ad leads also exist with admin list endpoints. **There is no admin list endpoint for support tickets.**
- `frontend/src/components/Support/CustomerCare.jsx` — a working ticket-raise + my-tickets page at `/support`.
- No `chat`/`conversation`/`message` model, route, controller, action, or component exists anywhere → My Chats is net-new.

---

## 2. Competitive gap analysis (per item)

Categories: **WIRE** = built, just point the link · **CONTENT** = needs our own static/CMS-lite page · **EXTERNAL** = real third-party link · **BUILD** = net-new feature · **AUDIT** = claimed missing but exists, verify instead.

### 2.1 Account / user menu

| Item | What Flipkart/Amazon does | Recommended behavior here | Category | Effort |
|---|---|---|---|---|
| My Chats | Buyer↔seller/brand & support messaging thread list with unread badges, real-time delivery | Build a self-contained conversational thread system (user ↔ support/system), live via existing SSE layer | **BUILD** | L |
| Change Password | Authenticated password change with old-password re-auth | Already built (`UpdatePassword`, `PUT /password/update`). Add the menu link; verify acceptance | **WIRE** | XS |
| Help Center | Browsable help-topic hub + search + "contact us" entry | Build a lightweight Help Center hub at `/help-center` that links to FAQ content + the existing `/support` ticket flow | **CONTENT + WIRE** | S |
| Contact Us | Contact options + form that opens a ticket/email | Point to `/support` (existing ticket flow); optionally a `/contact` info page with channels | **WIRE** | XS |

### 2.2 Footer — About / Help / Policy (informational)

| Item | Flipkart/Amazon equivalent | Recommended behavior | Category | Effort |
|---|---|---|---|---|
| About Us | Company story page | Our own static page `/pages/about` | CONTENT | S |
| Careers | Jobs portal | Our own static page `/pages/careers` (demo copy, no real ATS) | CONTENT | XS |
| Flipkart Stories | Corporate blog | Our own static page `/pages/stories` | CONTENT | XS |
| Press | Press/news room | Our own static page `/pages/press` | CONTENT | XS |
| Flipkart Wholesale | B2B sister site | Our own static page `/pages/wholesale` | CONTENT | XS |
| Corporate Information | CIN/legal entity info | Our own static page `/pages/corporate` | CONTENT | XS |
| Payments | How payments work | Static policy page `/pages/payments` | CONTENT | XS |
| Shipping | Shipping info | Static policy page `/pages/shipping` | CONTENT | XS |
| Cancellation & Returns | Returns help | Static page `/pages/returns-help` (link to real returns flow) | CONTENT | XS |
| FAQ | FAQ index | Reuse the Help Center hub content | CONTENT | — |
| Return Policy | Legal returns policy | Static policy page `/pages/return-policy` | CONTENT | XS |
| Terms Of Use | Legal | Static policy page `/pages/terms` | CONTENT | XS |
| Security | Payment security info | Static policy page `/pages/security` | CONTENT | XS |
| Privacy | Privacy policy | Static policy page `/pages/privacy` | CONTENT | XS |
| Sitemap | HTML sitemap of routes | Auto-generated route index page `/sitemap` | CONTENT | S |
| EPR Compliance | E-waste compliance | Static policy page `/pages/epr` | CONTENT | XS |

> All 16 are best served by **one generic content-page system** (a config map of `slug → {title, body}` + a single `<ContentPage>` component + one wildcard route), NOT 16 hand-built components. This collapses ~16 XS items into one S/M item.

### 2.3 Footer — Social

| Item | Recommended behavior | Category | Effort |
|---|---|---|---|
| Facebook / Twitter / YouTube | Real external links opening in a new tab (`target="_blank" rel="noopener noreferrer"`). These are genuine third-party brand presences, allowed under the guardrail. | EXTERNAL | XS |

### 2.4 Footer — bottom tab

| Item | Recommended behavior | Category | Effort |
|---|---|---|---|
| Sell On Flipkart | Repoint to existing `/sell` | WIRE | XS |
| Advertise | Repoint to existing `/advertise` | WIRE | XS |
| Gift Cards | Repoint to existing `/account/gift-cards` | WIRE | XS |
| Help Center | Repoint to `/help-center` (new hub) or `/support` | WIRE | XS |

### 2.5 Admin Panel

| Claim | Reality | Recommendation | Category |
|---|---|---|---|
| "No functionalities" | **False as of current repo.** Products/Orders/Users/Reviews CRUD all work via redux thunks + DataGrid + confirm dialogs; analytics dashboard renders. | Run a **focused functional audit** to find any specific dead button the user saw, then close real gaps only. The one true gap found: **no admin support-ticket inbox** (reply endpoint exists, no list view). | **AUDIT** + small BUILD |

---

## 3. Prioritized backlog (waves)

### Wave P0 — Wiring & truth-up (ship first, almost no backend)
Rationale: highest value-to-effort ratio. Turns ~12 dead links into working features that already exist, and corrects the misleading "dead" UX immediately.

| ID | Work item | Effort | Notes |
|---|---|---|---|
| P0-1 | Repoint `PrimaryDropDownMenu`: Coupons→`/account/coupons`, Gift Cards→`/account/gift-cards`, Notifications→`/account/notifications`; add **Change Password**→`/password/update`; remove/disable Supercoin & Plus Zone vanity items | XS | pure FE |
| P0-2 | Repoint footer **bottom tab**: Sell→`/sell`, Advertise→`/advertise`, Gift Cards→`/account/gift-cards`, Help Center→`/help-center` | XS | pure FE |
| P0-3 | Make footer **Social** links real external (`target=_blank rel=noopener`) | XS | pure FE |
| P0-4 | Wire **Contact Us** + account-menu **Help Center** to `/support` (interim, before hub lands) | XS | pure FE |
| P0-5 | **Admin functional audit** — verify every admin button; document any genuine dead control | S | read-only audit |

### Wave P1 — Content system + Help Center hub + admin ticket inbox
Rationale: removes the real `flipkart.com` dependency in `Footer.jsx`, gives every informational link a destination, and closes the one real admin gap.

| ID | Work item | Effort | Notes |
|---|---|---|---|
| P1-1 | **Generic content-page system**: `contentPages` config (slug→title/body), `<ContentPage>` component, wildcard route `/pages/:slug` + `/sitemap`; repoint all 16 footer About/Help/Policy links to it | M | FE-only; no backend |
| P1-2 | **Help Center hub** at `/help-center`: FAQ topic cards (content) + prominent "Raise a ticket"→`/support` | S | FE-only |
| P1-3 | **Admin support-ticket inbox**: `GET /admin/support/tickets` + admin status update; admin DataGrid view reusing ticket reply endpoint | M | thin backend + admin FE |

### Wave P2 — My Chats (only true net-new build)
Rationale: largest effort, real-time. Demonstrates WebSocket/SSE + a new domain model — strong portfolio value. Build last.

| ID | Work item | Effort | Notes |
|---|---|---|---|
| P2-1 | My Chats end-to-end: conversation + message models, REST endpoints, real-time delivery over existing SSE layer, thread-list + thread-view UI, unread badges; repoint dropdown `My Chats`→`/account/chats` | L | full chain |

Effort key: XS ≈ <2h, S ≈ ~½ day, M ≈ 1–2 days, L ≈ 3–5 days (solo-learner sizing).

---

## 4. Orchestration plan (synchronized, dependency-ordered)

### 4.1 Synchronization model
- **`project-context-manager` = shared source of truth.** Phase 0: it loads canonical state (stack, conventions, existing routes/models, this backlog). After every task it records what landed (new route, model, redux slice, contract) so the next agent is never stale.
- **`orchestrator` = router.** It sequences the waves, enforces the contract below, resolves cross-agent conflicts, and assembles outputs. It implements nothing.
- **Synchronization contract (every task):** input = the artifact(s) named in its "Depends on" cell, already recorded by `project-context-manager`; output = a recorded artifact (route path, endpoint contract, schema, redux slice, component) that downstream tasks consume. No task starts until its dependency is recorded. `code-reviewer` gates each wave merge.
- **Within a feature:** strict chain `database-architect → api-architect → backend-engineer → auth-engineer (ownership gate) → realtime-engineer (if live) → frontend-architect → ui-component-designer → accessibility-engineer → test-engineer`. Wiring/content tasks skip the data/contract/logic stages.

### 4.2 Dependency-ordered work table

| ID | Owner agent(s) | Depends on | Sync contract (consumes → produces) | Parallel? |
|---|---|---|---|---|
| Phase 0 | project-context-manager | — | — → canonical context snapshot | gate (first) |
| P0-1 | frontend-architect | Phase 0 | existing routes → updated dropdown links | ∥ with P0-2/3/4 |
| P0-2 | frontend-architect | Phase 0 | existing routes → updated footer tab | ∥ |
| P0-3 | frontend-architect | Phase 0 | — → external social links | ∥ |
| P0-4 | frontend-architect | Phase 0 | `/support` route → wired Contact/Help links | ∥ |
| P0-5 | code-reviewer + test-engineer | Phase 0 | admin components → audit report of real dead controls | ∥ (read-only) |
| P0 gate | code-reviewer | P0-1..5 | merged P0 → recorded | gate |
| P1-1 | frontend-architect → ui-component-designer → accessibility-engineer | P0 gate | — → content system + `/pages/:slug`, `/sitemap` | ∥ with P1-3 |
| P1-2 | frontend-architect → ui-component-designer | P1-1 (reuses ContentPage) | content system → `/help-center` hub | gated on P1-1 |
| P1-3 | api-architect → backend-engineer → auth-engineer → frontend-architect (admin DataGrid) | P0 gate | ticket model → `GET /admin/support/tickets` + admin view | ∥ with P1-1 |
| P1 gate | code-reviewer + test-engineer | P1-1..3 | merged P1 → recorded | gate |
| P2-1a | database-architect | P1 gate | — → conversation/message schema | gate (first in P2) |
| P2-1b | api-architect | P2-1a | schema → REST contract (list/thread/send/read) | — |
| P2-1c | backend-engineer | P2-1b | contract → controllers/service | — |
| P2-1d | auth-engineer | P2-1c | controllers → owner-scoping + abuse limits | — |
| P2-1e | realtime-engineer | P2-1c | existing SSE layer → live message push channel | ∥ with P2-1d |
| P2-1f | frontend-architect → ui-component-designer | P2-1b + P2-1e | contract + SSE → thread-list/thread-view + redux slice | gated |
| P2-1g | accessibility-engineer → test-engineer | P2-1f | components → a11y pass + tests | gate (last) |
| Close | project-context-manager + documentation-writer | all gates | all artifacts → updated context + docs/ADR | final |

### 4.3 RACI (condensed)
- **A** on API contracts: `api-architect`. **R** server logic: `backend-engineer`. **R** schema: `database-architect`. **R** realtime: `realtime-engineer`.
- **R** UI: `frontend-architect`/`ui-component-designer`. **C** a11y: `accessibility-engineer` (every user-facing wave). **R** verification: `test-engineer` (consulted every wave).
- **C** ownership/security gate: `auth-engineer` (mandatory on My Chats + admin ticket inbox). Merge gate every wave: `code-reviewer`. **A** orchestration: `orchestrator`. State keeper: `project-context-manager`.
- **No orphans / no cycles:** every produced artifact is consumed downstream; P0 and P1-1 need zero new backend and start first; My Chats is fully isolated and runs last.

### 4.4 Recommended invocation sequence
1. `orchestrator` opens the run → `project-context-manager` loads context (Phase 0).
2. Launch **P0-1..P0-5 in parallel** (4 FE wiring tasks + 1 read-only admin audit) → `code-reviewer` P0 gate.
3. Launch **P1-1 and P1-3 in parallel**; **P1-2 gated on P1-1** → P1 gate.
4. Run **P2 as a single strict chain** (P2-1a→…→P2-1g), with P2-1d ∥ P2-1e.
5. `project-context-manager` + `documentation-writer` close out.

---

## 5. PRD-lite specs (top P0/real features)

### 5.1 Change Password (WIRE — already built; verify)
- **Objective:** expose existing authenticated password change from the account menu.
- **Already exists:** `frontend/src/components/User/UpdatePassword.jsx`, route `/password/update`, `PUT /api/v1/password/update` (updatePassword controller, old+new password).
- **Only change:** add a `Change Password → /password/update` entry in `PrimaryDropDownMenu` (and/or Account sidebar).
- **User story:** As a signed-in user, I want to change my password from the account menu, so that I can secure my account without hunting for the page.
- **Acceptance:** Given I open the account menu, When I click Change Password, Then I land on `/password/update`. Given wrong old password, When I submit, Then I see an inline error and the password is unchanged. Given success, Then session remains valid (or rotates per `tokenVersion` policy) and a success toast shows.
- **Risk:** confirm whether a password change should bump `tokenVersion` to revoke other sessions — decision for `auth-engineer`.

### 5.2 My Chats (BUILD — net-new)
- **Objective:** a self-contained messaging center; threads between a user and support/system, delivered live.
- **Data model (`database-architect`):**
  - `Conversation { _id, participants: [userRef], subject, lastMessageAt, lastMessagePreview, unread: { <userId>: count }, status: open|closed, createdAt }`
  - `Message { _id, conversation: ref, sender: userRef|"system", body (text), readBy: [userRef], createdAt }`
  - Indexes: `Conversation` on `participants + lastMessageAt`; `Message` on `conversation + createdAt`.
- **API (`api-architect`, `/api/v1`, owner-scoped):**
  - `GET /chats` → my conversations (sorted by `lastMessageAt`, with unread count)
  - `GET /chats/:id/messages` → paginated messages (marks read for caller)
  - `POST /chats` → start a conversation (subject + first message)
  - `POST /chats/:id/messages` → send a message
  - `PATCH /chats/:id/read` → mark thread read
  - Envelope `{ success, ... }`; 403 if caller not a participant.
- **Realtime (`realtime-engineer`):** reuse existing SSE layer (`backend/realtime/`, pattern of `useOrderStatusStream`); push `new_message` and `unread_count` events to participant streams. No new transport.
- **Auth (`auth-engineer`):** every endpoint `isAuthenticatedUser` + participant check; rate-limit `POST messages` to curb spam; sanitize message body (XSS).
- **UI (`frontend-architect`/`ui-component-designer`):** `/account/chats` thread list (avatar, subject, preview, unread pill, timestamp) + thread view (bubbles, composer, optimistic send, live append); empty state; unread badge on the dropdown `My Chats` entry. Redux slice `chat` (conversations, activeThread, sending).
- **Acceptance:** Given two participants, When one sends a message, Then the other receives it live without refresh and the unread badge increments. Given I open a thread, Then it marks read and the badge clears. Given I am not a participant, When I request a thread, Then I get 403.
- **Non-functional:** SSE reconnect with backoff; message send is idempotent on client retry; messages ordered by `createdAt`.

### 5.3 Admin Panel functionalities (AUDIT — exists; close real gaps only)
- **Objective:** confirm the admin panel works (it does) and close only genuine gaps.
- **Verified working:** product CRUD (`ProductTable` + `getAdminProducts`/`deleteProduct`, `NewProduct`, `UpdateProduct`), order management (`OrderTable`, `UpdateOrder`), user management (`UserTable`, `UpdateUser`, `/admin/user/:id` role/delete), reviews moderation (`ReviewsTable`), analytics (`MainData`), confirm-delete dialog (`Actions`).
- **Real gap found:** no admin **support-ticket inbox** — `POST /support/tickets/:id/reply` exists but admins have no list/view. Spec (P1-3): `GET /api/v1/admin/support/tickets` (paginated, filter by status) + `PATCH /admin/support/tickets/:id` (status) + admin DataGrid view + reply using existing endpoint. `authorizeRoles("admin")` on all.
- **Acceptance of audit:** produce a checklist of every admin control with pass/fail; any fail becomes a tracked backlog item. Do not rebuild working features.

### 5.4 Help Center (CONTENT + WIRE)
- **Objective:** a browsable help hub, not just a ticket form.
- **Already exists:** `/support` (`CustomerCare`) with ticket create + my-tickets, backed by `/support/tickets` endpoints.
- **Build:** `/help-center` hub — FAQ topic cards (content from the P1-1 content system) + search-over-FAQ (client-side filter) + prominent "Still need help? Raise a ticket" → `/support`. Wire account-menu Help Center, footer Help Center tab, and Contact Us to it (Contact Us may go straight to `/support`).
- **User story:** As a shopper, I want to browse common help topics and only raise a ticket if needed, so that I get answers faster.
- **Acceptance:** Given the hub, When I click a topic, Then I see its content. When I click "Raise a ticket", Then I land on `/support`. Given I search "refund", Then matching FAQ entries filter in. No link in the hub points to `flipkart.com`.

---

## 6. Risks, open questions, next steps

**Risks**
- The "Admin Panel has no functionalities" premise is inaccurate vs. current code — building a new admin would duplicate working code. Resolve via the P0-5 audit before any admin build.
- My Chats can scope-creep (buyer↔seller marketplace messaging). Keep MVP to user↔support/system threads; defer multi-party seller chat.
- SSE fan-out for chat must reuse the existing layer; do not introduce a second realtime transport.

**Open questions (need user answer before P2)**
1. My Chats counterpart: support/system only (recommended MVP), or buyer↔seller? 
2. Should a password change revoke other sessions (bump `tokenVersion`)?
3. Help Center content: are demo/placeholder copy acceptable, or do you want real policy text?
4. Did you see a *specific* dead admin button? If so, name it so P0-5 can target it.

**Next steps**
1. Confirm scope of My Chats + the open questions above.
2. Approve P0 (wiring) for immediate execution — lowest risk, highest visible payoff.
3. On approval, `orchestrator` runs §4.4 sequence; `project-context-manager` holds shared state.
