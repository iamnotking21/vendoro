# F9 — In-House Real-Time Chat: Reconnaissance, Scope & Agent Orchestration Plan

Status: **analysis & plan only — no build this round.** This document is the synchronization keystone the fleet reads from before any chat chain starts.
Decision date: 2026-06-29.
Stack: in-memory MongoDB + Mongoose, Express (CJS) under `/api/v1` with `{ success, ... }` envelope, React + Redux (thunks in `frontend/src/actions`), production build served same-origin on `http://localhost:4000`. Auth = access+refresh JWT **httpOnly** cookies, `tokenVersion` revocation, `SameSite=Lax`, no CORS.
Hard constraint: **no third-party chat SaaS** (no Stream/Sendbird/Firebase/Twilio). Build on the existing Node/Express + Mongo + React stack and the project's own SSE realtime layer.

---

## 1. Codebase reconnaissance — what already exists

**Headline finding:** the app already has a *working* chat-shaped feature, but it is a **support-ticket system**, not a general-purpose chat. The "MyChat" surface is not an empty stub — it is a functional customer↔support ticket thread with live updates. The gap between it and the wishlist is large, but the realtime plumbing the wishlist needs **already exists and is reusable**.

### 1.1 What exists today (cite real paths)

| Layer | File | What it does |
|-------|------|--------------|
| Data model | `backend/models/supportTicketModel.js` | `SupportTicket` doc with **embedded** `replies[]` (capped at 100), `author` enum `['user','support']`, `status` lifecycle (`open/in_progress/resolved/closed`), `priority`, indexes on `{user, updatedAt}`, `{user, status, updatedAt}`, `{status, priority, createdAt}`. `timestamps:true` drives "sort by last activity". |
| Service logic | `backend/controllers/supportController.js` | Owner-scoped CRUD (`createTicket`, `getMyTickets`, `getTicket`, `replyToTicket`) + admin inbox (`getAllTickets`, `getTicketAdmin`, `updateTicketStatus`, `adminReplyToTicket`). Strong ownership discipline (foreign id → 404, never leak existence), input coercion guard (`str()`), 100-message/2000-char caps. |
| Routes | `backend/routes/leadRoute.js` (lines 39–57) | `POST/GET /api/v1/support/tickets`, `GET /support/tickets/:id`, `POST /support/tickets/:id/reply`, admin `/admin/support/tickets[...]`. |
| Realtime bus | `backend/realtime/bus.js` | `EventEmitter` transport with **optional Redis backplane** (single multiplexed channel `flipkart:realtime`); single-instance falls back to in-process. `publish(channel, payload)` / `subscribe()`. |
| Realtime domain | `backend/realtime/supportEvents.js` | `publishTicketUpdate(userId, ticket)` emits `{event:'chat', data}` on the per-user channel `user:<id>`. |
| SSE transport | `backend/controllers/streamController.js` | `openStream()` — shared SSE primitive: per-user cap of **5** concurrent streams (`activeStreams` Map), 25s heartbeat, snapshot-on-connect (self-heal), clean teardown. `streamNotifications` switches on `event` and maps `'chat'|'notification'|'unread'` onto named SSE events. |
| Notifications | `backend/models/notificationModel.js` | Standalone collection, TTL (90d), partial unread index, `serialize()`. Used as the async/offline ping (bell) for support replies. |
| Frontend (user) | `frontend/src/components/Support/MyChats.jsx` | Split-pane conversation list + thread + composer, chat bubbles with delivery alignment, "start new chat" composer. Already styled with the brand design system. |
| Frontend (admin) | `frontend/src/components/Admin/SupportTickets.jsx`, `SupportTicketDetails.jsx` | Agent inbox + thread/reply/status console. |
| Frontend realtime | `frontend/src/hooks/useChatStream.js` | `EventSource('/api/v1/notifications/stream')`, listens for the named `chat` event, capped-backoff reconnect, same-origin httpOnly-cookie auth. |
| Redux | `frontend/src/reducers/supportReducer.js`, `actions/supportAction.js`, `constants/supportConstants.js` | `support` (user) + `adminSupport` (agent) slices; `mergeIntoList` keeps list authoritative; `TICKET_LIVE_UPDATE` merges SSE frames. |

### 1.2 What is reusable vs. what is missing

**Reuse as-is (do NOT rebuild):**
- The **SSE transport** (`openStream` + per-user cap + heartbeat + snapshot-on-connect + Redis backplane). This is a production-grade one-way push layer. Chat *receive* rides this.
- The **per-user channel convention** `user:<id>` with the `{event, data}` envelope. New chat events slot in alongside `chat/notification/unread`.
- The **notification model + bell** for offline/async "you have a new message" pings.
- The **auth model**: `isAuthenticatedUser`, `authorizeRoles('admin')`, same-origin httpOnly cookie auth that already authenticates `EventSource` with zero extra token plumbing.
- The **Redux + split-pane UI shell** in `MyChats.jsx` — the visual skeleton of a chat client already exists.

**Missing for a "real" chat (the actual gap):**
- **No first-class Message entity.** Messages are embedded subdocs capped at 100, with no per-message `_id`. Read receipts, per-message edit/delete/reactions, and forwarding are *impossible* on the current shape. This is the single biggest schema gap.
- **No general Conversation entity.** "Conversation" is conflated with a support ticket (subject/category/status). A real chat needs a participant-based conversation.
- **`author` is a role bucket, not an identity.** `'support'` is not a specific agent user — there is no agent assignment, no "who replied".
- **One-way realtime only.** SSE pushes server→client. Sends go via REST POST (this is *fine* — see §3.1). But there is **no typing, no presence/online-offline, no delivery/read receipt** signalling at all.
- **No attachments / media / voice / calls / search-within-messages.**

---

## 2. Critical architecture decision (read before scoping)

**SSE-receive + REST-send is the correct transport for this product — we do NOT need WebSockets for the MVP.**

- Chat *receive* = the existing SSE channel. Chat *send* = a normal authenticated REST `POST`. This "POST to send, SSE to receive" pattern is a legitimate, widely-used real-time chat architecture and it reuses 100% of the existing transport, auth, backplane, and reconnect logic.
- **Typing indicators**: ephemeral, ride SSE for receive; send via a throttled `POST /typing` (debounced client-side, ~3s TTL, never persisted). No WS needed.
- **Presence (online/offline)**: derive from the existing `activeStreams` Map (a user with ≥1 open SSE stream is "online") plus a last-seen timestamp. No WS needed.
- **WebSockets would only buy us** sub-100ms bidirectional latency and would mean **discarding the entire existing SSE/backplane investment** and re-solving auth, reconnection, per-user caps, and multi-instance fan-out. Not justified for a support-chat product.
- **WebRTC** is the *only* thing the wishlist genuinely cannot do over SSE — voice/video/screen-share calls. That is correctly out of scope (see §3.4).

**Product reframing (honest):** this is an e-commerce admin panel. The business-valuable product is **real-time customer↔support live chat** (the natural evolution of the ticket system), plus an agent console. The wishlist's *social* items (friends, follow, stories, communities, channels, broadcast, badges/verification) are **inappropriate for a support context** and should not be built. "One-to-one messaging" is reframed as customer↔assigned-agent; "group chat" is reframed as internal agent collaboration (a later phase).

---

## 3. Realistic scoping — phase breakdown

### 3.1 Recommended MVP (Phase 1) — "real-time live support chat"
The crisp goal: turn the async ticket thread into a **real-time 1:1 live chat** with the signals users expect, on a proper Message entity, reusing the SSE layer.

| MVP feature | Why it's in | Built on |
|-------------|-------------|----------|
| **Conversation + Message collections** (standalone) | Unlocks every per-message feature later; foundational | new `database-architect` work; migrate/coexist with `SupportTicket` |
| 1:1 customer↔support real-time messaging | Core value; replaces poll/refetch with live push | SSE receive + REST send |
| Real-time message delivery (live push) | The headline upgrade | existing `bus.js` + `streamController` |
| Typing indicators | High perceived-responsiveness, low cost | `POST /typing` + SSE `typing` event |
| Online/offline presence + last seen | Sets reply expectations | `activeStreams` Map + last-seen |
| Delivery + read receipts | Table-stakes trust signal | per-message `status` + receipt event |
| Message timestamps, history (paginated) | Basic usability at scale | cursor pagination on Message |
| Conversation list + search conversations | Navigability | indexed query |
| Block / report user + send rate-limit | Trust & safety **minimum** (non-negotiable for any chat) | `auth-engineer` + `security-hardening-expert` |

**Explicitly NOT in MVP:** attachments, reactions, edit/delete-for-everyone, voice, calls, search-*within*-messages (vs. search conversations).

### 3.2 Phase 2 — rich messaging & agent productivity
Image/file/document sharing + previews · emoji & reactions · replies (quote) · edit · delete-for-everyone · forward · **search within messages** · pin & archive conversations · link previews · mention · mute / snooze · desktop + email notifications · **agent assignment/routing** · canned/quick replies · message-history export. (All build on the Phase-1 Message entity.)

### 3.3 Phase 3 — advanced media & collaboration
Voice messages (record/play) · GIF / stickers · location & contact sharing · polls · QR-code sharing · audio/video/image-gallery/PDF viewers · internal agent **groups** (team collaboration) · broadcast/announcements. Heavier, optional, only if the support product warrants it.

### 3.4 Out of scope / not worth building in-house
Honest "do not build" list — flag these to the user explicitly:
- **End-to-end encryption** — huge effort, and *counterproductive* for support chat where the platform must read content for compliance, QA, and training. Use TLS + at-rest controls instead.
- **WebRTC voice/video, group calls, screen sharing, call history/missed-call** — multi-month; needs STUN/TURN infra and signalling; out of scope for a support panel.
- **Social graph: friends, follow, stories, communities, channels, broadcast-to-followers, badges, verification** — wrong product domain for e-commerce support; do not build.
- **2FA, device management, login history, session management** — these belong to the **auth domain** which is already separately owned (`tokenVersion`, refresh rotation); not chat work. Reference existing auth-hardening (`docs/F8-auth-hardening-design.md`), don't duplicate.
- **Spam detection (ML), backup/restore** — defer; replace MVP "spam detection" with simple rate-limiting + report-driven review.

---

## 4. MVP feature backlog (PRD-style, grounded in repo)

Effort: **S** ≈ ½–1 chain-day, **M** ≈ 1–2, **L** ≈ 3+. All assume reuse of the existing SSE/auth/Redux shells.

| # | Feature | User value | Acceptance criteria (Given/When/Then) | Effort | Depends on |
|---|---------|-----------|----------------------------------------|--------|-----------|
| 1 | **Conversation + Message schema** | Foundation for everything | Given a customer and an agent, When a conversation is created, Then it has participants, lastMessage denorm, and messages are separate docs each with `_id`, `sender`, `body`, `status`, `createdAt` | **L** | — (root) |
| 2 | Send message (REST) | Send a chat message | Given an open conversation, When I `POST` a message, Then it persists with `status:'sent'`, bumps `conversation.updatedAt`, and publishes a `message` SSE frame to the other participant | **M** | #1 |
| 3 | Live receive (SSE) | See messages instantly | Given my stream is open, When the other party sends, Then the message appears without refetch; reconnect self-heals via snapshot | **M** | #1,#2, realtime |
| 4 | Delivery + read receipts | Know it was seen | Given a delivered message, When the recipient's client renders it in an open thread, Then a `receipt` event flips status `sent→delivered→read` for the sender | **M** | #2,#3 |
| 5 | Typing indicator | Conversational feel | Given I type, When ≥1 keystroke within 3s, Then a throttled `POST /typing` emits a `typing` frame that auto-expires; no persistence | **S** | #3 |
| 6 | Presence + last seen | Set reply expectations | Given a user has ≥1 open SSE stream, Then they show "online"; on last stream close, "last seen <ts>" | **M** | #3 |
| 7 | Conversation list + search | Find a chat | Given my conversations, When I open the list, Then they sort by last activity and a query filters by participant/subject | **S** | #1 |
| 8 | Message history pagination | Scale past 100 msgs | Given a long thread, When I scroll up, Then older messages load by cursor (no 100-cap) | **M** | #1 |
| 9 | Block / report + rate-limit | Trust & safety floor | Given abuse, When I block/report a user, Then their sends to me are rejected and flagged; send is rate-limited per the existing `rateLimit` middleware | **M** | #1,#2, auth, security |

---

## 5. Agent Task Distribution & Orchestration (the centerpiece)

### 5.1 The synchronization contract (the keystone every agent reads first)
Before any build chain starts, **`project-context-manager`** records and freezes these four shared artifacts. No downstream agent may diverge from them without a recorded amendment.

1. **Data-model contract** — `Conversation` + `Message` field names & enums (owned by `database-architect`).
2. **API contract** — endpoint paths + `{success, ...}` request/response shapes (owned by `api-architect`).
3. **Realtime contract** — new SSE event names on the `user:<id>` channel and the `{event, data}` envelope (owned by `realtime-engineer`):
   - `message` → full serialized Message · `receipt` → `{messageId, status}` · `typing` → `{conversationId, userId, isTyping}` · `presence` → `{userId, state, lastSeen}`.
4. **Status enums** — delivery `['sent','delivered','read']`; presence `['online','away','offline']`.

These mirror the existing `chat/notification/unread` switch in `streamController.streamNotifications` — new events are **added to that same switch**, not a new transport.

### 5.2 Dependency graph (ASCII — blocking vs. parallel)

```
                 project-context-manager  (load context, publish contract skeleton)
                              │
                 ┌────────────▼─────────────┐
                 │  database-architect  (#1) │   ROOT BLOCKER — schema for Conversation+Message
                 └────────────┬─────────────┘
                              │  (schema frozen + recorded)
              ┌───────────────┴───────────────┐
              ▼                                ▼
     api-architect (#2,7,8,9)        realtime-engineer (events #3,4,5,6)     ← run in PARALLEL
     (REST contract)                 (SSE event design on existing bus)        must agree on field
              │                                │                               names via context-mgr
              └───────────────┬────────────────┘
                              │  (API + realtime contracts FROZEN)
        ┌─────────────────────┼──────────────────────────────┐
        ▼                     ▼                                ▼
  backend-engineer      auth-engineer (#9 ownership,      frontend-architect      ← FE builds against
  (services, send,      block/report, presence privacy)   (redux slice, hooks,      the frozen contract
  publish points)            │  (overlaps backend)         data-fetching plan)       w/ mock data, in
        │                     │                                │                      PARALLEL w/ backend
        │   data-migration-engineer (backfill tickets→        │
        │   conversations, OPTIONAL, parallel)                ▼
        │                                          ui-component-designer
        ▼                                          (message list, ticks, typing,
  realtime-engineer (impl pass: extend             presence dot, composer)
  streamController switch + presence Map +              │
  POST /typing throttle)  ← needs backend publish ──────┤        ┌─────────────────────────┐
        │                                                 ├───────▶│ responsive-css-specialist│ (∥)
        │                                                 │        └─────────────────────────┘
        │                                                 ▼
        │                                          accessibility-engineer
        │                                          (live-region for incoming msgs,
        │                                          keyboard nav, focus mgmt)
        └───────────────────────┬─────────────────────────┘
                                ▼
              security-hardening-expert (rate-limit send, XSS in render,
              SSE auth, block enforcement)   +   test-engineer (integration+component)
                                │
                                ▼
                        code-reviewer  (merge gate)
                                │
                                ▼
                        git-commit-pusher  (secret-scan, commit, push)
```

### 5.3 Wave plan (sequencing + what is genuinely parallel)

- **WAVE 0 — Contracts (the gate).** `project-context-manager` loads context. `database-architect` designs `Conversation`+`Message` (standalone collections, per-message `_id`, indexes for "my conversations by activity" and "messages in conversation by cursor"; decide coexist-vs-migrate with `SupportTicket`). **This blocks everyone.** Once frozen, `api-architect` and `realtime-engineer` run **in parallel** — they touch different surfaces (REST vs. SSE events) but **must agree on field names**; `project-context-manager` is the sync point that reconciles them.
- **WAVE 1 — Backend + FE scaffold (parallel).** With API+realtime contracts frozen: `backend-engineer` builds services + send/list/history/mark-read/search controllers and the `publish()` call sites; `auth-engineer` overlaps to own ownership checks, block/report, and presence privacy; `data-migration-engineer` (optional) backfills tickets. **Simultaneously**, `frontend-architect` builds the redux slice + extends `useChatStream` to handle the new events, coding against the *frozen contract with mock data* — no need to wait for the backend.
- **WAVE 2 — Realtime impl pass.** `realtime-engineer` extends the `streamNotifications` switch with `message/receipt/typing/presence`, adds presence tracking off `activeStreams`, and the throttled `POST /typing`. Needs WAVE-1 backend publish points.
- **WAVE 3 — UI build.** `ui-component-designer` builds the chat components (message list, bubble with delivery ticks, typing indicator, presence dot, conversation-list search) after `frontend-architect`'s structure; `responsive-css-specialist` (split-pane mobile/desktop, already partly present) runs **parallel**; `accessibility-engineer` follows with live-region announcements + keyboard nav.
- **WAVE 4 — Harden & ship.** `security-hardening-expert` (send rate-limit via existing `middlewares/rateLimit.js`, message-render XSS, SSE auth, block enforcement) and `test-engineer` (integration: send→receive→receipt→presence; component) run parallel; `code-reviewer` gates the merge; `git-commit-pusher` scans for secrets and pushes.

### 5.4 Per-agent task contracts (inputs → outputs)

| Agent | Input (consumes) | Output (produces) → consumed by |
|-------|------------------|--------------------------------|
| project-context-manager | this doc | frozen contract record → all |
| database-architect | contract skeleton | Conversation+Message schema + indexes → api-architect, realtime-engineer, backend-engineer |
| api-architect | schema | REST endpoint contract → backend-engineer, frontend-architect |
| realtime-engineer (design) | schema | SSE event spec → backend-engineer, frontend-architect |
| backend-engineer | schema+API+realtime spec | controllers/services + publish call-sites → realtime-engineer (impl), test-engineer |
| auth-engineer | schema+API | ownership/block/report rules → backend-engineer, security |
| data-migration-engineer | schema | tickets→conversations backfill script → backend-engineer |
| realtime-engineer (impl) | backend publish points | extended streamController + presence + typing route → frontend hooks, test-engineer |
| frontend-architect | API+realtime spec | redux slice + SSE hook plan → ui-component-designer |
| ui-component-designer | FE structure | chat components → responsive-css, a11y, test-engineer |
| responsive-css-specialist | components | responsive layout → code-reviewer |
| accessibility-engineer | components | a11y-hardened components → code-reviewer |
| security-hardening-expert | full feature | rate-limit/XSS/block hardening → code-reviewer |
| test-engineer | backend+frontend | integration+component tests → code-reviewer |
| code-reviewer | everything | merge gate verdict → git-commit-pusher |
| git-commit-pusher | approved tree | commit + push |

No orphaned outputs (every artifact above is consumed); no circular deps (graph is a DAG rooted at the schema).

### 5.5 RACI (MVP)

| Workstream | R (Responsible) | A (Accountable) | C (Consulted) | I (Informed) |
|-----------|-----------------|-----------------|---------------|--------------|
| Data model | database-architect | orchestrator | api-architect, realtime-engineer | all |
| REST contract | api-architect | orchestrator | backend-engineer, frontend-architect | all |
| Realtime events | realtime-engineer | orchestrator | database-architect, backend-engineer | frontend-architect |
| Backend services | backend-engineer | orchestrator | auth-engineer, realtime-engineer | test-engineer |
| AuthZ / block-report | auth-engineer | orchestrator | security-hardening-expert | backend-engineer |
| Frontend state | frontend-architect | orchestrator | ui-component-designer | — |
| Chat UI | ui-component-designer | orchestrator | responsive-css, accessibility-engineer | — |
| Hardening | security-hardening-expert | orchestrator | auth-engineer | code-reviewer |
| QA | test-engineer | orchestrator | backend-engineer, frontend-architect | code-reviewer |
| Merge & ship | code-reviewer → git-commit-pusher | orchestrator | — | all |

### 5.6 Synchronization points & cadence
- **Single source of truth:** `project-context-manager`'s recorded contract (this doc's §5.1). Every agent re-reads it before starting and records its landing on finish.
- **Sync gate 1 (hard):** schema frozen → unblocks api + realtime (parallel).
- **Sync gate 2 (hard):** API + realtime contracts frozen → unblocks backend + frontend (parallel).
- **Sync gate 3 (soft):** backend publish points landed → realtime impl pass + integration tests.
- **Review gate:** `code-reviewer` must pass before `git-commit-pusher` runs; security + tests must be green at the gate.
- **Cadence:** one reconciliation checkpoint at each hard gate (context-manager reconciles field-name drift between api-architect and realtime-engineer — the most likely conflict).

---

## 6. Risks, open questions, next steps

**Risks / anti-patterns to avoid**
- **Rebuilding the transport.** Do NOT introduce WebSockets or a new socket library — reuse SSE. (Biggest risk to scope.)
- **Field-name drift** between the REST contract and the SSE event payloads (same Message must serialize identically in both — mirror `notificationModel.serialize()`'s "one shape" discipline).
- **Unbounded message growth** — Messages must be a standalone collection with cursor pagination, never embedded (repeat of the ticket 100-cap problem). The notification model's rationale (`notificationModel.js` header) is the precedent.
- **Presence accuracy across instances** — presence derived from `activeStreams` is per-process; with the Redis backplane enabled, presence must publish over the bus too, or it's wrong in multi-instance.
- **Scope creep from the social wishlist** — friends/stories/channels are out; restate if requested.

**Open questions for the user (one batch)**
1. **Who is "support"?** Real agent user accounts (with assignment/routing) or a single shared support identity for MVP? (Affects schema participants.)
2. **Coexist or migrate?** Keep `SupportTicket` as-is and add chat alongside, or migrate tickets into the new Conversation/Message model? (Affects `data-migration-engineer` scope.)
3. **MVP transport confirmation:** OK to commit to SSE-receive + REST-send (no WebSockets) as recommended?
4. **Is this customer↔support only,** or do you also want customer↔customer (e.g. C2C marketplace)? The latter widens trust & safety scope materially.

**Next steps**
1. User answers the four questions above.
2. `orchestrator` + `project-context-manager` freeze §5.1 contracts.
3. Kick WAVE 0 (`database-architect`), then proceed through the gates in §5.3.
</content>
</invoke>
