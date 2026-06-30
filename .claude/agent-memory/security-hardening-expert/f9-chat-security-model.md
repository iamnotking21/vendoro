---
name: f9-chat-security-model
description: F9 live-chat (customer<->shared-Support) security model — authz already verified, WAVE-4 hardening done, XSS/injection discipline, intentional behavior changes
metadata:
  type: project
---

F9 live-chat feature (backend/controllers/chatController.js, routes/chatRoute.js, realtime/chatEvents.js, frontend/src/components/Chat/*). Frozen contracts: docs/F9-chat-*.md. Authz audit: docs/F9-chat-authz-audit.md (verdict SHIP).

**Already verified by auth-engineer (do not re-audit):** owner-scoping with 404 no-leak on every customer read/write; admin gating via authorizeRoles('admin'); server-derived identity (senderRole/reporter/userId never from body); SSE support:inbox channel admin-only (streamController.js ~194); IDOR-safe; send/typing rate limiters wired.

**Injection discipline:** `str()` in chatController (typeof==='string'?trim():'') coerces arrays/objects to '' on EVERY body field that reaches a query (status, search, cursor, reason, type). This self-defends against NoSQL operator injection — chat does NOT rely on a global mongo-sanitize (which is still absent project-wide; see [[vault-vuln-patterns]]). $text {$search:search} and cursor _id {$lt:c.id} are string/ObjectId-validated. No gap.

**XSS verdict: SAFE.** message.body, conversation.subject, lastMessage.body, report.details are all stored RAW (producer-stores-raw, consumer-escapes — same as notificationModel). Render path relies on React default escaping only: MessageBubble.jsx renders `{body}` as JSX child; ConversationList.jsx renders subject/preview via chatUtils as JSX children. NO dangerouslySetInnerHTML anywhere in Chat/* (only a test file matches). No URL auto-embed/linkify/markdown. Link previews are P2/not built.

**Validation caps (all server-side, all present):** body<=5000, details<=2000, subject<=150, reason strict enum [spam,abuse,harassment,other], type must be 'text', isTyping strict boolean, status filter enum, ObjectId-validated ids/cursors -> 400 on query field / 404 on :id resource.

**WAVE-4 changes I made (test-engineer must assert FINAL behavior):**
1. chatReportLimiter (rateLimit.js, 15min/10, env RATE_LIMIT_CHAT_REPORT_MAX) wired on BOTH /chat/.../report and /admin/chat/.../report. Chose LIMITER over dedupe because frozen api §3.8 says duplicate reports are PERMITTED audit records (dedupe is Phase 2) — limiter keeps 201 {success} success-path unchanged.
2. Customer `typing` (chatController exports.typing) now gates blocked->403 and closed->409, mirroring sendMessage precedence exactly. Admin adminTyping intentionally NOT gated (mirrors un-gated admin send). This ADDS 403/409 to §3.7's documented error set (was 400/404/429/401) — a contract amendment to record.

**DoS:** SSE rides streamNotifications (/api/v1/notifications/stream), behind globalLimiter (600/15min, app.js:27) + MAX_STREAMS_PER_USER=5 (streamController.js:12). Reconnect storms server-bounded; client capped-backoff is defense-in-depth, not sole guard. A dedicated stream-connection-rate limiter is a possible post-MVP refinement, not required.

DISABLE_RATE_LIMIT=true escape hatch still bypasses chatReportLimiter (makeLimiter skip()).
