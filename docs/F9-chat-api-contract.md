# F9 — Chat REST API Contract

Owner: `api-architect`. Status: **FROZEN — 2026-06-29.** All §9 reconciliation items are resolved (see §9 + changelog). This is the WAVE-1 sync contract `backend-engineer` (implements) and `frontend-architect` (codes against) bind to. Any change after this date requires a recorded amendment here first.
Coordinates with: `realtime-engineer` (SSE frame parity, §8), `auth-engineer` / `security-hardening-expert` (block/report + rate-limit), `database-architect` (consumes the frozen `serialize()` shapes; owns the one coordinated schema amendment in §9-B).

> **P1-A addendum (attachments) — appended 2026-06-29, see §P1-A.** WAVE P1.0 adds the self-hosted upload + serve + send-with-attachment surface on top of this frozen MVP. The frozen MVP §0–§9 are UNCHANGED except for two clearly-marked, additive pointer notes on §3.5 and §4.4 (the send-body extension). The MVP REST surface is not broken: every request valid under the frozen contract stays valid.

This contract defines **client→server REST only** (MVP transport = SSE-receive + REST-send). Every server→client live frame (`message` / `receipt` / `typing` / `presence`) is owned by `realtime-engineer` (`docs/F9-chat-realtime-contract.md`). Where REST triggers a publish, the boundary is called out (§8) and the frame shape is referenced, not redefined — but §8 is now reconciled to the realtime contract's final frame shapes (no drift).

## 0. Ground rules (locked, taken from existing house style — do not deviate)

- **Base path:** `/api/v1`. New router `backend/routes/chatRoute.js`, mounted `app.use('/api/v1', chat)` in `backend/app.js` alongside the others.
- **Success envelope:** `{ success: true, ...namedKeys }`. Named keys, NOT a generic `data` wrapper (matches `supportController` / `notificationController`). The resource keys are `conversation` / `conversations` / `message` / `messages`.
- **Error envelope:** `{ success: false, message: "<human string>" }` via `next(new ErrorHandler(message, status))`. There is **no** `{ error: { code, details } }` object in this codebase — do not introduce one.
- **Serialization is fixed by the frozen schema.** Responses use `Conversation.serialize(viewerUserId)` and `Message.serialize()` verbatim (schema contract §2 and §3). No endpoint may add, rename, or drop a field from those shapes. `deletedFor` is never exposed. The ONE coordinated schema amendment this wave (a top-level `blocked` boolean on `Conversation.serialize()`) is owned by `database-architect` per §9-B.
- **Ownership / no-existence-leak discipline** (`supportController`): a conversation that is missing, foreign, or addressed by an invalid/non-ObjectId id all resolve to **404** with the same message — never 403, never 400-for-bad-id on a resource lookup. Owner scoping is enforced in the query (`findOne({ _id, customer: req.user._id })`), not after the fetch. (Exception: a 403 returned to a customer for THEIR OWN blocked conversation is not a leak — they own it; see §3.5.)
- **Status codes:** 200 ok · 201 created · 202 accepted (fire-and-forget) · 400 validation · 401 unauthenticated · 403 wrong role / blocked-send · 404 not-found/ownership · 409 conflict (closed conversation / reopen collision) · 429 rate-limited. **422 is not used** in this codebase; validation failures are 400.
- **Input coercion guard:** reuse the `str()` discipline (only genuine strings survive; arrays/objects → `''`) so body fields cannot smuggle query operators.
- **Route ordering caveat:** literal segments are declared before `:id` param routes (Express matches in declaration order), exactly as in `leadRoute.js` / `notificationRoute.js`.
- **Pagination clamp:** `limit` is clamped, never rejected (`if (limit > MAX) limit = MAX`), mirroring `notificationController`.

## 1. Auth & authorization model

| Surface | Middleware | Ownership rule |
|---------|-----------|----------------|
| Customer endpoints `/chat/...` | `isAuthenticatedUser` | The conversation's `customer` MUST equal `req.user._id`. Enforced in-query: `findOne({ _id, customer: req.user._id })`. Foreign/missing/invalid id → 404. |
| Support endpoints `/admin/chat/...` | `isAuthenticatedUser` + `authorizeRoles('admin')` | Admin acts as the **shared Support identity** (§9-A). No per-row ownership (any conversation). The support party is resolved by `participants.find(p => p.role === 'support')`, NOT by user id (it has `user:null`). |

**Shared-Support mapping (FROZEN, §9-A):** an authenticated **admin** is the human behind the `role:'support'` party. Messages an admin sends are persisted with `senderRole:'support'` and **`senderUser: null`** (the shared identity), NOT the admin's `User._id`. Per-agent attribution (Phase 2) just stops nulling `senderUser` — non-breaking, no migration. Everywhere a controller needs "the support side" of a conversation (unread bump, read-flip, receipt actor, recipient-channel resolution), it resolves the participant by `role === 'support'`, never by `user` equality.

## 2. Pagination scheme (two shapes, both consistent)

**Message history — `_id` cursor, newest-first (mandated by schema decision #3).**
- Query: `?limit=` (default **30**, hard cap **50**, clamp don't reject — mirrors `notificationController`), `?cursor=` (a Message `_id` string; omit for the first/newest page).
- Server query: `find({ conversation, _id: { $lt: cursor }, deletedFor: { $ne: viewerId } }).sort({ _id: -1 }).limit(limit + 1)`. The `+1` probe computes `hasMore`, then is trimmed.
- Response order is **newest-first** (as stored); the client reverses for top-to-bottom render.
- `nextCursor` = the `_id` of the **oldest** row returned (pass it back as `cursor` to load older). `null` when `hasMore=false`.

**Conversation list / support inbox — `lastMessageAt` sort, opaque cursor.**
- Sort `{ lastMessageAt: -1, _id: -1 }` (the `{ customer:1, lastMessageAt:-1 }` / `{ status:1, lastMessageAt:-1 }` indexes). Never sort on `updatedAt` (schema decision #2).
- Query: `?limit=` (default **20**, cap **50**), `?cursor=` (opaque base64 of `{ lastMessageAt, id }` of the last row), `?status=`, `?search=`.
- Response: `nextCursor` (opaque, `null` at end) + `hasMore`. Customer lists are tiny (≤1 open thread per customer via the unique partial index) so the cursor is rarely exercised on the customer side; the support inbox is the real consumer.

Every paginated response also returns `count` (items on THIS page) to match the existing list contract.

---

## 3. Customer endpoints

### 3.1 `POST /api/v1/chat/conversations` — find-or-create my open conversation
- Auth: `isAuthenticatedUser`.
- Body (all optional): `{ subject?: string(≤150), relatedTicket?: ObjectId }`. `subject` trimmed; `relatedTicket` must be a valid ObjectId if present (existence of the ticket is NOT verified here — coexist-only back-link; invalid format → 400).
- Behavior: returns the caller's existing **open** conversation if one exists (the `{customer}` partial-unique guard means ≤1), else creates one with participants `[{role:'customer', user:req.user._id}, {role:'support', user:null}]`, `status:'open'`. On a create race the duplicate-key (11000) is caught and the existing row re-fetched.
- Success: **201** `{ success:true, conversation }` when created; **200** `{ success:true, conversation }` when an existing one is returned. `conversation = Conversation.serialize(req.user._id)`.
- Errors: 400 invalid `subject`/`relatedTicket`; 401.

### 3.2 `GET /api/v1/chat/conversations` — list my conversations (+ search)
- Auth: `isAuthenticatedUser`. Scope: `{ customer: req.user._id }`.
- Query: `?status=open|closed` (optional), `?search=` (optional; text index over `subject` + `lastMessage.body`), `?limit=`, `?cursor=` (see §2).
- Sort: `{ lastMessageAt: -1, _id: -1 }`.
- Success: **200** `{ success:true, count, conversations: [...serialize(req.user._id)], nextCursor, hasMore }`.
- Note: each row's top-level `unreadCount` is the **customer party's** unread (the viewerId argument resolves it).
- Errors: 400 invalid `status` value; 401.

### 3.3 `GET /api/v1/chat/conversations/:id` — get one conversation
- Auth: `isAuthenticatedUser`. `findOne({ _id, customer: req.user._id })`.
- Success: **200** `{ success:true, conversation: serialize(req.user._id) }`.
- Errors: 404 (missing/foreign/invalid id); 401.

### 3.4 `GET /api/v1/chat/conversations/:id/messages` — paginated history
- Auth: `isAuthenticatedUser`. Ownership verified on the parent conversation FIRST (foreign/missing → 404), THEN message query.
- Query: `?limit=` (default 30, cap 50), `?cursor=` (Message `_id`).
- Filter excludes `deletedFor: req.user._id` (internal; never serialized).
- Success: **200** `{ success:true, count, messages: [...Message.serialize()], nextCursor, hasMore }`. Newest-first.
- Errors: 404 conversation not owned/missing; 401.

### 3.5 `POST /api/v1/chat/conversations/:id/messages` — send a message
- Auth: `isAuthenticatedUser`. Sender MUST be the `customer` participant (verified via the owner-scoped conversation lookup).
- Body: `{ body: string, type?: 'text' }`. Validation: `body` required after `str()` trim, length 1–**5000** (schema cap; differs from the ticket 2000 cap — intentional, §9-D). `type` MVP accepts only `'text'`; any other value → 400 (`image`/`file` are Phase 2).
- Preconditions, in this precedence order:
  1. **400** — invalid/empty/oversized `body` or bad `type`.
  2. **404** — conversation not owned/missing/invalid id (no-leak).
  3. **403** — `conversation.blocked === true` → `"This conversation has been blocked"` (§9-B). The owner-blocked 403 is intentional and not a leak (the caller owns the row). Support replies (§4.4) are NOT gated by `blocked` — an admin may still respond to a blocked thread.
  4. **409** — conversation `status === 'closed'` → `"This conversation is closed"` (mirrors the ticket-closed 409).
- Rate limit: `chatSendLimiter` (middleware, returns 429 before the handler; see §6).
- Persistence (states the invariant; implementation is `backend-engineer`): insert Message `{ conversation, senderRole:'customer', senderUser:req.user._id, type:'text', body, status:'sent' }`; THEN update Conversation `lastMessage`/`lastMessageAt`/bump the **support** party `unreadCount` (two-document write, message first — schema §6). The realtime `message` publish is a **post-commit hint**, never a gate (§8 / realtime §3.1).
- Success: **201** `{ success:true, message: Message.serialize() }`.
- Errors: 400; 404; 403 blocked; 409 closed; 429; 401.
- *P1-A (2026-06-29, additive — see §P1-A.3): this body is extended to optionally carry `attachments: [ObjectId]` so a message can reference uploaded attachments, and `type` may then be `'image'`/`'file'`. The MVP `{ body, type:'text' }` shape is UNCHANGED and remains valid; the only relaxation is that `body` may be empty when ≥1 valid attachment is present (attachment-only message). This widens acceptance only — every request valid under the frozen MVP rule stays valid. **NON-BREAKING.***

### 3.6 `POST /api/v1/chat/conversations/:id/read` — mark read (drives read receipts)
- Auth: `isAuthenticatedUser`. Owner-scoped.
- Body (optional): `{ upToMessageId?: ObjectId }`. Omitted = mark the whole thread read up to newest.
- Behavior (invariant; impl by backend-engineer): set the **customer** party `unreadCount=0`, `lastReadMessageId`, `lastReadAt=now`; flip the **other** party's (support) messages `status sent|delivered → read`, set `readAt`, append a receipt `{ role:'customer', user:req.user._id, at }`. Uses the `{ conversation, senderRole, status }` index (`updateMany`). Idempotent (re-calling with nothing unread is a no-op returning `unreadCount:0` and the unchanged `lastReadMessageId`).
- Realtime boundary: backend emits ONE `receipt` watermark frame `{ conversationId, messageId: lastReadMessageId, status:'read' }` to the support channel (realtime-engineer owns the frame, §8 / realtime §3.2). The response below returns that SAME `lastReadMessageId` so REST and SSE agree on the watermark (realtime R4).
- Success: **200** `{ success:true, conversation: serialize(req.user._id), unreadCount: 0, lastReadMessageId: <ObjectId|null> }`.
- Errors: 400 invalid `upToMessageId`; 404 not owned/missing; 401.

### 3.7 `POST /api/v1/chat/conversations/:id/typing` — typing ping (throttled)
- Auth: `isAuthenticatedUser`. Owner-scoped.
- Body: `{ isTyping: boolean }` (required strict boolean). The server resolves `conversationId` from the path and `senderRole`/`userId` from the participant matching the caller — so the emitted `typing` frame is `{ conversationId, userId, senderRole:'customer', isTyping }` with zero client-supplied identity (realtime R8). The REST request body is `{ isTyping }` only.
- Throttle (this endpoint OWNS the request/response/validation/throttle contract; the *broadcast* is realtime-engineer's): client debounces ~3s; server enforces `chatTypingLimiter` (§6) AND a per-`(user,conversation)` collapse so at most ~1 publish per 2–3s. Excess calls are accepted and silently coalesced (NOT 429'd by the collapse — only the IP/global/typing limiter can 429). `isTyping:false` is always published immediately.
- Persistence: **none** (ephemeral). The controller validates + throttles, then triggers the realtime `typing` publish to the support channel.
- Success: **202** `{ success:true }` (accepted; nothing persisted, nothing to return).
- Errors: 400 `isTyping` missing/not boolean; 404 not owned/missing; **403 if `conversation.blocked`**; **409 if `status==='closed'`**; 429; 401. *(403/409 added 2026-06-29 WAVE-4 hardening — customer typing is gated identically to send, so "typing permitted iff send permitted"; a blocked customer cannot leak typing pings to the support inbox. Admin typing §4.6 is NOT gated.)*

### 3.8 `POST /api/v1/chat/conversations/:id/report` — report (trust & safety floor)
- Auth: `isAuthenticatedUser`. Owner-scoped (foreign/missing/invalid id → 404). No `status` precondition — a closed conversation can still be reported.
- Body: `{ reason: string, details?: string(≤2000) }`. `reason` required, from the **locked** enum `['spam','abuse','harassment','other']`. `details` optional, `str()`-trimmed, ≤2000.
- Behavior (FROZEN, §9-B): creates one row in the standalone **`ChatReport`** collection (owned by `database-architect`, built this wave). The model is **reported-party-centric** (reconciled with the frozen schema §3A at the WAVE-1 gate): `{ conversation:<id>, reporter:req.user._id, reportedRole:'support', reportedUser:null, reason, details, status:'open' }` — `reporter` is who filed it, `reportedRole`/`reportedUser` is which side is reported (here, the support desk). Reporting does NOT mutate the conversation (no auto-block). Duplicate reports are permitted (each is an audit record); dedupe/throttle of repeat reports is Phase 2. A T&S review/triage surface (listing/working `ChatReport`s through their `['open','reviewing','actioned','dismissed']` status) is **out of MVP scope**.
- Success: **201** `{ success:true }`.
- Errors: 400 missing/invalid `reason` or oversized `details`; 404 not owned/missing; 401.

### 3.9 Customer "block" — RESOLVED: NOT a customer endpoint (§9-B)
In a customer↔shared-support MVP, "block" is asymmetric (a customer cannot meaningfully block the support desk). **Decision:** the customer side is **report-only** (§3.8); "block" is an **admin-side** action on the conversation (§4.7, `{ blocked }`). There is no `POST /chat/conversations/:id/block`. Recorded explicitly so the decision is not silently dropped.

---

## 4. Support (admin) endpoints — shared Support identity

All require `isAuthenticatedUser` + `authorizeRoles('admin')`. No per-row ownership; the support party is `{role:'support', user:null}`, resolved by `role==='support'`. Sent messages keep `senderUser:null` (§9-A).

**Support-unread serialization (FROZEN, §9-C):** `Conversation.serialize(viewerUserId)` resolves the viewer's top-level `unreadCount` by matching `participant.user === viewerId`; the shared-support party has `user:null` so it can never match. Therefore every admin response runs `serialize(null)` and the **controller overwrites the top-level `unreadCount`** with the support participant's count:
```
const out = conv.serialize(null);
out.unreadCount = (conv.participants.find(p => p.role === 'support')?.unreadCount) ?? 0;
```
No new field name (the key stays `unreadCount`) and **no change to the frozen `Conversation.serialize()`** — this is a controller helper (call it `serializeForSupport(conv)` in `chatController`), keeping the schema untouched.

### 4.1 `GET /api/v1/admin/chat/conversations` — support inbox (+ search)
- Query: `?status=open|closed`, `?search=`, `?limit=`, `?cursor=` (§2). Sort `{ lastMessageAt:-1, _id:-1 }` (the `{ status:1, lastMessageAt:-1 }` index when `status` is filtered).
- Top-level `unreadCount` per row = the **support** party's unread, via `serializeForSupport` (§9-C above).
- Success: **200** `{ success:true, count, conversations, nextCursor, hasMore }`.

### 4.2 `GET /api/v1/admin/chat/conversations/:id` — any conversation
- `findById`. Success **200** `{ success:true, conversation }` (`serializeForSupport`). 404 if missing/invalid id.

### 4.3 `GET /api/v1/admin/chat/conversations/:id/messages` — history
- Same pagination as §3.4. `deletedFor` filter uses the admin's id (support context). Success **200** `{ success:true, count, messages, nextCursor, hasMore }`.

### 4.4 `POST /api/v1/admin/chat/conversations/:id/messages` — reply as support
- Body identical to §3.5 (`{ body, type? }`, 1–5000, `type:'text'`). Persisted `{ senderRole:'support', senderUser:null, type:'text', body, status:'sent' }`; bumps the **customer** party `unreadCount`. `chatSendLimiter`.
- Preconditions: **404** missing/invalid id; **409** if `status==='closed'`. `blocked` does NOT gate support replies (an admin may still respond to / wind down a blocked thread).
- Success: **201** `{ success:true, message: Message.serialize() }`.
- Errors: 400; 404; 409 closed; 429; 401; 403 non-admin.
- *P1-A (2026-06-29, additive — see §P1-A.3): the admin reply body gains the same optional `attachments: [ObjectId]` extension and `type:'image'|'file'`, bound to attachments uploaded via the admin upload endpoint (§P1-A.1, `uploaderRole:'support'`). The MVP `{ body, type:'text' }` shape is UNCHANGED. **NON-BREAKING.***

### 4.5 `POST /api/v1/admin/chat/conversations/:id/read` — support marks read
- Resets the **support** party `unreadCount=0`; flips the **customer** party's messages → read; receipt `{ role:'support', user:null, at }`. Emits ONE `receipt` watermark to `user:<customerId>` (§8).
- Success: **200** `{ success:true, conversation, unreadCount:0, lastReadMessageId: <ObjectId|null> }` (`conversation` via `serializeForSupport`; `lastReadMessageId` mirrors the SSE watermark, realtime R4).

### 4.6 `POST /api/v1/admin/chat/conversations/:id/typing` — support typing
- Same shape as §3.7 (body `{ isTyping }`). Emitted frame `{ conversationId, userId:null, senderRole:'support', isTyping }` to `user:<customerId>`. Success **202** `{ success:true }`.

### 4.7 `PATCH /api/v1/admin/chat/conversations/:id` — close / reopen / block / unblock
- Body (both optional, at least one required): `{ status?: 'open'|'closed', blocked?: boolean }`. Mirrors the ticket admin `updateTicketStatus` pattern.
- `status`:
  - `'closed'` — closing makes §3.5 customer sends 409.
  - `'open'` — **reopen**; can collide with the `{customer}` partial-unique index if the customer already has another open thread → on 11000 return **409** (`"Customer already has an open conversation"`).
- `blocked` (FROZEN, §9-B): sets `Conversation.blocked` (the boolean `database-architect` adds this wave). `true` ⇒ the customer's §3.5 sends return **403**; `false` ⇒ unblock. Block does not delete or close the thread and does not stop support replies (§4.4).
- Success: **200** `{ success:true, conversation }` (`serializeForSupport`; the serialized conversation now carries the top-level `blocked` boolean per the §9-B amendment).
- Errors: 400 invalid `status` / non-boolean `blocked` / empty body; 404; 409 reopen-conflict; 403 non-admin.

### 4.8 `POST /api/v1/admin/chat/conversations/:id/report` — support files a report
- Auth: admin. `findById` (404 if missing/invalid). Body identical to §3.8 (`{ reason, details? }`, same locked enum).
- Behavior: creates a `ChatReport` with `{ conversation:<id>, reporter:req.user._id, reportedRole:'customer', reportedUser:conversation.customer, reason, details, status:'open' }` (reported-party-centric, matches the frozen schema §3A) — lets an agent flag an abusive customer into the same T&S store as customer reports (the "report (customer or admin)" requirement). Does not auto-block (use §4.7 `{blocked:true}` to block).
- Success: **201** `{ success:true }`.
- Errors: 400; 404; 401; 403 non-admin.

---

## 5. Endpoint summary table (FROZEN MVP set)

| # | Method | Path | Auth | Body / Query | Success | Notes |
|---|--------|------|------|--------------|---------|-------|
| 3.1 | POST | `/chat/conversations` | user | `subject?`,`relatedTicket?` | 201 / 200 `{conversation}` | find-or-create, idempotent |
| 3.2 | GET | `/chat/conversations` | user | `status?`,`search?`,`limit?`,`cursor?` | 200 `{count,conversations,nextCursor,hasMore}` | list + search; sort `lastMessageAt` |
| 3.3 | GET | `/chat/conversations/:id` | user (owner) | — | 200 `{conversation}` | 404 no-leak |
| 3.4 | GET | `/chat/conversations/:id/messages` | user (owner) | `limit?`,`cursor?` | 200 `{count,messages,nextCursor,hasMore}` | `_id` cursor, newest-first |
| 3.5 | POST | `/chat/conversations/:id/messages` | user (owner) | `body`,`type?` | 201 `{message}` | 403 if blocked; 409 if closed; rate-limited |
| 3.6 | POST | `/chat/conversations/:id/read` | user (owner) | `upToMessageId?` | 200 `{conversation,unreadCount:0,lastReadMessageId}` | drives read watermark |
| 3.7 | POST | `/chat/conversations/:id/typing` | user (owner) | `isTyping` | 202 `{success}` | throttled, ephemeral |
| 3.8 | POST | `/chat/conversations/:id/report` | user (owner) | `reason`,`details?` | 201 `{success}` | → `ChatReport`, reportedRole:'support' |
| 4.1 | GET | `/admin/chat/conversations` | admin | `status?`,`search?`,`limit?`,`cursor?` | 200 list | support inbox; support-unread |
| 4.2 | GET | `/admin/chat/conversations/:id` | admin | — | 200 `{conversation}` | support-unread |
| 4.3 | GET | `/admin/chat/conversations/:id/messages` | admin | `limit?`,`cursor?` | 200 list | |
| 4.4 | POST | `/admin/chat/conversations/:id/messages` | admin | `body`,`type?` | 201 `{message}` | `senderUser:null`; not blocked-gated |
| 4.5 | POST | `/admin/chat/conversations/:id/read` | admin | `upToMessageId?` | 200 `{conversation,unreadCount:0,lastReadMessageId}` | |
| 4.6 | POST | `/admin/chat/conversations/:id/typing` | admin | `isTyping` | 202 `{success}` | |
| 4.7 | PATCH | `/admin/chat/conversations/:id` | admin | `status?`,`blocked?` | 200 `{conversation}` | close/reopen/block/unblock; 409 reopen-conflict |
| 4.8 | POST | `/admin/chat/conversations/:id/report` | admin | `reason`,`details?` | 201 `{success}` | → `ChatReport`, reportedRole:'customer' |

16 endpoints. There is deliberately **no delivery-ack endpoint** (§9-E / realtime R5 resolution) and **no customer block endpoint** (§3.9 / §9-B). *(P1-A adds 3 more — upload, admin-upload, serve — in §P1-A.5; the frozen 16 above are unchanged.)*

---

## 6. Rate limiting (contract; tuning owned by security-hardening-expert)

Add two limiters to `backend/middlewares/rateLimit.js` via the existing `makeLimiter` factory (same Redis-or-memory store, same 429-via-ErrorHandler envelope, same `DISABLE_RATE_LIMIT` test skip):

| Limiter | Applies to | Window / max (env-overridable) | Prefix |
|---------|-----------|------------------------------------------|--------|
| `chatSendLimiter` | §3.5, §4.4 send | 1 min / `RATE_LIMIT_CHAT_SEND_MAX` (default 30) | `rl:chatsend:` |
| `chatTypingLimiter` | §3.7, §4.6 typing | 1 min / `RATE_LIMIT_CHAT_TYPING_MAX` (default 60) | `rl:chattyping:` |
| `chatReportLimiter` | §3.8, §4.8 report | 15 min / `RATE_LIMIT_CHAT_REPORT_MAX` (default 10) | `rl:chatreport:` |
| `chatUploadLimiter` | §P1-A.1 upload (customer + admin) | 1 min / `RATE_LIMIT_CHAT_UPLOAD_MAX` (default 20) | `rl:chatupload:` |
| `chatAttachmentServeLimiter` | §P1-A.6 serve (customer + admin) | 1 min / `RATE_LIMIT_CHAT_SERVE_MAX` (default 120) | `rl:chatserve:` |
| `chatLinkPreviewLimiter` | §P3 link preview (customer + admin) | 1 min / `RATE_LIMIT_CHAT_LINKPREVIEW_MAX` (default 30) | `rl:chatlinkprev:` |

The global limiter already covers the whole `/api/v1` surface; these are the per-action backstops. The typing endpoint additionally collapses to ~1 publish / 2–3s per `(user,conversation)` independent of the limiter (realtime R9: the typing POST needs the same flood protection as send because it bypasses persistence).

- `chatReportLimiter` (§3.8/§4.8): a low-max abuse cap on a rare, deliberate action — stops a single client stacking duplicate `ChatReport` rows (review-queue noise / storage). Duplicate reports stay PERMITTED as audit records (dedupe deferred to Phase 2); this throttles rather than dedupes.
- `chatUploadLimiter` (§P1-A.4): uploads are heavier than sends (GridFS write + magic-byte sniff + image probe), so the per-action cap sits **below** `chatSendLimiter`.
- `chatAttachmentServeLimiter` (§P1-A.6): each bound image renders via its own serve request, so a thread with many images legitimately fans out — the cap is therefore **higher** than send/upload (120/min) so normal rendering is never throttled, while an id-iterating hotlink storm is still capped well below the global 600/15 min. *(Closes attachments security-audit finding F3, which had the serve route on the global limiter only.)*

## 7. Validation rules (consolidated)

- `body` (send): `str()`-coerced, required non-empty after trim, ≤ 5000 chars → else 400.
- `type` (send): if present must equal `'text'` → else 400.
- `subject`: optional, ≤ 150 chars after trim.
- `isTyping`: required, strict boolean → else 400.
- `blocked` (§4.7): if present, strict boolean → else 400.
- `upToMessageId` / `relatedTicket` / `cursor` (message): must be valid ObjectId if present → else 400. (An invalid **resource id in `:id`** is 404 per the no-leak rule; an invalid id in a **body/query field** is 400 — matches `supportController.createTicket`'s orderId handling.)
- `limit`: numeric, clamped to cap (not rejected). `status` query/body: must be in `['open','closed']`.
- `reason` (report, §3.8/§4.8): required, in the **locked** enum `['spam','abuse','harassment','other']` → else 400. `details`: optional, ≤ 2000.

## 8. Realtime boundary (RECONCILED to the realtime contract — no drift)

REST endpoints trigger these publishes post-commit; the **frame shapes are realtime-engineer's contract** (`F9-chat-realtime-contract.md` §2) and are reproduced here ONLY as the integration handshake. These are now reconciled to the realtime doc's FINAL shapes (the field-name drift noted at proposal is fixed):

| REST trigger | SSE event | `data` shape (FROZEN, identical in both contracts) | Channel |
|--------------|-----------|----------------------------------------------------|---------|
| §3.5 / §4.4 send | `message` | full `Message.serialize()` — **byte-identical to the REST 201 `message` body** (the "one shape" guarantee) | `user:<customerId>` AND `support:inbox` |
| §3.6 / §4.5 read | `receipt` | `{ conversationId, messageId, status:'read' }` where `messageId` = the actor's `lastReadMessageId` watermark (same value the REST response returns) | the sender's channel (the OTHER party) |
| §3.7 / §4.6 typing | `typing` | `{ conversationId, userId\|null, senderRole, isTyping }` | the OTHER party's channel |
| (presence, derived; NOT REST-triggered) | `presence` | `{ userId\|null, senderRole, state, lastSeen\|null }` | `support:inbox` (customer presence) / `presence:support` (support aggregate) |

Channel resolution rule (the one place the `user:null ⇒ support:inbox` mapping lives — realtime R1): the actor's recipient = the OTHER participant; customer ↔ `user:<customerId>`, support ↔ `support:inbox`. The api-architect's send/read/typing controllers resolve the recipient the SAME way realtime-engineer's `chatEvents.js` does. The api-architect does NOT design the SSE frames; this table exists so the field names (`conversationId`, `messageId`, `status`, `userId`, `senderRole`, `isTyping`) match across both contracts.

**Delivery (`sent→delivered`) — §9-E / realtime R5 RESOLVED:** MVP adds **no** delivery-ack REST endpoint. The `delivered` tick, if produced at all, is handled entirely server-side by realtime-engineer via presence inference at publish time (realtime §3.3-B); if presence inference is not wired, messages stay `sent` until the read watermark flips them `read` (the read receipt still works end-to-end). Option A (a chatty per-message recipient `POST /delivery-ack`) is rejected for MVP to keep the surface minimal; revisit in Phase 2 only if a distinct pre-read "delivered" tick is required.

*P1-A note: a message carrying attachments publishes the SAME `message` frame (one `Message.serialize()` shape) — the embedded `attachments[]` ride inside it, no new SSE event. See §P1-A.3.*

## 9. Reconciliation log — RESOLVED (FROZEN 2026-06-29)

**§9-A — Admin ⇄ shared-Support identity mapping. RESOLVED.** Support endpoints are gated by `authorizeRoles('admin')`; the authenticated admin is the human behind `role:'support'`. Support-sent messages persist `senderRole:'support'`, `senderUser:null` (shared identity, per the locked MVP decision). Controllers resolve "the support side" of a conversation by `participants.find(p => p.role === 'support')`, never by `user` equality (it is `null`). Per-agent attribution (P2) just stops nulling `senderUser` — no migration, no shape change. Routing/assignment is explicitly NOT designed now.

**§9-B — Block/Report storage. RESOLVED.** Storage is a standalone **`ChatReport`** collection (owned by `database-architect`, built this wave) with `reason ∈ ['spam','abuse','harassment','other']` and `status ∈ ['open','reviewing','actioned','dismissed']` (default `'open'`). Fields the API binds to (reported-party-centric, matching the frozen schema §3A — reconciled at the WAVE-1 gate): `{ conversation, reporter, reportedRole:'customer'|'support', reportedUser|null, reason, details, status, createdAt, updatedAt }` — `reporter` = who filed it, `reportedRole`/`reportedUser` = which side is reported. Block is a top-level **`blocked` boolean on `Conversation`** (also added by `database-architect` this wave) and MUST be included in `Conversation.serialize()` output (the one coordinated schema amendment — keeps the "one serialize shape" intact and lets admin/SSE consumers see block state). Endpoints: §3.8 customer report, §4.8 admin report, §4.7 admin block/unblock (`{blocked}`). Enforcement: a blocked customer's §3.5 send → **403**; support replies (§4.4) are not gated. Customer-side block endpoint is dropped (§3.9). A T&S triage/review surface over `ChatReport.status` is out of MVP scope.

**§9-C — Support-side `unreadCount`. RESOLVED.** The frozen `Conversation.serialize()` is NOT modified for unread. Admin responses call `serialize(null)` then the controller overwrites top-level `unreadCount` with `participants.find(p => p.role==='support').unreadCount` via a `serializeForSupport(conv)` helper in `chatController`. Output key stays `unreadCount`; no model change, no new field name. (The `blocked` amendment in §9-B is a separate, additive serialize field — orthogonal to this.)

**§9-D — Message body cap divergence. RESOLVED (no action).** Chat uses the schema's **5000** char cap; the legacy ticket system uses **2000**. Intentional (different model); recorded so reviewers don't "fix" it.

**§9-E — Envelope/status-code conformance + delivery trigger. RESOLVED.** This contract uses the house `{ success, ... }` / `{ success:false, message }` envelope and 400-for-validation (not 422, not `{error:{code}}`), matching the existing routers. Delivery trigger (realtime R5): **no REST delivery-ack endpoint in MVP** — delivery is server-inferred or deferred (§8).

**Realtime cross-contract reconciliations folded in:** R1 (recipient-channel resolution parity, §8), R2 (`receipt` gains `conversationId`, §8), R3 (`typing`/`presence` gain `senderRole`, §8), R4 (mark-read REST returns `lastReadMessageId` watermark = the SSE frame's `messageId`, §3.6/§4.5/§8), R5 (no delivery-ack, §8), R8 (typing POST body is `{isTyping}`; server resolves `senderRole`/`userId`/`conversationId`, §3.7/§4.6).

### Changelog (proposed → frozen)
1. Status → **FROZEN 2026-06-29**. Owner header updated; §9 items flipped from "reconcile" to "resolved".
2. §9-A frozen: admin=shared support, `senderUser:null`, support side resolved by `role==='support'`.
3. §9-B frozen: standalone `ChatReport` (locked enums) + `Conversation.blocked` boolean. Added §4.8 (admin report). §3.5 gains the **403-blocked** precondition. §4.7 gains `{blocked}`. §3.9 customer-block formally dropped. Flagged the single coordinated schema amendment (`blocked` in `Conversation.serialize()`) for `database-architect`.
4. §9-C frozen: controller-level `serializeForSupport` overwrite — no change to the frozen `serialize()`.
5. §3.6 / §4.5: response now returns `lastReadMessageId` (realtime R4 parity).
6. §8 rewritten as a reconciled frame table: `receipt` = `{conversationId,messageId,status}` (was `{messageId,status}`); `typing` = `{conversationId,userId|null,senderRole,isTyping}` (gained `senderRole`); `presence` shape added; recipient-channel rule stated (R1). No delivery-ack endpoint (R5).
7. §3.7 / §4.6: clarified the request body is `{isTyping}` only; server derives `senderRole`/`userId`/`conversationId` (R8).
8. Endpoint count is now 16 (added §4.8); summary table updated with `blocked`/`lastReadMessageId`.

---

*The canonical message wire-shape is `Message.serialize()` (`backend/models/Message.js`), UNCHANGED by this contract. The REST 201 send body (`§3.5`/`§4.4` `message` key), the history rows (`§3.4`/`§4.3` `messages[]`), and the SSE `message` frame's `data` all bind to this one object — they are byte-identical. This is the sync keystone for `backend-engineer` and `frontend-architect` in WAVE 1.*

---

# §P1-A — Attachments addendum (WAVE P1.0, dated 2026-06-29)

Owner: `api-architect`. Status: **PROPOSED — P1.1 sync contract.** This is an **additive** P1 layer on the FROZEN MVP §0–§9 above; it adds upload + serve + send-with-attachment and breaks nothing in the frozen surface. Binds with: `database-architect` (activating `Message.attachments[]` + the storage record THIS same wave — §P1-A.2), `security-hardening-expert` (the IDOR download authz §P1-A.6.4 + MIME/size hardening, verified in P1.3), `backend-engineer` (implements), `ui-component-designer` / `frontend-architect` (codes the picker + bubble against §P1-A.3/§P1-A.7).

**Self-hosted, no SaaS (locked).** Backing store is a **backend-internal detail** (local disk now, GridFS/volume later) hidden entirely behind the same-origin `url`. NO presigned-S3, NO cloudinary for chat attachments (the existing `config/cloudinary.js` avatar path is untouched and NOT reused here). Same house conventions as the MVP: `{ success, ... }` / `{ success:false, message }` envelope, `ErrorHandler`, `str()` coercion, the no-existence-leak **404** discipline, the `makeLimiter` factory.

**House multipart convention (matches the codebase):** uploads use **`express-fileupload`** (already globally mounted in `backend/app.js` as `app.use(fileUpload())`; `req.files`), **NOT multer**. The upload controller reads the file off `req.files.file`. (The MVP avatar flow base64s into the JSON body + cloudinary — deliberately NOT reused; binary multipart self-hosted is the P1-A path.)

## §P1-A.0 — The canonical Attachment shape (agreed baseline with database-architect)

The **public, serialized** Attachment (the only shape any client or SSE consumer ever sees — the storage layer is invisible):

```jsonc
// Attachment (public serialize shape) — JSON Schema (draft 2020-12)
{
  "$id": "ChatAttachment",
  "type": "object",
  "additionalProperties": false,
  "required": ["id", "type", "url", "filename", "mimeType", "size", "width", "height"],
  "properties": {
    "id":       { "type": "string", "description": "ChatAttachment _id (ObjectId hex). Also the :id in the serve url." },
    "type":     { "enum": ["image", "file"] },
    "url":      { "type": "string", "description": "Same-origin path: /api/v1/chat/attachments/<id>. NEVER a raw disk path / GridFS id / cloud url." },
    "filename": { "type": "string", "description": "Sanitized original display name (basename only, ≤255, path separators & control chars stripped)." },
    "mimeType": { "type": "string", "description": "Server-VALIDATED content type (magic-byte sniffed), from the allowlist §P1-A.5. Never the raw client-declared header." },
    "size":     { "type": "integer", "minimum": 0, "description": "Bytes." },
    "width":    { "type": ["integer", "null"], "description": "Pixels for type:'image', else null." },
    "height":   { "type": ["integer", "null"], "description": "Pixels for type:'image', else null." }
  }
}
```

This is the shape returned by the upload 201 (`{ success:true, attachment }`) AND the shape embedded in each `Message.serialize().attachments[]` element AND therefore in the SSE `message` frame. **One serialize shape, used everywhere** (same discipline as the MVP `Message.serialize()`).

### Coordination point with `database-architect` (one additive schema refinement, this wave)
The frozen schema §3 `Attachment` subdoc placeholder is `{ url, name, mimeType, size, width, height }` (was marked "Phase 2"). To carry the agreed baseline above, the refinement is: **rename `name` → `filename`, add `id` and `type`** (and serialize `width`/`height` as `null` for non-images). Because `attachments[]` ships empty in MVP (no data exists), this is a **NON-BREAKING activation**, not a migration — exactly like the `blocked` coordinated amendment in §9-B. The two of us bind to the §P1-A.0 shape; database-architect records the subdoc + the standalone storage record (§P1-A.2) in the schema doc.

## §P1-A.1 — Upload endpoints (two: customer + admin)

### `POST /api/v1/chat/attachments` — customer uploads one attachment
- Auth: `isAuthenticatedUser`. Owner-scoped to the uploader (`uploaderUser = req.user._id`, `uploaderRole = 'customer'`).
- Content-Type: **`multipart/form-data`**, single file under field name **`file`** (one attachment per request — multiple attachments per message = multiple upload calls, then one send referencing the ids; keeps the limiter, size-cap, and error mapping per-file simple).
- Rate limit: `chatUploadLimiter` (§P1-A.4) — 429 before the handler.
- Behavior: validate (presence → §P1-A.5 MIME allowlist via magic-byte sniff → size cap), persist bytes to the internal store, extract `width`/`height` for images, create a **`ChatAttachment`** record (`uploaderUser`, `uploaderRole`, `mimeType`, `size`, `filename`, `width`, `height`, `storageKey`, `conversation:null`, `message:null`, `boundAt:null`), and return its serialized public shape. The attachment is **unbound** (not yet on any message) until a send references it (§P1-A.3).
- Success: **201** `{ success:true, attachment: ChatAttachment.serialize() }` (§P1-A.0 shape; `url = /api/v1/chat/attachments/<id>`).
- Errors (full set):
  - **400** — no file part / empty file / field name not `file` / zero bytes → `"Please attach a file"`.
  - **413** — file exceeds the size cap for its class (§P1-A.5) → `"Attachment is too large"`. (`express-fileupload` `limits.fileSize` + `limitHandler`, OR an explicit post-parse size check, both map to 413.)
  - **415** — MIME type not in the allowlist, OR magic-byte sniff disagrees with the declared/extension type → `"This file type is not allowed"`.
  - **429** — `chatUploadLimiter`.
  - **401** — unauthenticated.

### `POST /api/v1/admin/chat/attachments` — support (admin) uploads one attachment
- Auth: `isAuthenticatedUser` + `authorizeRoles('admin')`.
- Identical request/limits/error set to the customer upload. The record is stamped `uploaderRole:'support'` and `uploaderUser = req.user._id` (the admin's real id is kept **only** for the unbound-preview authz window in §P1-A.6.4; once bound to a message the message itself carries `senderRole:'support'`, `senderUser:null` per §9-A — the attachment record's uploader fields never appear in any serialized output).
- Why a separate route (not just reusing the customer one): clean role gating + the `uploaderRole` stamp drives the send-time bind check (§P1-A.3) so a customer cannot attach a support-uploaded id and vice-versa.

## §P1-A.2 — Storage record (standalone `ChatAttachment` collection — database-architect owns)

The serve endpoint must authorize by attachment id **before any message exists** (the upload→send flow uploads first, sends second). An embedded `Message.attachments[]` cannot answer "who may read id X" at upload time (no message yet). So the **storage/authz record is a standalone `ChatAttachment` collection** (same rationale as the standalone `ChatReport` in schema §3A); `Message.attachments[]` embeds the immutable **serialized snapshot** (§P1-A.0) at send time. The embedded `id` === the `ChatAttachment._id`.

Fields the API binds to (database-architect finalizes types/indexes in the schema doc):

| Field | Notes |
|-------|-------|
| `_id` | the public `id` + the serve `:id` |
| `uploaderUser` | uploader's `User._id` (authz: unbound-preview window) |
| `uploaderRole` | `'customer'` \| `'support'` (send-time bind check) |
| `type` | `'image'` \| `'file'` (derived from validated mimeType) |
| `mimeType` `size` `filename` `width` `height` | the serialized public fields (§P1-A.0) |
| `storageKey` | **internal** pointer (disk path / GridFS id) — NEVER serialized |
| `conversation` | `null` until bound; set to the message's conversation on send |
| `message` | `null` until bound; set on send |
| `boundAt` | `null` until bound; replay/reuse guard (a bound attachment cannot be re-attached) |
| `createdAt` | for an orphan-sweep of never-bound uploads (housekeeping; out of P1-A scope to schedule) |

## §P1-A.3 — Send-with-attachment (additive extension of §3.5 / §4.4)

The send body extends additively; the frozen `{ body, type:'text' }` is untouched and still valid.

```jsonc
// Extended send body — JSON Schema (additive over §3.5/§4.4)
{
  "type": "object",
  "additionalProperties": false,
  "properties": {
    "body":        { "type": "string", "maxLength": 5000 },
    "type":        { "enum": ["text", "image", "file"] },   // MVP allowed only 'text'; P1-A allows image/file
    "attachments": {
      "type": "array",
      "maxItems": 10,                                        // §P1-A max attachments per message
      "items": { "type": "string", "description": "ChatAttachment id (ObjectId hex)" }
    }
  }
}
```

Rules (precedence preserves the frozen order; new checks slot into the existing **400** stage):
1. **Body-or-attachment requirement (the one relaxation):** a message is valid iff `body` is non-empty **OR** `attachments` has ≥1 item. Empty `body` **and** empty/absent `attachments` → **400** `"Please enter a message or attach a file"`. (Frozen MVP required non-empty `body`; this only widens acceptance → NON-BREAKING. An attachment-only message is allowed with empty `body`.)
2. `body` when present still 1–5000 (`str()`-trimmed); when attachment-only, `body` is stored as `''`.
3. `attachments`: optional array, **max 10** ids; each must be a valid ObjectId → else 400. Empty array is treated as "no attachments".
4. **`type` precedence / derivation:** the server DERIVES the message `type`, it does not trust the client's `type` blindly —
   - no attachments → `type:'text'` (and a client `type` other than `'text'` → 400, exactly as MVP).
   - ≥1 attachment, all `type:'image'` → message `type:'image'`.
   - ≥1 attachment, any non-image (or mixed) → message `type:'file'`.
   A client-sent `type` must be consistent with this derivation or it is ignored in favor of the derived value (the derived value is authoritative; document it so the UI can pre-render optimistically).
5. **Bind-time ownership check (IDOR-critical, runs in the 400 stage, before persistence):** for EACH referenced id the server loads the `ChatAttachment` and requires ALL of:
   - it exists, and
   - `uploaderUser === req.user._id` (customer send) **/** `uploaderRole === 'support'` for §4.4 admin send, and
   - it is **unbound** (`boundAt === null`).
   Any failure → **400** `"One or more attachments are invalid"` (a single generic message — do not reveal which id or why, mirroring the no-leak discipline; an attacker must not learn whether an id exists or belongs to someone else). This prevents a sender attaching another user's uploaded id, and prevents re-using/replaying a bound attachment across messages.
6. The existing **404 / 403-blocked / 409-closed** preconditions (§3.5) run UNCHANGED, after the 400 stage. Attachment-bearing customer sends are blocked/closed-gated identically to text sends. Admin sends (§4.4) remain not blocked-gated.
7. **Persistence (invariant):** insert the Message with `type` (derived), `body`, `attachments:[...serialized snapshots]`; in the SAME post-insert step set each `ChatAttachment.conversation`/`message`/`boundAt`. THEN the §3.5/§4.4 Conversation update (lastMessage/lastMessageAt/unread). `lastMessage.body` for an attachment-only message is the empty string (the UI renders a "📎 Attachment" affordance off `type`); `lastMessage.type` carries the derived `image`/`file`.
8. **Response & realtime UNCHANGED in shape:** **201** `{ success:true, message: Message.serialize() }` — the `attachments[]` ride inside the one canonical `Message.serialize()`, byte-identical to the SSE `message` frame (§8). No new event, no new envelope.
- Added/changed status codes for the extended send: **400** now also covers the body-or-attachment rule (#1), `attachments` shape (#3), and the bind-time check (#5). All other codes (404/403/409/429/401) unchanged.

## §P1-A.4 — Upload rate limiter

Add ONE limiter via the existing `makeLimiter` factory (same store/skip/envelope as §6):

| Limiter | Applies to | Window / max (env-overridable) | Prefix | Message |
|---------|-----------|--------------------------------|--------|---------|
| `chatUploadLimiter` | §P1-A.1 customer + admin upload | 1 min / `RATE_LIMIT_CHAT_UPLOAD_MAX` (default **20**) | `rl:chatupload:` | `"You are uploading too fast, please slow down."` |
| `chatAttachmentServeLimiter` | §P1-A.6 customer + admin serve | 1 min / `RATE_LIMIT_CHAT_SERVE_MAX` (default **120**) | `rl:chatserve:` | `"Too many attachment requests, please slow down."` |

Rationale: uploads are heavier than sends (disk write + image probe), so the per-action cap sits below `chatSendLimiter` (30). The global limiter still applies on top. `DISABLE_RATE_LIMIT=true` skips it in tests, like every other limiter. The serve endpoint (§P1-A.6) carries its own `chatAttachmentServeLimiter` (120/min — higher than upload because legitimate multi-image threads fan out into many serve reads); this closes security-audit finding F3, which had the serve route on the global limiter only.

## §P1-A.5 — MIME allowlist + size caps (self-hosted)

Validation is by **magic-byte sniff of the actual bytes**, NOT the client-declared `Content-Type` header or the filename extension (those are advisory; a mismatch → **415**). Allowlist:

| Class (`type`) | Allowed MIME | Cap (env `RATE_LIMIT`/size override) |
|----------------|--------------|--------------------------------------|
| `image` | `image/png`, `image/jpeg`, `image/webp`, `image/gif` | **10 MB** (`CHAT_ATTACH_IMAGE_MAX_BYTES`, default 10485760) |
| `file` | `application/pdf`, `application/msword` (.doc), `application/vnd.openxmlformats-officedocument.wordprocessingml.document` (.docx), `application/vnd.ms-excel` (.xls), `application/vnd.openxmlformats-officedocument.spreadsheetml.sheet` (.xlsx), `text/plain` (.txt), `text/csv` (.csv), `application/zip` (.zip) | **25 MB** (`CHAT_ATTACH_FILE_MAX_BYTES`, default 26214400) |

`width`/`height` are extracted (image dimensions, e.g. via `image-size`/`sharp`) for the `image` class only; `null` for `file`.

**Explicitly EXCLUDED (security — for security-hardening-expert to confirm in P1.3):** `image/svg+xml` (stored-XSS via inline `<script>` in SVG when served inline), `text/html` / `application/xhtml+xml`, `application/javascript`, and any executable (`application/x-msdownload`, `.exe`, `.sh`, `.bat`). These would be 415. Max attachments **per message = 10** (§P1-A.3 #3).

## §P1-A.6 — Serving endpoint (download) — **IDOR-critical**

### `GET /api/v1/chat/attachments/:id` — stream an attachment back
- Auth: `isAuthenticatedUser`. **Single endpoint serves both customer and admin** (an admin is also an authenticated user; the authz branch §P1-A.6.4 grants support access to any bound conversation, so NO separate `/admin/.../attachments/:id` serve route is needed).
- **Response is raw bytes, not the JSON envelope** (documented exception, like any file download): on success the body is the file stream; ERROR responses still use the house `{ success:false, message }` JSON envelope via `ErrorHandler`.
- Response headers (set explicitly):
  - `Content-Type:` the stored, **validated** `mimeType` only (never an attacker-influenced value).
  - `Content-Length:` the stored `size`.
  - `Content-Disposition:` `inline` for `type:'image'` (so it renders in the bubble); `attachment; filename="<sanitized filename>"` for `type:'file'` (force-download, never inline-render a document).
  - `X-Content-Type-Options: nosniff` (always — stop the browser MIME-sniffing a file into something executable).
  - `Cache-Control: private, max-age=86400` (per-viewer; private — content is immutable per id but authz is per-viewer, so NO shared/CDN caching). security-hardening-expert may tighten to `no-store` in P1.3.

### §P1-A.6.4 — Authorization rule (the IDOR gate — security-critical, explicit for P1.3 verification)
Resolve `ChatAttachment` by `:id`. If `:id` is not a valid ObjectId, or no record → **404** (no-leak). Then **authorize**; the viewer may read the bytes IFF **any** of:

1. **Uploader (unbound-preview window):** `attachment.uploaderUser === req.user._id`. (Lets the uploader preview their own just-uploaded, not-yet-sent attachment.)
2. **Owning customer of the bound conversation:** `attachment.conversation != null` **AND** the conversation's `customer === req.user._id`. (Re-fetch the conversation and check ownership in-query — do NOT trust a `conversation` field alone; bind it to the viewer.)
3. **Support (admin) on a bound conversation:** `attachment.conversation != null` **AND** `req.user.role === 'admin'`. (Shared-Support sees attachments in any bound thread, mirroring the §4 inbox having access to any conversation.)

If none match → **404** (NOT 403 — same no-existence-leak discipline as §0; an attacker iterating ids must not be able to distinguish "exists but not yours" from "does not exist"). Unbound attachments are therefore visible ONLY to their uploader (rule 1) — never to the other party and never to admins until a send binds them to a conversation.

- Success: **200** + file stream.
- Errors: **404** invalid id / not found / unauthorized (no-leak — covers the IDOR case); **401** unauthenticated; **429** (global limiter only, unless a serve limiter is added in P1.3).

> This is the surface `security-hardening-expert` verifies in P1.3: (a) id-guessing another conversation's attachment returns 404 not the bytes; (b) an unbound attachment is invisible to everyone but its uploader; (c) a customer cannot read another customer's attachment; (d) `nosniff` + forced `Content-Disposition` + the SVG/html/exe exclusion (§P1-A.5) close the stored-XSS / content-sniff vectors; (e) the send-time bind check (§P1-A.3 #5) stops a sender attaching someone else's id.

## §P1-A.7 — Endpoint summary (P1-A additions)

| # | Method | Path | Auth | Body / Field | Success | Key codes |
|---|--------|------|------|--------------|---------|-----------|
| P1-A.1a | POST | `/chat/attachments` | user | multipart `file` | 201 `{attachment}` | 400 · 413 · 415 · 429 · 401 |
| P1-A.1b | POST | `/admin/chat/attachments` | admin | multipart `file` | 201 `{attachment}` | 400 · 413 · 415 · 429 · 401 · 403 |
| P1-A.6 | GET | `/chat/attachments/:id` | user / admin | — | 200 file stream | **404 (no-leak IDOR)** · 401 |
| §3.5 ext | POST | `/chat/conversations/:id/messages` | user (owner) | `body?`,`type?`,`attachments?` | 201 `{message}` | + 400 (body-or-attachment, bind check) |
| §4.4 ext | POST | `/admin/chat/conversations/:id/messages` | admin | `body?`,`type?`,`attachments?` | 201 `{message}` | + 400 (bind check) |

3 new routes (P1-A.1a, P1-A.1b, P1-A.6) + 2 additive body extensions. Frozen MVP count stays 16; total surface = 19 routes.

## §P1-A.8 — OpenAPI 3.1 fragment (P1-A)

```yaml
openapi: 3.1.0
info: { title: F9 Chat API — P1-A attachments addendum, version: "p1a-2026-06-29" }
components:
  securitySchemes:
    cookieAuth: { type: apiKey, in: cookie, name: access_token }  # same-origin httpOnly cookie (deployment is same-origin)
  schemas:
    Attachment:
      type: object
      additionalProperties: false
      required: [id, type, url, filename, mimeType, size, width, height]
      properties:
        id:       { type: string }
        type:     { type: string, enum: [image, file] }
        url:      { type: string, description: "/api/v1/chat/attachments/<id> (same-origin)" }
        filename: { type: string }
        mimeType: { type: string }
        size:     { type: integer, minimum: 0 }
        width:    { type: [integer, "null"] }
        height:   { type: [integer, "null"] }
    ErrorEnvelope:
      type: object
      required: [success, message]
      properties:
        success: { type: boolean, enum: [false] }
        message: { type: string }
  responses:
    Err400: { description: validation error, content: { application/json: { schema: { $ref: '#/components/schemas/ErrorEnvelope' } } } }
    Err401: { description: unauthenticated, content: { application/json: { schema: { $ref: '#/components/schemas/ErrorEnvelope' } } } }
    Err404: { description: not found / unauthorized (no-leak), content: { application/json: { schema: { $ref: '#/components/schemas/ErrorEnvelope' } } } }
    Err413: { description: payload too large, content: { application/json: { schema: { $ref: '#/components/schemas/ErrorEnvelope' } } } }
    Err415: { description: unsupported media type, content: { application/json: { schema: { $ref: '#/components/schemas/ErrorEnvelope' } } } }
    Err429: { description: rate limited, content: { application/json: { schema: { $ref: '#/components/schemas/ErrorEnvelope' } } } }
security: [{ cookieAuth: [] }]
paths:
  /api/v1/chat/attachments:
    post:
      summary: Upload one attachment (customer)
      requestBody:
        required: true
        content:
          multipart/form-data:
            schema:
              type: object
              required: [file]
              properties: { file: { type: string, format: binary } }
      responses:
        "201":
          description: created
          content:
            application/json:
              schema:
                type: object
                required: [success, attachment]
                properties:
                  success: { type: boolean, enum: [true] }
                  attachment: { $ref: '#/components/schemas/Attachment' }
        "400": { $ref: '#/components/responses/Err400' }
        "401": { $ref: '#/components/responses/Err401' }
        "413": { $ref: '#/components/responses/Err413' }
        "415": { $ref: '#/components/responses/Err415' }
        "429": { $ref: '#/components/responses/Err429' }
  /api/v1/admin/chat/attachments:
    post:
      summary: Upload one attachment (support/admin)
      requestBody:
        required: true
        content:
          multipart/form-data:
            schema:
              type: object
              required: [file]
              properties: { file: { type: string, format: binary } }
      responses:
        "201":
          description: created
          content:
            application/json:
              schema:
                type: object
                required: [success, attachment]
                properties:
                  success: { type: boolean, enum: [true] }
                  attachment: { $ref: '#/components/schemas/Attachment' }
        "400": { $ref: '#/components/responses/Err400' }
        "401": { $ref: '#/components/responses/Err401' }
        "403": { description: non-admin, content: { application/json: { schema: { $ref: '#/components/schemas/ErrorEnvelope' } } } }
        "413": { $ref: '#/components/responses/Err413' }
        "415": { $ref: '#/components/responses/Err415' }
        "429": { $ref: '#/components/responses/Err429' }
  /api/v1/chat/attachments/{id}:
    get:
      summary: Stream an attachment (IDOR-gated; customer or admin)
      parameters:
        - { name: id, in: path, required: true, schema: { type: string } }
      responses:
        "200":
          description: the file bytes (Content-Type = stored validated mimeType; nosniff; Content-Disposition inline|attachment)
          content:
            application/octet-stream: { schema: { type: string, format: binary } }
        "401": { $ref: '#/components/responses/Err401' }
        "404": { $ref: '#/components/responses/Err404' }   # also the no-leak result for an unauthorized id
```

# §P1-B/C/D — Phase-2 conversation slices (dated 2026-06-30)

Additive on top of the FROZEN MVP + P1-A. None change an existing response field; each only
ADDS fields/endpoints, so every change is NON-BREAKING.

## §P1-C — Quote-reply (additive on §3.5 / §4.4)
- Send body gains an optional `replyTo` (a Message id). Validated FORMAT-first (400 on a bad
  id, before the ownership lookup); after the conversation loads, the target must belong to
  THIS conversation or it is a **400** (`Cannot reply to that message`) — no cross-thread quoting.
- `Message.serialize()` gains `replyTo` (id|null, already present) **and** `replyPreview`
  (`{ senderRole, type, body }` | null) — a denormalized snapshot captured at send time so
  history renders the quoted line join-free (mirrors `Conversation.lastMessage`). Both REST and
  the SSE `message` frame carry it (one-shape guarantee).

## §P1-D — Conversation management (customer scope, per-user)
| # | Method | Path | Body | Success | Codes |
|---|--------|------|------|---------|-------|
| P1-D.1 | PATCH | `/chat/conversations/:id/state` | any subset of `{ pinned, archived, muted }` (bool) | 200 `{conversation}` | 400 (none / non-bool) · 404 (no-leak) · 401 |
| P1-D.2 | DELETE | `/chat/conversations/:id` | — | 200 `{success}` | 404 (no-leak) · 401 |
| §3.2 ext | GET | `/chat/conversations?archived=true` | — | 200 list | — |

- `pinnedFor[]` / `archivedFor[]` / `deletedFor[]` are per-user id arrays on Conversation;
  `muted` is the customer participant's `notificationsMuted`. All applied ATOMICALLY (positional
  `$addToSet`/`$pull`/`$set`, never a full-doc save — same M2 discipline as send/read).
- `Conversation.serialize(viewer)` gains `pinned`, `archived`, `muted` booleans (all false in the
  shared-support inbox, which passes `viewer=null`).
- List default HIDES archived + deleted-for-me threads; `?archived=true` returns ONLY archived.
  **delete-for-me is SOFT** — the transcript row is retained as an audit record, never hard-deleted.

**Admin variant** — `PATCH /admin/chat/conversations/:id/state { pinned?, archived? }` (per-ADMIN-user,
any conversation) for agent-inbox triage. **pin + archive only** — no mute (the admin is not a chat
participant, so it would flip the customer's flag) and no delete-for-me (a thread must stay visible to the
rest of the support team). The admin inbox hides the admin's own archived threads by default;
`?archived=true` shows them. The flags are surfaced per-admin via `serializeForSupport(conv, adminId)`.

## §P2-B — Message reactions (additive)
| # | Method | Path | Body | Success | Codes |
|---|--------|------|------|---------|-------|
| P2-B.1 | POST | `/chat/conversations/:id/messages/:messageId/reactions` | `{ emoji }` | 200 `{message}` | 400 (emoji not allowlisted) · 404 (no-leak) · 429 · 401 |
| P2-B.2 | POST | `/admin/chat/conversations/:id/messages/:messageId/reactions` | `{ emoji }` | 200 `{message}` | 400 · 404 · 429 · 401 · 403 |

- **One reaction per party** (`reactions[]` was reserved): same emoji again removes it (toggle off);
  a different emoji replaces it. Shared support reacts as `{ role:'support', user:null }`.
- `emoji` must be in the allowlist `['👍','❤️','😂','😮','😢','🙏']` (matches FE `REACTION_EMOJIS`) — else 400.
- Persisted via atomic `$pull`-then-`$push` on the matched party element (no whole-doc save); the
  `chatSendLimiter` 429 backstop applies. Broadcasts a **`message_update`** SSE frame (distinct from
  `message`) carrying the full `Message.serialize()` — clients merge it into the open thread by id
  and DO NOT bump the conversation list / unread (a reaction is not new activity). This frame is the
  reusable channel for edit / delete-for-everyone (P2-B remainder).

## §P2-B(rest) — Edit + delete-for-everyone (audit guardrails)
| # | Method | Path | Body | Success | Codes |
|---|--------|------|------|---------|-------|
| edit | PATCH | `/{,admin/}chat/conversations/:id/messages/:messageId` | `{ body }` | 200 `{message}` | 400 (too long/empty-no-attachment/system) · 403 (not yours) · 404 (no-leak) · 409 (deleted / window passed) · 429 |
| delete | DELETE | `/{,admin/}chat/conversations/:id/messages/:messageId` | — | 200 `{message}` (masked) | 400 (system) · 403 (customer, not own) · 404 |

- **Edit**: sender-only (customer→own; admin→support side). **Audit window** — editable only within
  `CHAT_EDIT_WINDOW_MIN` (default 15) of send, else 409 (the schema keeps only the `editedAt` marker,
  not an unbounded edit history, so we bound *when*). Atomic `$set` of `body`+`editedAt`. `serialize()`
  exposes `editedAt`.
- **Delete-for-everyone (retract)**: customer→own; admin→**any** (moderation). **TOMBSTONE** — the row
  and original content are RETAINED in the DB for compliance/audit (never purged); `serialize()` masks
  `body`/`attachments`/`reactions` and sets `deletedForEveryone:true`. Idempotent. If it was the
  conversation's last message, the denormalized `lastMessage.deleted` flag tombstones the list preview.
- Both broadcast the reusable **`message_update`** SSE frame (in-place, no list bump).

## §P2-A — Message search (within a conversation)
| # | Method | Path | Query | Success | Codes |
|---|--------|------|-------|---------|-------|
| search | GET | `/{,admin/}chat/conversations/:id/messages/search` | `q` (required), `limit?` (≤50) | 200 `{count, messages}` | 400 (no q) · 404 (no-leak) · 401 |

- Backed by a new `Message` text index on `body` (one text index/collection — the Message-body
  counterpart to the Conversation subject/last-message index). Owner-scoped (customer) or any (admin).
  Excludes the viewer's deleted-for-me and any retracted (`deletedForEveryone`) messages. Newest-first.

## §P2-C — Forward messages (same-customer guard)
| # | Method | Path | Body | Success | Codes |
|---|--------|------|------|---------|-------|
| forward | POST | `/{,admin/}chat/conversations/:id/messages/:messageId/forward` | `{ toConversationId }` | 201 `{message}` | 400 (bad id / deleted / nothing to forward) · 403 (target blocked, customer) · 404 (no-leak) · 409 (target closed) · 429 |

- Copies the source message's `body` + attachment SNAPSHOTS into the TARGET as a new message
  flagged `forwarded:true` (added to `Message.serialize()`). **PRIVACY GUARD:** source and target
  must belong to the SAME customer (customer→own threads; admin→`target.customer === source.customer`)
  — a mismatch is a no-leak 404. This makes cross-thread forwarding safe in a 1:1 model (e.g. forward
  from a closed thread into the current one) without leaking one customer's content to another.
- The forwarded attachment stays bound to its ORIGINAL message; the serve IDOR gate still authorizes it
  because the same customer owns the original conversation. The forward is a SEND → bumps the target's
  unread + lastMessage, publishes `message`, and runs the offline-notify hook.

## §P2-D — Media (video sharing + player, image gallery, camera)
- **Video** (`video/mp4`, `video/webm`): added to the upload allowlist with magic-byte sniff (MP4 `ftyp`
  at offset 4; WebM EBML header). New attachment `type:'video'` (ChatAttachment + Message snapshot +
  Message `type` enums), a 50 MB class cap (`CHAT_ATTACH_VIDEO_MAX_BYTES`), and the parser ceiling raised
  to the largest class cap. Served **inline** (like images) so the `<video>` element streams it; nosniff
  still applies. Send type-derivation: all-video → `type:'video'`.
- **Image gallery / camera** are frontend-only (lightbox prev/next across a message's images; composer
  camera capture via `getUserMedia` → the existing upload pipeline) — no contract change.
- **Deferred:** inline **PDF preview** (PDF.js). Rationale: the serve endpoint forces `Content-Disposition:
  attachment` for non-image/video files (XSS guard), and PDF.js is a heavy dependency — files keep their
  clean download chip. Revisit if a sandboxed canvas preview is funded.

## §P3 — Voice messages + multi-instance presence
- **Voice / audio** (no new route — reuses the attachment pipeline): allowlist gains `audio/ogg`,
  `audio/mpeg` (MP3), and `audio/webm`. Magic-byte detection: Ogg `OggS`, MP3 `ID3`/frame-sync; WebM
  shares the EBML signature with video, so the audio-vs-video split is the **allowlisted declared
  subtype** (`audio/webm` → audio; else video) — same container-confirmed/subtype-trusted pattern as
  zip/OOXML. New attachment `type:'audio'` (enums) + a 25 MB class cap (`CHAT_ATTACH_AUDIO_MAX_BYTES`).
  Served **inline** (`<audio>` element). Send type-derivation: all-audio → `type:'audio'`. Frontend:
  MediaRecorder voice capture in the composer + an `<audio>` player.
- **Multi-instance presence** (no contract change): `presenceTracker` tracks each open chat stream as a
  distinct CONNECTION with a freshness timestamp in a SHARED Redis sorted set when `REDIS_URL` is set
  (`presence:user:<id>`, `presence:support:agents`; member=connId, score=last-heartbeat ms). A user is
  online iff ≥1 connection heartbeated within `CHAT_PRESENCE_TTL_MS` (default 60s); streamController
  refreshes every ~20s and prunes stale members on every read/connect/disconnect. This is **crash-safe**:
  a dead instance's connections EXPIRE instead of leaking a permanently-"online" user (the prior INCR/DECR
  caveat is closed). With no Redis the same freshness logic runs in-memory. Frame shapes (§2.4) unchanged;
  transition frames are best-effort (the read path is authoritative + TTL-pruned).

- **Link preview** — `GET /{,admin/}chat/link-preview?url=` → `200 { preview: {url,title,description,image,siteName} | null }`.
  400 only on a missing/oversized/non-http(s) url; a blocked or unreachable url returns `preview:null`
  (NO oracle — blocked and failed are indistinguishable, so the endpoint can't port-scan the internal
  network). **SSRF guard** (utils/linkPreview.js): http/https only; a custom DNS lookup REJECTS any
  hostname resolving to a private/reserved IP (and defeats DNS-rebinding by rejecting if ANY resolved
  address is private); redirects followed manually with EACH hop re-validated; hard timeout + 512 KB body
  cap; results cached (TTL). `chatLinkPreviewLimiter` 30/min on top.

## §P1-B — Offline notifications (no new route)
- Post-commit, best-effort `notifyOnNewMessage` after each send publish. `support→customer`:
  email the customer IFF OFFLINE (`presenceTracker.isOnline` false) AND not muted (P1-D) AND a
  SendGrid template (`CHAT_NOTIFY_TEMPLATE_ID`) is configured. `customer→support`: email
  `CHAT_SUPPORT_NOTIFY_EMAIL` only when set AND no agent is online. NEVER throws into the send.
- Frontend additionally raises a browser `Notification` for an incoming message while the tab is
  hidden (permission-gated, deduped). Pure courtesy; no contract impact.

### §P1-A changelog
1. **2026-06-29** — P1-A attachments slice added on top of FROZEN MVP. New: `POST /chat/attachments`, `POST /admin/chat/attachments`, `GET /chat/attachments/:id`. Additive send extension on §3.5/§4.4 (`attachments[]` + `type:image|file` + attachment-only relaxation) — **NON-BREAKING** (acceptance only widens). New `chatUploadLimiter` (20/min). Canonical Attachment shape agreed with database-architect (§P1-A.0) — one coordinated, additive schema activation (`Message.attachments[]` subdoc: rename `name`→`filename`, add `id`+`type`) + standalone `ChatAttachment` storage/authz record (§P1-A.2). Self-hosted (`express-fileupload`, internal store behind same-origin url; no S3/SaaS/cloudinary). MIME allowlist + 10 MB image / 25 MB file caps (§P1-A.5); SVG/html/exe excluded. IDOR download-authz rule specified for security-hardening-expert P1.3 verification (§P1-A.6.4).
