# F9 — Chat Feature: Strategy, Scoping & Multi-Phase Orchestration

Owner: `ecommerce-feature-strategist` (senior BA / TPM). Decision date: **2026-06-29**.
Status: **strategy + orchestration — no feature code in this round.**

This document answers the platform owner's request to build a *complete* self-hosted chat for the
"MyChat" admin surface. It does **three** things the existing F9 docs do not:
1. Reconciles what is **already built** vs **already designed** vs **net-new** (the owner asked for "MyChat with no functionalities" — the honest status is more nuanced).
2. Classifies the owner's **entire exhaustive wish-list** with senior PM pushback (most of it should not be built for a support panel).
3. Lays out a **multi-phase, thin-vertical-slice roadmap** and the **agent orchestration per phase** that *extends* — never duplicates — the four frozen/proposed F9 contracts.

**It does not re-design the schema, API, realtime frames, or the MVP wave plan.** Those are owned and locked elsewhere; this doc cites them and builds on top:
- `docs/F9-chat-schema-contract.md` — **FROZEN** data model (`Conversation` + `Message`).
- `docs/F9-chat-api-contract.md` — **PROPOSED** REST surface (pending reconciliation §9).
- `docs/F9-chat-realtime-contract.md` — **FROZEN** SSE frame surface.
- `docs/F9-realtime-chat-orchestration-plan.md` — recon + **MVP wave plan** (the authoritative MVP orchestration; this doc adds P1→stretch).

Hard constraints (unchanged, non-negotiable): **no third-party chat/media/calling SaaS** (no Twilio/Firebase/Stream/Agora/Pusher/Giphy/Tenor); same-origin JWT httpOnly-cookie auth, `SameSite=Lax`, no CORS; reuse the existing SSE transport (`streamController.openStream` + `bus.js` Redis backplane) and the house `{ success, ... }` envelope; do not read/write/migrate `SupportTicket`.

---

## 1. What is already built vs designed vs net-new

The owner's premise — "MyChat has no functionalities" — is only half true. Two distinct systems are in play, and conflating them is the #1 scoping risk.

### 1.1 Reconciliation table

| Layer | Artifact | Status | Reality |
|-------|----------|--------|---------|
| **Legacy support-ticket chat** | `SupportTicket` model, `supportController`, `leadRoute` ticket routes, SSE `chat` event (`supportEvents.js`), `MyChats.jsx`, admin `SupportTickets.jsx`, Redux `support`/`adminSupport` | **BUILT & SHIPPED** (commit `aea1bd3`) | A *working* async customer↔support thread with live ticket updates. Embedded `replies[]` capped at 100, no per-message `_id`, no receipts/typing/presence. This is the "MyChat" the owner sees — it works, but it is a ticket tool, not a chat. |
| **New chat data model** | `backend/models/Conversation.js`, `backend/models/Message.js` | **BUILT (code), UNTRACKED** | Frozen schema is implemented as Mongoose models. Standalone `Message` collection, per-message `_id`, denormalized `unreadCount`, `serialize()` shapes, indexes. This is the *foundation* slice — effectively done. |
| Chat REST API | `chatController`, `chatRoute` | **DESIGNED ONLY** (contract proposed) | No controller, no route, not mounted. `F9-chat-api-contract.md` is proposed and has 5 open reconciliation items (§9-A…E). |
| Chat realtime | `chatEvents.js`, `presenceTracker.js`, `streamController` extension | **DESIGNED ONLY** (SSE frames frozen) | None of the runtime exists. `streamController.streamNotifications` has **no** `message/receipt/typing/presence` cases yet; the §6 extension points are unimplemented. |
| Chat frontend | new redux slice, `useChatStream` event handlers, chat components | **NOT STARTED** | `useChatStream.js` listens for the legacy `chat` event only. |

### 1.2 The one-line truth
**Schema = done. Contracts = designed (API needs reconciliation). Everything executable below the schema = net-new.** The MVP is *not* a greenfield build — it is "stand up the controller/route/realtime/UI on top of an already-frozen schema, reusing a production-grade SSE layer." That is why the F9 plan rates the MVP at single-digit chain-days.

### 1.3 Net-new for MVP (the real work)
`chatController` + `chatRoute` (mounted in `app.js`) · `chatEvents.js` publishers · `presenceTracker.js` · the `streamController` switch extension · two rate limiters · the **block/report persistence amendment** (the only schema change MVP needs — see §3 T&S) · the chat redux slice + `useChatStream` handlers + chat components.

---

## 2. Product reframing — what this chat is FOR (read before scoping)

This is an **e-commerce platform's support surface**, not a consumer messenger. The chat exists to serve exactly two relationships:

1. **Customer ⇄ Support** (the primary product): a real-time live-chat upgrade of the ticket thread — the business-valuable outcome. Metric levers: **first-response time, resolution time, CSAT, deflection of phone/email volume, conversion rescue** (cart/checkout help).
2. **Support agent ⇄ Support agent** (a later, internal product): team collaboration / hand-off. Lower priority.

Everything in the wish-list must be judged against *those two jobs*. A support desk does **not** need stories, follow, communities, channels, GIFs, stickers, polls, or a social graph. Building them would add attack surface, moderation burden, and storage cost for **zero** support value. I push back on all of it below and the owner should expect that pushback to be the single biggest scope decision.

**Honest framing of "one-to-one messaging":** customer ⇄ shared-Support identity (`role:'support'`, `user:null`) for MVP; narrows to customer ⇄ assigned-agent in P2 with **no schema change** (just stop nulling `senderUser`). "Group chat" only ever means *internal agent collaboration*, never customer-facing groups.

---

## 3. Feasibility & scoping — EVERY wish-list item classified

Legend:
- 🟢 **Build now (MVP)** — high value, feasible self-hosted, in Phase 1.
- 🔵 **Build later (P1/P2)** — feasible self-hosted, lower priority; phase noted.
- 🟣 **Stretch (P3)** — feasible but heavy/low-ROI; only if the support product demands it.
- 🟠 **Hard / Heavy self-hosted** — real, named infrastructure cost called out.
- 🔴 **Not advisable / out-of-scope** — wrong domain, or owned elsewhere; do not build.
- ✅ **Already have / in-progress** — exists or is the foundation slice.

### 3.1 Core Chat

| Wish-list item | Class | Verdict & rationale |
|----------------|-------|---------------------|
| one-to-one messaging | 🟢 MVP | Customer↔support 1:1. Schema + API contract already model it. |
| real-time messaging | 🟢 MVP | SSE-receive + REST-send. Reuses `bus.js`/`streamController`. The headline upgrade. |
| typing indicators | 🟢 MVP | `POST /typing` (throttled, ephemeral) → SSE `typing` frame. Designed (realtime §2.3, §4). |
| online/offline status | 🟢 MVP | `presenceTracker.js` derived from open SSE streams (realtime §5). No persistence. |
| read receipts | 🟢 MVP | Watermark `receipt{status:'read'}` frame (realtime §2.2, §3.2). |
| message delivery status | 🟢 MVP | `sent→delivered→read` rollup; delivery via recipient ack (realtime §3.3-A, recommended). |
| message timestamps | ✅ | `createdAt` on every Message; in `serialize()`. |
| search conversations | 🟢 MVP | Conversation text index on `subject` + `lastMessage.body` already in frozen schema (§4). |
| search **messages** | 🔵 P2 | Searching full `Message.body` needs its own text index (Mongo allows one text index/collection — schema §6 caveat). Distinct, heavier; not MVP. |
| pin conversations | 🔵 P1 | `pinnedFor[]` field already reserved in schema (Phase 2). Per-user, cheap. |
| archive chats | 🔵 P1 | `archivedFor[]` already reserved. Per-user, cheap. |
| delete conversations | 🔵 P1 | "Delete for me" via per-user filter (mirror `Message.deletedFor[]`). Soft only — **never hard-delete** a support record (audit/compliance). |

### 3.2 Messaging

| Item | Class | Verdict |
|------|-------|---------|
| text | ✅ | Core MVP message type. |
| emoji | 🟢 MVP (FE-trivial) | Emoji are just Unicode in `body` — already works. An emoji *picker* is a tiny FE add; fold into MVP composer at near-zero cost. |
| stickers | 🔴 / 🟣 | Out for support. Needs a hosted sticker asset library; no support value. If ever, P3 only. |
| GIF | 🔴 | **Violates self-hosted constraint** (needs Giphy/Tenor) and adds no support value. Do not build. |
| voice messages | 🟣 P3 | Self-hostable (MediaRecorder → file storage → audio player) but heavy; low support ROI vs. typed text + audit-ability. |
| image sharing | 🔵 P1 | `attachments[]` reserved (Phase 2). Needs a self-hosted upload pipeline (§3.6). High support value (screenshots of issues). |
| video sharing | 🔵 P2 | Same pipeline as image but heavy storage/transcoding; lower priority than images. |
| file sharing | 🔵 P1 | Same pipeline as image (docs/invoices). Pair with image in P1-A. |
| document previews | 🔵 P2 | Client-side PDF.js render; depends on file sharing. |
| contact sharing | 🔴 | No contact graph in e-commerce support. Out. |
| location sharing | 🟣 P3 | Marginal (delivery-address help). Low priority; static map render, no third-party maps SDK if self-hosted tiles — otherwise skip. |
| polls | 🔴 | Wrong domain. Out. |
| reactions | 🔵 P2 | `reactions[]` reserved (Phase 2). Cheap but low support value; P2. |
| replies (quote) | 🔵 P1 | `replyTo` reserved (Phase 2). Genuinely useful in support threads. |
| forward messages | 🔵 P2 | Cross-conversation; limited value in 1:1 support. P2. |
| edit messages | 🔵 P2 ⚠️ | `editedAt` reserved. **Audit caution**: editing support transcripts can hide evidence — require edit-history retention or restrict to a short window. |
| delete for everyone | 🔵 P2 ⚠️ | `deletedForEveryone` reserved. Same audit caution — keep a tombstone, never purge content for compliance. |
| message history | ✅ MVP | Cursor pagination on `Message` (API §3.4). Removes the 100-cap. |

### 3.3 Rich Media

| Item | Class | Verdict |
|------|-------|---------|
| camera integration | 🔵 P2 | FE `getUserMedia` → image upload pipeline. Depends on P1-A. |
| audio player | 🟣 P3 | Pairs with voice messages. |
| video player | 🔵 P2 | Pairs with video sharing. |
| image gallery | 🔵 P2 | Lightbox over attachments; depends on P1-A. |
| PDF viewer | 🔵 P2 | PDF.js client-side; depends on file sharing. |
| link previews | 🔵 P2 ⚠️ | Self-hostable OG-tag unfurl service, but **SSRF risk** — must be gated by `security-hardening-expert` (allowlist, no internal IPs) and cached (`caching-strategist`). |
| QR code sharing | 🟣 P3 | Client-side QR lib; niche value (share order/return link). Low priority. |

### 3.4 Calls — ALL WebRTC (the heavy quadrant)

| Item | Class | Verdict |
|------|-------|---------|
| voice calls (1:1) | 🟠 Stretch | **WebRTC** + signalling over the existing transport + **self-hosted STUN/TURN (coturn)**. TURN is mandatory for NAT traversal and is real ops: a public host, ports, bandwidth, credential rotation. Weeks, not days. |
| video calls (1:1) | 🟠 Stretch | Same WebRTC/TURN stack as voice. |
| group voice calls | 🟠 Heavy | Needs a **media SFU** (mediasoup / Janus / LiveKit-self-hosted). Mesh does not scale past ~3–4 peers. Multi-month, dedicated media servers. |
| group video calls | 🟠 Heavy | SFU + bandwidth/CPU scaling. The single most expensive item on the list. |
| screen sharing | 🟠 Stretch | WebRTC `getDisplayMedia`; rides the 1:1 call stack. |
| call history | 🔵 (only if calls) | Trivial once calls exist — a `Message.type:'call'` system row. |
| missed call notifications | 🔵 (only if calls) | Reuse notification bell. |

**Senior recommendation:** Do **not** put calls on the committed roadmap for a support panel. The proven, cheaper pattern is **escalate-to-callback** (agent triggers an outbound phone call via the existing telephony/CRM, off-platform) rather than building/operating WebRTC + TURN + SFU in-house. If the owner insists, scope 1:1 voice/screen-share as an isolated P3 spike with `realtime-engineer` + `cloud-infra-architect` (coturn) and treat group calls as a separate funded project.

### 3.5 Notifications

| Item | Class | Verdict |
|------|-------|---------|
| push (web) | 🔵 P2 | **Self-hosted via Web Push + VAPID** — no third party required. `backend-engineer` (VAPID keys, subscription store) + service worker (`frontend-architect`). |
| email | 🔵 P1 | Reuse the existing mailer for "new support message" when offline. `integration-engineer`. |
| desktop | 🔵 P1 (FE-trivial) | Browser `Notification` API; near-zero cost. |
| mention | 🔵 P2 | Only meaningful in multi-agent/group context; deprioritize until agent assignment (P2). |
| custom sounds | 🔵 P2 | FE-only, trivial; bundle with notification settings. |
| mute conversations | 🔵 P1 | `participants[].notificationsMuted` already reserved in schema. |
| snooze notifications | 🔵 P2 | Per-user timer; low priority. |

### 3.6 Security

| Item | Class | Verdict |
|------|-------|---------|
| end-to-end encryption | 🔴 | **Counterproductive** for support: the platform *must* read content for QA, compliance, training, and abuse review. E2E also imposes a heavy key-management burden. Use **TLS in transit + at-rest controls + access logging** instead. Do not build. |
| 2FA | ✅ (auth domain) | Owned by auth-hardening (`docs/F8-auth-hardening-design.md` / `tokenVersion` model). **Not chat work** — reference, don't duplicate. |
| device management | 🔴 (auth domain) | Auth domain, not chat. |
| login history | 🔴 (auth domain) | Auth domain, not chat. |
| session management | ✅ (auth domain) | Already have: access+refresh JWT, `tokenVersion` revocation, rotation. |
| **block users** | 🟢 MVP (admin-side) | T&S floor. **No persistence in frozen schema (api-contract §9-B)** → needs a `database-architect` amendment. Customer-side block is meaningless vs. a support desk; expose as an **admin** action (api §4.7). |
| **report users** | 🟢 MVP | T&S floor. Same §9-B amendment (a `ChatReport` store or flags on `Conversation`). |
| spam detection | 🔵 P2 | Replace ML ambition with **rate-limiting (MVP) + report-driven review**. True ML spam detection is P2+ and low-ROI for 1:1 support. |
| backup & restore | 🔵 Ops | This is **database/ops backup**, not a chat feature. Defer to platform ops; do not build in-app. |
| privacy controls | 🔵 P2 | Presence visibility / read-receipt opt-out toggles. P2. |

**MVP T&S floor that IS in scope and IS codeable today:** the two rate limiters (`chatSendLimiter`, `chatTypingLimiter`, api §6) and XSS-safe message rendering. The block/report *storage* is the only piece blocked on a schema amendment.

### 3.7 Social

| Item | Class | Verdict |
|------|-------|---------|
| friends list | 🔴 | Wrong domain (support, not social). Out. |
| follow users | 🔴 | Out. |
| user status (presence text) | 🟣 P3 | "online/last-seen" is MVP (§3.1); a free-text *status message* is low-value social cruft. Skip. |
| stories | 🔴 | Out. |
| communities | 🔴 | Out. |
| channels | 🔴 | Out. |
| broadcast messages | 🟣 P3 | Admin→many announcement has *marketing* value but belongs to a notifications/marketing surface, **not** support chat. Marginal; isolate if ever. |
| user badges | 🔴 | Out. |
| user verification | 🔴 | Out — and overlaps with the separate seller-verification domain. |

### 3.8 Scope summary (the headline pushback)
Of ~70 wish-list items: **~13 are MVP, ~14 are P1/P2 feasible, ~8 are stretch/heavy, and ~20 are "do not build" (social graph, E2E, GIF/stickers/polls, contact share, and the 5 auth-domain items).** Building the "do not build" set would roughly *double* the surface for *zero* support value. The owner should approve the **🔴 cut list** explicitly — that single decision is worth more than any feature.

---

## 4. Phased roadmap — thin vertical slices (each independently shippable)

Effort: **S** ≈ ½–1 chain-day · **M** ≈ 1–2 · **L** ≈ 3+ (reuse of SSE/auth/Redux shells assumed). Every slice ships end-to-end (schema→API→realtime→UI→test) so value lands continuously.

### Phase 1 — MVP: real-time live support chat
*(The authoritative orchestration for these slices already lives in `F9-realtime-chat-orchestration-plan.md` §5. Listed here for roadmap completeness; do not re-plan them.)*

| Slice | Scope | Effort | Notes |
|-------|-------|--------|-------|
| **M0** Schema foundation | `Conversation` + `Message` models | — | ✅ **Done** (models written). |
| **M1** Send + live receive | `chatController` send + list/get/history; `chatEvents.publishMessage`; `streamController` `message` case; redux slice; composer + message list | L | Replaces poll/refetch with live push. |
| **M2** Delivery + read receipts | recipient delivery-ack + mark-read; `receipt` frame (watermark); delivery ticks UI | M | Trust signal. |
| **M3** Typing indicator | throttled `POST /typing`; `typing` frame + TTL auto-clear; typing UI | S | Ephemeral, no persistence. |
| **M4** Presence + last seen | `presenceTracker.js`; `presence` frame + `presence:support`/`support:inbox` channels; snapshot-on-connect; presence dot UI | M | Derived from SSE connection map. |
| **M5** Conversation list + search + history pagination | list/inbox endpoints; conversation text search; cursor pagination | S | Schema text index exists. |
| **M6** Trust & safety floor | `chatSendLimiter`/`chatTypingLimiter`; XSS-safe render; **block/report (needs §9-B amendment)** | M | Rate-limit codeable now; block/report blocked on schema amendment. |

**Phase-1 exit:** a customer and an agent hold a live, receipted, typing-aware conversation with presence, searchable history, rate-limited sends, and admin block/report.

### Phase 2 — P1: attachments, notifications, conversation management

**STATUS: Phase 2 (P1-A … P1-E) SHIPPED 2026-06-30** — all five slices built + tested (backend
289 jest pass incl. concurrency/atomic + IDOR; frontend 113 chat tests pass; production build
clean). Contracts updated: api §P1-B/C/D, schema §7. See the changelogs in the contract docs.

| Slice | Scope | Effort | Status |
|-------|-------|--------|--------|
| **P1-A** Image + file sharing | self-hosted upload endpoint (local disk/GridFS), `attachments[]`, `type:'image'\|'file'`, validation, attachment render | L | ✅ shipped (+ image-size dims, serve limiter, GC sweep) |
| **P1-B** Offline notify (email + desktop) | email-on-new-message (reuse mailer), browser `Notification` API | M | ✅ shipped (`utils/chatNotify`, `useChatDesktopNotifications`) |
| **P1-C** Quote-reply | `replyTo` send + denormalized `replyPreview` render | S | ✅ shipped |
| **P1-D** Conversation mgmt | pin / archive / mute / delete-for-me (`pinnedFor`/`archivedFor`/`notificationsMuted`/soft-delete) | M | ✅ shipped (atomic per-user writes) |
| **P1-E** Emoji picker | FE composer enhancement | S | ✅ shipped (curated, dependency-free) |

### Phase 3 — P2: rich messaging + agent productivity

| Slice | Scope | Lead agents |
|-------|-------|-------------|
| **P2-A** Search within messages | ✅ shipped — Message `body` text index + in-conversation `$text` search |
| **P2-B** Reactions / edit / delete-for-everyone | ✅ shipped — reactions; edit (15-min window); delete-for-everyone (tombstone, content retained) |
| **P2-C** Forward messages | ✅ shipped — same-customer privacy guard; copies body + attachment snapshots |
| **P2-D** Media | ✅ video sharing + player, image gallery (lightbox prev/next), camera capture. ⏸ PDF.js preview deferred (serve forces attachment-disposition; heavy dep) |
| **P2-E** Link previews | self-hosted OG unfurl + **SSRF guard** + cache | backend-engineer, security-hardening-expert, caching-strategist |
| **P2-F** Web Push (VAPID) · custom sounds · snooze · mention | self-hosted push, no third party | backend-engineer, integration-engineer, frontend-architect |
| **P2-G** Agent assignment / routing + canned replies | per-agent `senderUser`, narrow `support:inbox`→`support:conversation:<id>` | database-architect, backend-engineer, auth-engineer, realtime-engineer |
| **P2-H** Spam detection (report-driven) + privacy controls | heuristics + review queue; presence/receipt opt-outs | security-hardening-expert, backend-engineer |

### Phase 4 — P3 / Stretch (only if the support product demands it)
Voice messages + audio player · **1:1 WebRTC voice/video + screen share (self-hosted coturn STUN/TURN)** · group calls (SFU — separate funded project) · location/contact/QR sharing · broadcast announcements (marketing surface, not support). GIF/stickers/polls remain **not recommended**.

### Explicit DO-NOT-BUILD (carry forward in every phase)
E2E encryption · social graph (friends/follow/stories/communities/channels/badges/verification) · GIF · contact sharing · polls · 2FA/device-mgmt/login-history/session-mgmt (auth domain) · in-app backup/restore (ops domain).

---

## 5. Agent orchestration per phase

The **MVP orchestration is already complete** in `F9-realtime-chat-orchestration-plan.md` §5 (dependency graph, wave plan, per-agent task contracts, RACI, sync points). **Do not duplicate it.** This section (a) records the *one* MVP amendment the wish-list forces, and (b) supplies the net-new orchestration for P1→P3.

### 5.0 Synchronization contract (the keystone every phase reads first)
`project-context-manager` holds the single source of truth. The four frozen/proposed artifacts (schema, API, realtime, status enums) gate every phase. **Rule:** no agent diverges from a `serialize()` field name or SSE frame shape without a recorded amendment in the owning doc *first*. Field-name drift between the REST body and the SSE `data` is the #1 historical failure mode — the "one serialize() shape" discipline (schema §5.6) is mandatory.

### 5.1 MVP amendment forced by the wish-list (do this before slice M6)
The block/report T&S floor is **contract-only** today (api §9-B: no persistence in the frozen schema). Before M6 can be built:
1. `database-architect` amends `F9-chat-schema-contract.md` with the storage decision — **recommended:** a standalone `ChatReport` collection (`{ conversation, reportedRole, reason(enum), details, status, createdAt }`) + a `blocked`/`blockedAt` flag on `Conversation`. Record the `reason` enum (`['spam','abuse','harassment','other']`) so the API §3.8 shape stops being a guess.
2. `api-architect` resolves §9-A (admin⇄shared-support mapping) and §9-C (support-side `unreadCount`) so the contract leaves "proposed."
3. `auth-engineer` confirms the `support:inbox` subscribe predicate (realtime R1) and block-enforcement (a blocked customer's send → 403).
4. **Then** `backend-engineer` implements M6.

This is a **hard gate**: M6 is blocked until the amendment lands. M1–M5 are unaffected and proceed per the existing wave plan.

### 5.2 P1 orchestration (attachments / notifications / conversation mgmt)

**Critical-path slice = P1-A (self-hosted upload).** It is the root dependency for all later media (P2-D camera/gallery/video/PDF). Sequence it first.

```
WAVE P1.0 — contracts (parallel, both gate the wave)
  database-architect ──► amend schema: attachments[] activation + upload metadata
  api-architect      ──► upload endpoint contract (POST multipart, size/type caps,
                          returns Attachment; send-message type:'image'|'file')
        │  (both frozen + recorded by project-context-manager)
        ▼
WAVE P1.1 — backend + FE scaffold (parallel)
  backend-engineer ──► upload handler + storage adapter (local disk/GridFS, NOT S3 SaaS)
  security-hardening-expert ──► (overlaps) file-type allowlist, magic-byte sniff,
                                 size cap, path-traversal guard, content-disposition,
                                 no-exec storage dir, optional AV hook
  frontend-architect ──► redux: attachment upload state, optimistic send w/ progress
        ▼
WAVE P1.2 — UI + parallel notify tracks
  ui-component-designer ──► attachment bubble, image thumb, file chip, upload progress
  responsive-css-specialist (∥) ──► attachment layout across viewports
  accessibility-engineer (∥) ──► alt text, upload announcements, keyboard
  ── parallel, independent of P1-A ──
  integration-engineer ──► P1-B email-on-message (reuse mailer)
  frontend-architect   ──► P1-B desktop Notification API + P1-E emoji picker
  backend-engineer     ──► P1-C replyTo, P1-D pin/archive/mute/soft-delete (schema fields exist)
        ▼
WAVE P1.3 — harden & ship
  security-hardening-expert (upload re-audit) + test-engineer (upload + notify + mgmt)
        ▼  code-reviewer (gate) ──► git-commit-pusher
```

**Parallelization:** P1-B/C/D/E touch independent surfaces (notifications, reply field, conversation flags, composer) and share no blocking dependency with P1-A — run them concurrently with the upload track. **Sync contract:** the `Attachment` `serialize()` shape (database-architect) is the one artifact both backend and FE bind to; freeze it in WAVE P1.0.

### 5.3 P2 orchestration (rich messaging + agent productivity)

Mostly independent slices that can each run as a small P1-shaped chain. Owners and the one cross-cutting dependency:

| Slice | Owner chain | Key sync contract / risk |
|-------|-------------|--------------------------|
| P2-A search-in-messages | search-engineer → database-architect (Message text index) → backend-engineer → ui | One-text-index-per-collection (schema §6) — decide index vs. separate search collection up front. |
| P2-B reactions/edit/delete-for-everyone | database-architect (activate `reactions[]`/`editedAt`/`deletedForEveryone`) → backend-engineer → security (audit guardrails) → ui | **Audit retention** is the gate: tombstones + edit history, never purge. |
| P2-C forward | backend-engineer → ui | Cross-conversation authz (auth-engineer consulted). |
| P2-D media viewers | backend-engineer (video storage) → ui-component-designer (PDF.js/gallery/player) → responsive/a11y | Depends on **P1-A** upload pipeline. |
| P2-E link previews | backend-engineer (unfurl svc) → **security (SSRF allowlist)** → caching-strategist (cache OG) → ui | SSRF is the blocker — security gates before ship. |
| P2-F web push | backend-engineer (VAPID + subscription store) → integration-engineer (push protocol) → frontend-architect (service worker) → security (key mgmt) | Self-hosted VAPID — confirm no third-party push service sneaks in. |
| P2-G agent assignment/routing | database-architect (assignment field, fill `senderUser`) → auth-engineer (per-agent authz) → backend-engineer → **realtime-engineer (narrow `support:inbox`→`support:conversation:<id>`)** → ui | Realtime channel narrowing is the structural change; coordinate with realtime R9 (private-thread isolation). |
| P2-H spam/privacy | security-hardening-expert (heuristics + review queue) → backend-engineer → ui | Builds on M6 report store. |

**Observability checkpoint (new for P2):** by P2, message/attachment/push volume warrants `observability-engineer` adding structured logging + metrics (send latency, SSE connection count, delivery-receipt lag, push success rate) and alerts. Fold in before P2 ships.

### 5.4 P3 / Stretch orchestration (calls — only if approved)
WebRTC is a **transport change**, not a slice. It needs its own contract round:
- `realtime-engineer` owns the **signalling** design (offer/answer/ICE over the existing SSE channel for receive + REST for send, or a *narrowly-scoped* WS just for signalling) — and must justify it against the "no new transport" principle.
- `cloud-infra-architect` owns **self-hosted coturn (STUN/TURN)** provisioning, ports, bandwidth, credential rotation.
- `security-hardening-expert` owns TURN credential issuance + media-path auth.
- Group calls require an **SFU** (mediasoup/Janus) — treat as a **separate funded project**, not a slice. `microservices-architect` + `cloud-infra-architect` lead.
**Gate:** do not start P3 until the owner has explicitly funded TURN/SFU ops and accepted the multi-week cost. Default recommendation remains *escalate-to-callback* off-platform.

### 5.5 Standing cross-phase roles
- `project-context-manager` — re-freezes contracts at the start of each phase; reconciles field-name drift (the recurring conflict between api-architect and realtime-engineer). **Single source of truth.**
- `code-reviewer` — merge gate at the end of every wave; must be green before `git-commit-pusher`.
- `test-engineer` — integration (send→receive→receipt→presence) + component tests every slice; the existing `DISABLE_RATE_LIMIT` test skip covers the new limiters.
- `documentation-writer` — keeps the F9 doc set current as each amendment lands (especially the schema amendments in §5.1 and P2-B/G).
- `git-commit-pusher` — secret-scan + commit/push; the new `Conversation.js`/`Message.js` are currently untracked and should be committed with slice M0.

### 5.6 RACI delta (only what changes vs. the MVP RACI in the plan §5.5)

| New workstream | R | A | C | I |
|----------------|---|---|---|---|
| Block/report storage amendment | database-architect | orchestrator | auth-engineer, api-architect | all |
| Upload pipeline (P1-A) | backend-engineer | orchestrator | security-hardening-expert, database-architect | ui-component-designer |
| Self-hosted notifications (P1-B/P2-F) | integration-engineer | orchestrator | backend-engineer, frontend-architect | security |
| Agent routing (P2-G) | realtime-engineer | orchestrator | database-architect, auth-engineer, backend-engineer | frontend-architect |
| Calls (P3) | realtime-engineer | orchestrator | cloud-infra-architect, security, microservices-architect | all |
| Observability (P2+) | observability-engineer | orchestrator | backend-engineer | all |

DAG integrity: every output above is consumed (no orphans); the graph remains rooted at the frozen schema; the one added hard gate (block/report amendment → M6) introduces no cycle.

---

## 6. Risks, open questions, next steps

### Risks / anti-patterns
- **Scope creep from the social wish-list** (#1 risk). ~20 items are wrong-domain; building them doubles surface for zero support value. Get the 🔴 cut list signed off.
- **Rebuilding the transport.** No WebSockets for MVP/P1/P2 — reuse SSE. Only P3 calls may introduce a *narrow* signalling transport, and only with justification.
- **Field-name drift** between REST body and SSE `data` — enforce the one-`serialize()`-shape rule.
- **Block/report shipped without storage** — M6 is contract-only until the §5.1 schema amendment lands. Do not let it "look done."
- **Upload pipeline as an attack vector** — P1-A must not ship without the security audit (type/size/path-traversal/no-exec storage).
- **Edit/delete erasing support evidence** — P2-B needs audit-retention guardrails or compliance will reject it.
- **SSRF via link previews** — P2-E gated by security allowlist.
- **Presence accuracy multi-instance** — the support-aggregate count is per-process (realtime R6); MVP is single-instance. Flag before scaling out.

### Open questions for the owner (one batch)
1. **Approve the 🔴 cut list?** (E2E, social graph, GIF/stickers/polls, contact share, auth-domain items.) This is the load-bearing decision.
2. **Shared support identity for MVP, or per-agent from day one?** (Affects whether P2-G assignment is pulled forward. Schema supports either with no migration.)
3. **Block/report storage shape:** standalone `ChatReport` collection (recommended) or flags on `Conversation`? (Unblocks M6.)
4. **Calls — in or out?** If in, fund self-hosted coturn/SFU ops and accept multi-week P3 cost; if out, confirm escalate-to-callback is acceptable.
5. **Attachment storage target:** local disk vs. GridFS for self-hosted upload (no S3/SaaS)? (Shapes P1-A storage adapter.)

### Next steps
1. Owner answers the five questions; orchestrator records decisions via `project-context-manager`.
2. Commit slice M0 (untracked `Conversation.js`/`Message.js`) and finalize the API contract reconciliation (api §9-A…E).
3. Run the existing MVP wave plan (`F9-realtime-chat-orchestration-plan.md` §5.3); insert the §5.1 block/report amendment before M6.
4. On MVP exit, kick P1 starting with the P1-A upload contracts (§5.2).
```
