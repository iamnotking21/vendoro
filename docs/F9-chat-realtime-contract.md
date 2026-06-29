# F9 — Chat Real-Time Contract (SSE event frames + server-side mechanics)

Owner: `realtime-engineer` (WAVE 0.5, parallel with `api-architect`). Status: **DESIGN — frozen for the SSE surface; impl is WAVE 2.**
This is contract item #3 of `F9-realtime-chat-orchestration-plan.md` §5.1. It rides the EXISTING SSE transport (`streamController.openStream`), the EXISTING per-user channel (`user:<id>`) and the EXISTING `{event,data}` envelope (`realtime/bus.js`). It does **not** introduce WebSockets, a new transport, or a new channel envelope.

Hard inputs honored (do not re-litigate here):
- `docs/F9-chat-schema-contract.md` — `Message.serialize()` / `Conversation.serialize()` are the ONLY payload shapes. No field renames.
- Locked MVP: customer↔support only · single shared "Support" identity (`role:'support'`, `user:null`) · SSE-receive + REST-send, **no WebSockets** · typing & presence are ephemeral, NOT persisted.
- `api-architect` owns every client→server REST request/response shape (send, mark-read, delivery-ack, typing POST). This doc owns only the **server→client SSE frames** and the **server-side publish/presence/typing mechanics**. Overlaps are called out as reconciliation items (§7), not decided unilaterally.

---

## 1. Channel topology (the one structural addition)

The frozen contract listed exactly one channel family — `user:<id>`. That is sufficient to **reach a customer** (their real `User._id`), but it cannot reach the **shared Support identity**, which has `user:null` and is served by N connected admin/support agents who must ALL receive the same frame. The current `chat` event works today only because a SupportTicket is owner-scoped to one customer; a 1:1 live chat must also push to "whoever is staffing support right now."

Therefore this contract adds two channels alongside `user:<id>`. Both are still published through the SAME `bus.publish()` (Redis-backplane-aware) and consumed through the SAME `streamController` SSE primitive.

| Logical channel | Who subscribes | Carries | New? |
|-----------------|----------------|---------|------|
| `user:<customerId>` | the customer's own SSE stream(s) | `message`, `receipt`, `typing`, `presence(of support)`, plus existing `notification`/`unread`/`chat` | existing |
| `support:inbox` | EVERY connected support/admin stream (in addition to their own `user:<adminId>`) | `message`, `receipt`, `typing`, `presence(of customers)` destined for support | **new** |
| `presence:support` | EVERY connected customer stream | `presence` of the shared-Support aggregate (online iff ≥1 agent connected) | **new** |

Rationale for a shared `support:inbox` rather than fanning out to each agent's `user:<adminId>`: the send controller publishes **once** and all staffed agents receive it, with zero need to enumerate online agents at publish time. When per-agent routing arrives (Phase 2) this can narrow to `support:conversation:<id>` or `user:<agentId>` with no envelope change. Who is permitted to subscribe to `support:inbox` (= `role:'admin'`/support predicate) is an **auth-engineer** decision (§7 R1).

---

## 2. SSE event frames (the server→client contract)

All four ride `{event,data}` on the channels above; `streamController` maps `event` → a named SSE event of the same name (exactly as it already does for `chat`/`notification`/`unread`). `data` shapes below are FROZEN for the SSE surface.

### 2.1 `message` — a new message arrived (persisted)
- **SSE event name:** `message`
- **`data`:** the exact `Message.serialize()` object from the schema contract §3 — byte-identical to what the REST send/history endpoints return. No wrapper, no extra fields.
```
data = { id, conversation, senderRole, senderUser|null, type, body,
         status, deliveredAt, readAt, receipts:[{role,user|null,at}],
         replyTo|null, attachments, reactions, editedAt,
         deletedForEveryone, createdAt, updatedAt }
```
- **Published to:** BOTH party channels on every successful send — `user:<customerId>` AND `support:inbox` — regardless of who sent it. The recipient gets live delivery; the sender's OTHER tabs/devices get the same frame (multi-device echo). The client **dedupes by `data.id`** against any optimistic/REST-returned copy (the REST response and the SSE frame carry the same serialized message, so dedupe is exact).

### 2.2 `receipt` — delivery/read status changed (persisted status flip)
- **SSE event name:** `receipt`
- **`data`:** `{ conversationId, messageId, status }`, `status ∈ {'delivered','read'}` (the schema's `sent|delivered|read` enum; `sent` is never pushed — it is the birth state in the `message` frame itself).
  - `status:'delivered'` → `messageId` is the **single** message that was just delivered.
  - `status:'read'` → `messageId` is the **read watermark** (the recipient's `lastReadMessageId`). The client flips every one of ITS OWN sent messages with `_id ≤ messageId` to `read`. This collapses an `updateMany` over many messages into ONE frame (see §3.2) — no per-message fan-out.
- **Published to:** the channel of the message's SENDER (i.e. the opposite party from the actor):
  - customer marked support's messages read → publish to `support:inbox`.
  - support marked the customer's messages read → publish to `user:<customerId>`.
- `conversationId` is added vs. the §5.1 skeleton's `{messageId,status}` because the client must route the flip to the right thread and the shared-support inbox holds many conversations (§7 R2).

### 2.3 `typing` — ephemeral typing indicator (NOT persisted)
- **SSE event name:** `typing`
- **`data`:** `{ conversationId, userId|null, senderRole, isTyping }`. `userId` is `null` for the shared Support party; `senderRole` (`'customer'|'support'`) is what the client renders ("Support is typing…" / "<customer> is typing…") and is REQUIRED precisely because `userId` can be null (§7 R3).
- **Published to:** the OTHER party's channel only (never echoed to the typer):
  - customer typing → `support:inbox`.
  - support typing → `user:<customerId>`.
- Ephemeral: never written to Mongo, never bumps `lastMessageAt`/`updatedAt`. Throttle + TTL in §4.

### 2.4 `presence` — online/offline + last-seen (NOT persisted)
- **SSE event name:** `presence`
- **`data`:** `{ userId|null, senderRole, state, lastSeen|null }`. `state ∈ {'online','away','offline'}` (MVP emits `online`/`offline`; `away` reserved). `lastSeen` is an ISO date when `state!=='online'`, else `null`. `userId:null`+`senderRole:'support'` = the shared-Support aggregate.
- **Published to:**
  - a CUSTOMER's presence transition → `support:inbox` (agents see "customer online / last seen <ts>").
  - the shared-SUPPORT aggregate transition (0↔≥1 agents) → `presence:support` (all customers see "Support online / away").
- Derived purely from the connection map (§5); NOT a field on any document.

---

## 3. Publish points (where backend-engineer calls the bus, WAVE 1)

All publishes are **post-commit hints, never gates** (schema decision #4/#5): the DB write must succeed first; a publish failure must never roll anything back or fail the REST response. A new domain wrapper `backend/realtime/chatEvents.js` (sibling of `supportEvents.js`/`notificationEvents.js`) exposes the publishers below so controllers never touch channel-name strings directly.

### 3.1 Send message — `POST <send path>` (api-architect owns the path/body)
Order of operations (schema §6 two-document write):
1. Verify conversation exists + sender is a participant (404/ownership per `supportController` discipline) — **before** any write.
2. `insert Message` (`status:'sent'`).
3. `update Conversation`: set `lastMessage` snapshot, `lastMessageAt`, increment the **non-sender** participant's `unreadCount`.
4. **POST-COMMIT** (after step 3 resolves):
   - `chatEvents.publishMessage(conversationId, message.serialize())` → publishes the `message` frame to **`user:<customerId>` AND `support:inbox`**.
   - (Offline bell, unchanged path) optionally also `publishNotification` + `publishUnread` for the recipient via the EXISTING notification producers — orthogonal to the live thread, drives the bell badge when the thread isn't open. Reuse as-is; do not fold into the `message` frame.

### 3.2 Mark read — `POST <read path>` (api-architect owns path)
1. `updateMany({ conversation, senderRole:<other>, status:{$ne:'read'} }, { status:'read', readAt, $push receipts })` (uses Message index Q6).
2. Reset the actor's participant `unreadCount=0`, set `lastReadMessageId`/`lastReadAt` (single-doc atomic, schema #5).
3. **POST-COMMIT:** `chatEvents.publishReadReceipt(conversationId, lastReadMessageId)` → ONE `receipt{status:'read'}` watermark frame to the SENDER's channel (other party). The REST response MUST also return `lastReadMessageId` so the watermark the SSE pushes and the REST returns are identical (§7 R4).

### 3.3 Delivery — sent→delivered
Two viable triggers; **api-architect decides** which (§7 R5):
- (A) **Recipient client delivery-ack** (REST, consistent with SSE-receive/REST-send): on receiving a `message` frame, the recipient POSTs a delivery-ack; the controller flips that message `status:'delivered'`, `deliveredAt`, and POST-COMMIT calls `chatEvents.publishDeliveryReceipt(conversationId, messageId)` → `receipt{status:'delivered'}` to the sender's channel. **Recommended** — keeps the realtime layer purely server→client.
- (B) **Server-inferred at send time:** if `presenceTracker` reports the recipient online at publish time, mark `delivered` in a follow-up write and emit the receipt. Avoids a client round-trip but couples send to presence. Defer to api-architect.

### 3.4 Typing — `POST <typing path>` (api-architect owns path/body; §7 R8)
Throttled REST POST carrying `{conversationId, isTyping}`. Controller resolves the sender's role from the conversation participants, applies the server-side throttle (§4), then `chatEvents.publishTyping(conversationId, {userId, senderRole, isTyping})` to the OTHER party's channel. No DB write.

`chatEvents.js` publisher surface (WAVE 2 impl):
```
publishMessage(conversationId, serializedMessage)          // → user:<cust> + support:inbox
publishReadReceipt(conversationId, watermarkMessageId)     // → sender's channel, status:'read'
publishDeliveryReceipt(conversationId, messageId)          // → sender's channel, status:'delivered'
publishTyping(conversationId, {userId,senderRole,isTyping})// → other party's channel
// presence publishers live in presenceTracker (§5), not here
```
Each resolves the customer-vs-support channel from the conversation's participants; the helper that maps "the other party" → channel is the one place the `user:null ⇒ support:inbox` rule lives.

---

## 4. Typing mechanics (throttle + TTL, stuck-indicator-proof)

- **Client send (api-architect/frontend):** debounce — emit `POST /typing {isTyping:true}` at most once per ~3s while the composer has focus + keystrokes; emit `{isTyping:false}` on send/blur/clear.
- **Server throttle:** the typing controller coalesces to at most **one `typing:true` publish per (conversation, sender) per ~2s window** (in-memory timestamp map, bounded by active conversations, entries expire). `isTyping:false` is always published immediately (cheap, and clears the indicator promptly).
- **Receiver TTL (the stuck-indicator fix):** the client auto-clears a typing indicator after **~6s** without a refreshing `typing:true` frame (≈2× the client debounce). So if the typer's tab/network drops mid-type — no `isTyping:false` ever arrives — the indicator self-expires. Additionally, the client clears any typing indicator for a party the moment it receives that party's `presence{state:'offline'}` (§5). Server holds NO per-typing timer and NO typing state beyond the throttle timestamps — a dropped client leaks nothing.

---

## 5. Presence mechanics (derived from the connection map, NOT persisted)

A new `backend/realtime/presenceTracker.js` owns presence. It is **chat-stream-scoped**, not wired into the generic `openStream` primitive (which is shared by order/admin/notification streams). It is driven from `streamController.streamNotifications` — the stream the chat client actually opens — so "online" means "has an open notifications/chat SSE stream," the reachable-for-chat signal we want.

State (all in-memory, per process):
```
streamCounts : Map<userId, int>   // chat-stream ref-count per user (cap 5 per user already enforced)
lastSeen     : Map<userId, Date>  // set when a user's count hits 0
supportAgents: int                // how many support/admin streams are currently open (aggregate)
```

API (called from `streamNotifications`):
- `onConnect(userId, role)`:
  - increment `streamCounts[userId]`. If it went **0→1**: the user just came online.
    - customer → `publish('support:inbox', {event:'presence', data:{userId, senderRole:'customer', state:'online', lastSeen:null}})`.
    - support/admin → increment `supportAgents`; if `supportAgents` went **0→1**, the shared-Support aggregate came online → `publish('presence:support', {event:'presence', data:{userId:null, senderRole:'support', state:'online', lastSeen:null}})`.
- `onDisconnect(userId, role)`:
  - decrement `streamCounts[userId]`. If it hit **0**: set `lastSeen[userId]=now`, the user went offline.
    - customer → publish `presence{state:'offline', lastSeen}` to `support:inbox`.
    - support/admin → decrement `supportAgents`; if it hit **0**, publish `presence{userId:null, senderRole:'support', state:'offline', lastSeen:now}` to `presence:support`.
- `isOnline(userId)` / `getLastSeen(userId)` / `isSupportOnline()` — read helpers for the connect snapshot and the optional send-time delivery inference (§3.3 B).

**Snapshot-on-connect** (so a reconnecting client self-heals, mirroring the existing `ready` frame):
- Customer stream: extend the existing `ready` frame to carry `supportOnline: presenceTracker.isSupportOnline()`. The customer then knows Support's state immediately without waiting for a transition.
- Agent stream: the set of currently-online customers can be large, so it is NOT snapshotted over SSE — the agent inbox REST response (api-architect) carries each conversation's customer presence (`online`/`lastSeen`) at fetch time, and live transitions arrive as `presence` frames thereafter. This keeps the SSE snapshot O(1).

---

## 6. `streamController.streamNotifications` extension points (exact, for WAVE 2)

Current file: `backend/controllers/streamController.js`. Touchpoints (line numbers as of this writing):

1. **Subscribe to the support channels (after stream open, ~line 143).** After `const stream = openStream(...)`:
   - if `req.user.role === 'admin'` (support predicate — auth-engineer confirms, §7 R1): also `subscribe('support:inbox', handler)` and route its frames through the SAME switch as `user:<id>`.
   - else (customer): also `subscribe('presence:support', handler)` so the customer receives support-aggregate presence.
   - Collect ALL unsubscribe fns; the close handler must call every one.
2. **Connect snapshot (line 147, `stream.send('ready', …)`).** For a customer, add `supportOnline: presenceTracker.isSupportOnline()` to the payload. (Agent snapshot unchanged; customer presence list rides REST per §5.)
3. **Presence onConnect (immediately after the `ready` send).** Call `presenceTracker.onConnect(userId, req.user.role)`. (Placed here, not in `openStream`, to keep presence chat-scoped and off the shared order/admin streams.)
4. **The event switch (lines 152–163).** Extend the `subscribeUserNotifications` handler's `if/else` with four new cases, each a one-line passthrough exactly like the existing `chat` case:
   ```
   else if (frame.event === 'message')  stream.send('message',  frame.data);
   else if (frame.event === 'receipt')  stream.send('receipt',  frame.data);
   else if (frame.event === 'typing')   stream.send('typing',   frame.data);
   else if (frame.event === 'presence') stream.send('presence', frame.data);
   ```
   The `support:inbox` / `presence:support` subscriptions (step 1) reuse this same handler, so support-bound frames map onto the same named SSE events with no duplicate logic.
5. **Close handler (lines 165–168).** Call `presenceTracker.onDisconnect(userId, req.user.role)` and unsubscribe ALL channels (combine the `user:<id>` unsubscribe with the `support:inbox`/`presence:support` one) inside the existing `req.on('close', …)`.

No change to `openStream` itself (the per-user cap of 5, the 25s heartbeat, the eventId/`id:` line, and the teardown ref-count are reused verbatim). No change to `bus.js` (Redis fan-out already multiplexes any logical channel, so `support:inbox`/`presence:support` ride it for free).

**Frontend consumption (frontend-architect, WAVE 1, against this frozen contract):** `frontend/src/hooks/useChatStream.js` adds four `es.addEventListener` handlers (`message`/`receipt`/`typing`/`presence`) next to the existing `chat` listener, dispatching into the new chat redux slice; the connect/backoff/cleanup machinery is untouched. The existing `chat` (SupportTicket) listener stays — the two coexist on the one EventSource.

---

## 7. Reconciliation items for `project-context-manager` (api-architect lockstep)

These are the points where the realtime surface touches api-architect's REST surface or extends the §5.1 skeleton; each needs a recorded amendment so the two contracts don't drift.

- **R1 (structural, highest):** the §5.1 channel list (`user:<id>` only) is **insufficient for the shared Support identity**. This contract adds `support:inbox` (agents subscribe) and `presence:support` (customers subscribe). **auth-engineer** must define the subscribe predicate ("who may join `support:inbox`" = `role:'admin'`/support) and **api-architect** must ensure the send/read controllers resolve the recipient channel the same way (customer↔`user:<id>`, support↔`support:inbox`). Amend §5.1.3.
- **R2:** `receipt` frame is `{conversationId, messageId, status}`, NOT the skeleton's `{messageId, status}` — routing needs `conversationId` (the support inbox multiplexes conversations). Amend §5.1.3.
- **R3:** `typing` is `{conversationId, userId|null, senderRole, isTyping}` and `presence` is `{userId|null, senderRole, state, lastSeen}` — both gain `senderRole` because the shared Support party has `userId:null` and cannot be identified otherwise. Amend §5.1.3/§5.1.4.
- **R4:** read receipts are a **single watermark** frame (`status:'read'`, `messageId = lastReadMessageId`), not one frame per message. api-architect's mark-read REST response MUST return that same `lastReadMessageId` so REST and SSE agree on the watermark.
- **R5:** **delivery trigger** is undecided — recipient REST delivery-ack (recommended, §3.3 A) vs. server-inferred-from-presence at send (§3.3 B). api-architect owns the ack endpoint if (A).
- **R6 (scale, → scalability-architect):** `presenceTracker` is per-process. With the Redis backplane enabled, customer-presence frames already fan out across instances via `bus.publish`, BUT the **shared-Support aggregate count** (`supportAgents`) is per-process and will be wrong multi-instance — instance B thinks Support offline while an agent is on instance A. MVP is single-instance (correct as-is); multi-instance needs a shared counter (Redis `INCR`/`DECR` on connect/disconnect) before scaling out. Same caveat for `lastSeen` accuracy.
- **R7:** presence "online" = has an open notifications/chat SSE stream — acceptable "reachable" semantics for MVP. It is NOT per-conversation focus ("actively viewing this thread"); that finer signal is Phase 2. Flag so product/UI expectations match.
- **R8:** the `POST /typing` path + body shape are **api-architect's** to define; this contract only owns the resulting `typing` frame. Coordinate so the POST carries `{conversationId, isTyping}` and the server resolves `senderRole` from participants.
- **R9 (security, → security-hardening-expert):** `support:inbox` is a shared multi-tenant channel — a frame published to it reaches ALL agents (correct for shared support). When per-agent routing arrives this MUST narrow, or one agent sees another's private threads. Also: the typing POST needs the same send rate-limit as message-send to prevent a typing-frame flood (it bypasses message persistence).

---

## 8. Resilience & scale self-audit

- **Authenticated connections:** unchanged — the SSE stream is `isAuthenticatedUser`-gated via the same-origin httpOnly cookie; `support:inbox` join is additionally `role`-gated (R1). No new auth surface.
- **Reconnect/resume:** reuses the existing capped-backoff reconnect in `useChatStream` (cap 30s). Missed-message resume is the EXISTING self-heal pattern: on reconnect the client refetches the open thread (cursor history) + conversation list, and the `ready` snapshot restores support-presence — so a frame missed during a drop is reconciled by REST, not a durable SSE log. `message`/`receipt` are idempotent on the client (dedupe by `id`; receipts are monotonic `sent→delivered→read`), so a duplicated frame after reconnect is harmless.
- **Fan-out across N instances:** every publish goes through `bus.publish` → Redis multiplexed channel → re-emitted on each instance's `local`, so `user:<id>`, `support:inbox`, and `presence:support` all cross instances unchanged. The ONE exception is the support-aggregate presence COUNT (R6) — flagged, MVP single-instance.
- **Bounds / backpressure:** per-user stream cap of 5 (existing, shared budget) is untouched. Typing is throttled server-side (§4) and rate-limited (R9). Presence frames fire only on 0↔1 transitions, not per-keystroke. `message`/`receipt` frames are bounded by human send/read cadence. Read receipts are ONE watermark frame, not N. No unbounded server-side per-connection buffer is introduced; SSE writes inherit Node's socket backpressure, and the 25s heartbeat plus client reconnect detect a wedged socket.
- **Graceful degradation:** if the SSE transport is unavailable, the feature degrades to the existing REST refetch path (send still works via REST POST; the thread updates on the next manual/poll fetch). Typing/presence simply don't render — they are presentational, never required for correctness. The `chat`/SupportTicket live path is unaffected and coexists.

## 9. Synchronization points (handoff)
- **api-architect** — send/read/typing/delivery-ack REST shapes (R2,R4,R5,R8); recipient-channel resolution parity (R1).
- **auth-engineer** — `support:inbox` subscribe predicate + presence privacy (R1,R7).
- **database-architect** — none beyond consuming the frozen `serialize()` shapes (used verbatim).
- **scalability-architect** — multi-instance presence aggregate + lastSeen (R6).
- **security-hardening-expert** — shared-channel scoping + typing rate-limit (R9).
- **backend-engineer (WAVE 1)** — implements the publish points (§3) via the new `chatEvents.js`.
- **realtime-engineer (WAVE 2)** — implements `chatEvents.js` + `presenceTracker.js` + the §6 `streamController` extension + the typing throttle.
- **frontend-architect (WAVE 1)** — adds the four `addEventListener`s to `useChatStream` against this frozen frame set (§6).
