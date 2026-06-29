# F9 Live-Chat — Authorization Audit

**Scope:** WAVE-1 backend + WAVE-2 realtime authz for the customer↔shared-Support chat
feature. Read-only audit against the frozen intent in `F9-chat-api-contract.md`
(§9-A admin↔support, §9-B block/report), `F9-chat-realtime-contract.md` (R1/R9 channel
authz), and `F9-chat-feature-strategy-and-orchestration.md` (§5.1 block/report gate).

**Threat model:** a malicious *authenticated* user (valid session cookie, `role:'user'`)
attempting cross-tenant read/write (IDOR), identity spoofing, privilege escalation to the
support inbox, or block-bypass. Authentication itself (cookie issuance, tokenVersion
revocation) is out of scope and assumed sound per `auth-token-model`.

**Deployment context:** same-origin, httpOnly `token` cookie, SameSite=Lax. SSE streams
authenticate via the same cookie (`isAuthenticatedUser`); EventSource carries it
same-origin. No client-reachable secret appears in any audited file.

---

## Verdict: SHIP

Every required guard is present and server-side. The highest-risk surface — the
`support:inbox` SSE channel that multiplexes every customer's private messages — is
correctly gated to `role==='admin'` and is structurally unreachable by a customer (no
client-controlled channel id exists). Owner-scoping mirrors the proven `supportController`
discipline exactly (validate id → 404, owner-scoped `findOne` → 404, no existence leak).
All sender/reporter/presence identity is derived server-side; nothing role-bearing is read
from the request body.

No critical or high findings. Four low/info items are hardening opportunities only and do
not block ship.

---

## Verification matrix

| # | Check | Result | Evidence |
|---|-------|--------|----------|
| 1 | Owner-scoping + 404 no-leak on every customer read/write | PASS | chatController.js:305, 318, 343, 392, 420, 441 (`findOne({ _id, customer: req.user._id })`); invalid id → 404 at 302/314/340/389/417/437; list scoped at 289; matches supportController.js:142/171 |
| 2 | Blocked customer send → 403; admin reply NOT block-gated; block is admin-only | PASS | 350-352 (customer 403); adminSendMessage 517-549 has no block check; block set only via PATCH adminUpdateConversation 634-638; no customer block route in chatRoute.js |
| 3 | `/admin/chat/*` requires `isAuthenticatedUser` then `authorizeRoles('admin')`, correct order | PASS | chatRoute.js:58-76 (auth precedes authz on every admin route); authorizeRoles reads `req.user.role` set by isAuthenticatedUser (auth.js:16,73) |
| 4 | Identity (senderRole/senderUser/reporter/reportedRole/presence/typing) derived server-side | PASS | senderRole hardcoded 361/534; senderUser `req.user._id`/null 361-362/533-538; reporter `req.user._id` 453/668; reportedRole/reportedUser hardcoded 451-452/666-671; presence userId from `req.user._id` streamController.js:142,169; typing userId derived chatEvents.js:90; body carries only `{body,type,isTyping,reason,details}` |
| 5 | Only admins bind `support:inbox`; customer binds own `user:<id>`; `presence:support` aggregate-only | PASS | streamController.js:143 `isSupport = role==='admin'`; 193-199 inbox bind gated by isSupport; 200-207 non-admin binds only presence:support; user channel keyed off `req.user._id` (191) with no `:id` param; presence:support frame is `{userId:null,...}` presenceTracker.js:62-66,91-95 |
| 6 | IDOR: customer A cannot touch customer B's conversation by id | PASS | every customer handler scopes `findOne` by `customer: req.user._id`; foreign id → null → 404 (305,318,343,392,420,441). markRead/typing/send/report all inherit this |
| 7 | Report authz: no forged reporter, no report on unrelated conversation | PASS | customer report owner-scoped 441 + reporter `req.user._id` 453; admin report reporter `req.user._id` 668, reportedUser `conversation.customer` 671; reporter never from body |
| 8 | Rate-limit backstops on flood-prone endpoints | PASS | chatSendLimiter on send (chatRoute.js:46,67); chatTypingLimiter on typing (52,73); SSE capped 5/user (streamController.js:12,21); globalLimiter mounted `/api/v1` before chat router (app.js:27,53) |

---

## Findings

| Severity | File:line | Issue | Recommended fix |
|----------|-----------|-------|-----------------|
| Low | chatController.js:434-460 | `reportConversation` has no per-action limiter and no dedupe — a customer can create many `ChatReport` docs on their own conversation, bounded only by the global 600/15min limiter. Review-queue noise / storage growth, not a leak. | Add a dedicated low-max report limiter, or enforce "one open report per (conversation, reporter)" before `ChatReport.create`. |
| Low | chatController.js:411-431 | `typing` is not gated on `blocked`/`closed` (unlike `sendMessage`). A blocked or closed-conversation customer can still emit typing pings to `support:inbox`. Ephemeral, throttled (chatEvents.js:74), low impact. | If product wants block to silence the customer fully, mirror the 350-352 block check in `typing` (and optionally the closed check). |
| Info | chatController.js:380-397, markConversationRead 196-233 | `upToMessageId` is validated as an ObjectId but not verified to belong to the conversation. The flip is conversation-scoped (217 filter) so no cross-tenant write occurs, but the actor's stored `lastReadMessageId` watermark (227) can be set to a foreign/non-member id — cosmetic only. | Optionally constrain the watermark to a message in the thread; not security-relevant. |
| Info | chatController.js:246-254 | `relatedTicket` back-link existence/ownership is intentionally not verified (frozen api §3.1). A customer can store any ticket id; the chat endpoints never resolve or expose ticket content, so no data leak today. | None required. Flag for whoever later renders/resolves `relatedTicket` — that resolver must owner-scope the ticket fetch. |

---

## Notes for the skeptical reviewer

- **Mass assignment:** none. find-or-create sets only `customer`/`subject`/`relatedTicket`
  with `participants`/`status` hardcoded (263-272); adminUpdate accepts only
  `status`/`blocked` with type checks (607-638). `blocked` cannot be set at create.
- **Privilege escalation via stale role:** `isAuthenticatedUser` enforces `tokenVersion`
  (auth.js:25), and per `auth-token-model` a role change bumps it — a demoted admin's
  token is rejected, so the SSE `isSupport` predicate and `authorizeRoles('admin')` cannot
  be satisfied with a stale token.
- **Cross-customer realtime fan-out:** `publishMessage`/`publishReceipt`/`publishTyping`
  resolve the recipient channel from `conversation.customer` server-side (chatEvents.js:32-44,
  87-94); a customer only ever receives frames for their own `user:<id>` channel plus the
  aggregate `presence:support`. No other customer's message/receipt/typing/presence reaches them.
- **No `support` magic role:** the codebase consistently uses `role:'admin'` for the support
  desk (routes, `isSupport`, `authorizeRoles`); there is no second role that could slip past
  the gate.
