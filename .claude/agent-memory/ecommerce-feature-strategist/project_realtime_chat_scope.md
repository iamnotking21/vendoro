---
name: realtime-chat-scope
description: F9 in-house real-time chat — scoping decisions, transport choice, and what was ruled out of scope
metadata:
  type: project
---

The "MyChat" feature is being upgraded from the existing **support-ticket system** (embedded `replies[]`, author bucketed `'user'|'support'`, one-way SSE receive + REST send) into a real-time live **support** chat. MVP wave plan: `docs/F9-realtime-chat-orchestration-plan.md`. Frozen schema: `docs/F9-chat-schema-contract.md`. Proposed API (5 open reconciliation items §9): `docs/F9-chat-api-contract.md`. Frozen SSE frames: `docs/F9-chat-realtime-contract.md`. **Full wish-list scoping + multi-phase (MVP→P1→P2→P3) roadmap + per-phase agent orchestration: `docs/F9-chat-feature-strategy-and-orchestration.md`.**

**Build status (verified 2026-06-29):** ONLY the schema models (`backend/models/Conversation.js` + `Message.js`) are coded (untracked). NO `chatController`/`chatRoute`/`chatEvents.js`/`presenceTracker.js`; `streamController` has no message/receipt/typing/presence cases. Everything below the schema is net-new. The legacy `SupportTicket` system (commit aea1bd3) is what the owner sees as "MyChat" — it works but is a ticket tool, not a chat.

**Why:** user wants a full chat built in-house, no third-party SaaS (no Stream/Sendbird/Firebase/Twilio). Treat the giant wishlist as aspirational, not must-build-all.

**Key locked decisions (non-obvious):**
- **Transport: SSE-receive + REST-send — NOT WebSockets.** The project's existing SSE layer (`backend/controllers/streamController.js` `openStream`, `backend/realtime/bus.js` with optional Redis backplane, per-user `user:<id>` channel, `{event,data}` envelope) is reused wholesale. WebSockets would mean discarding that investment for latency the support product doesn't need. WebRTC is the only thing SSE genuinely can't do (calls) → out of scope.
- **MVP = real-time 1:1 customer↔support chat** on a NEW standalone `Conversation`+`Message` schema (messages must NOT stay embedded/capped — needed for per-message receipts/edit/reactions). Includes typing, presence (derived from `activeStreams`), delivery+read receipts, history pagination, conversation search, block/report + rate-limit.
- **Explicitly OUT of scope / "do not build":** E2E encryption (counterproductive for support QA/compliance), WebRTC voice/video/group calls/screen-share, all social features (friends/follow/stories/communities/channels/broadcast/badges/verification), GIF (needs Giphy/Tenor = violates self-hosted), stickers/polls/contact-share, 2FA/device-mgmt/login-history/session-mgmt (belongs to existing auth domain — see [[dead-link-audit]] and F8 auth-hardening), spam-ML, in-app backup/restore (ops domain).
- **Phasing (full classification of ~70 wishlist items):** ~13 MVP, ~14 P1/P2 feasible, ~8 stretch/heavy, ~20 do-not-build. P1 = image/file upload (self-hosted disk/GridFS, NOT S3), email+desktop notify, quote-reply, pin/archive/mute/soft-delete (schema fields already reserved), emoji picker. P2 = search-within-messages (separate text index), reactions/edit/delete-for-everyone (need audit-retention guardrails), link previews (SSRF-gated), Web Push (self-hosted VAPID), agent assignment/routing (fill `senderUser`, narrow `support:inbox`). P3 = voice messages + WebRTC calls (self-hosted coturn TURN/SFU — recommend escalate-to-callback instead).
- **Block/report is contract-only (api §9-B) — NO persistence in frozen schema.** It is the one MVP item blocked on a `database-architect` schema amendment (recommended: standalone `ChatReport` collection + `blocked` flag on Conversation). MVP slice M6 is gated on this; rate-limiting is codeable now.

**How to apply:** if asked to build/extend chat, build on the SSE layer, reuse `notificationModel.serialize()`'s "one identical shape for fetched + pushed" discipline, and resist WebSocket/social-feature scope creep. Orchestration centerpiece: schema (root blocker) → api ∥ realtime → backend ∥ frontend → ui/css/a11y → security+test → review → push, synced via `project-context-manager`.

**Open questions awaiting user:** (1) is "support" real agent accounts or one shared identity; (2) coexist-with vs migrate-from `SupportTicket`; (3) confirm SSE-not-WS; (4) customer↔support only or also C2C.
</content>
