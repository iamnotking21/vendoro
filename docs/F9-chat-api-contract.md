# F9 — Chat REST API Contract

Owner: `api-architect`. Status: **FROZEN — 2026-06-29.** All §9 reconciliation items are resolved (see §9 + changelog). This is the WAVE-1 sync contract `backend-engineer` (implements) and `frontend-architect` (codes against) bind to. Any change after this date requires a recorded amendment here first.
Coordinates with: `realtime-engineer` (SSE frame parity, §8), `auth-engineer` / `security-hardening-expert` (block/report + rate-limit), `database-architect` (consumes the frozen `serialize()` shapes; owns the one coordinated schema amendment in §9-B).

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

16 endpoints. There is deliberately **no delivery-ack endpoint** (§9-E / realtime R5 resolution) and **no customer block endpoint** (§3.9 / §9-B).

---

## 6. Rate limiting (contract; tuning owned by security-hardening-expert)

Add two limiters to `backend/middlewares/rateLimit.js` via the existing `makeLimiter` factory (same Redis-or-memory store, same 429-via-ErrorHandler envelope, same `DISABLE_RATE_LIMIT` test skip):

| Limiter | Applies to | Proposed window / max (env-overridable) | Prefix |
|---------|-----------|------------------------------------------|--------|
| `chatSendLimiter` | §3.5, §4.4 send | 1 min / `RATE_LIMIT_CHAT_SEND_MAX` (default 30) | `rl:chatsend:` |
| `chatTypingLimiter` | §3.7, §4.6 typing | 1 min / `RATE_LIMIT_CHAT_TYPING_MAX` (default 60) | `rl:chattyping:` |

The global limiter already covers the whole `/api/v1` surface; these are the per-action backstops. The typing endpoint additionally collapses to ~1 publish / 2–3s per `(user,conversation)` independent of the limiter (realtime R9: the typing POST needs the same flood protection as send because it bypasses persistence).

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
