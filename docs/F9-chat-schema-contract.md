# F9 — Chat Data-Model Contract (FROZEN)

Owner: `database-architect` (WAVE 0, root blocker). Status: **FROZEN** — this is the synchronization keystone for §5.1.1 of `F9-realtime-chat-orchestration-plan.md`. `api-architect` and `realtime-engineer` MUST use these exact field names, types, and enums. Any change requires a recorded amendment here first.

Files written:
- `backend/models/Conversation.js` → `mongoose.model('Conversation')`
- `backend/models/Message.js` → `mongoose.model('Message')`
- `backend/models/ChatReport.js` → `mongoose.model('ChatReport')` *(amendment 2026-06-29)*

Locked MVP decisions honored: customer↔support only · one shared "Support" identity (`role:'support'`, `user:null`) · coexist with `SupportTicket` (never migrated/modified) · SSE-receive + REST-send · per-message `_id` in a standalone collection.

### Amendment log
- **2026-06-29** — Block/report T&S floor (resolves api §9-B). Added the standalone **`ChatReport`** collection (§3A) and the **`blocked` / `blockedAt`** flag on `Conversation` (§2). Recorded the report `reason` enum `['spam','abuse','harassment','other']` and `status` enum `['open','reviewing','actioned','dismissed']` (§1) so api §3.8 / §4.7 stop guessing. Storage decision was **standalone collection, NOT flags-on-Conversation** (owner-locked). No existing field renamed; M1–M5 indexes unchanged.

---

## 1. Enums (the canonical sets — do not redefine downstream)

| Enum | Values | Used by |
|------|--------|---------|
| message delivery `status` | `'sent'` · `'delivered'` · `'read'` | Message.status, SSE `receipt` frame |
| party `role` | `'customer'` · `'support'` | participants[].role, senderRole, receipts[].role |
| message `type` | `'text'` · `'image'` · `'file'` · `'system'` | Message.type (MVP emits `'text'` only) |
| conversation `status` | `'open'` · `'closed'` | Conversation.status |
| presence `state` (realtime only, NOT persisted) | `'online'` · `'away'` · `'offline'` | SSE `presence` frame (realtime-engineer owns) |
| report `reason` *(2026-06-29)* | `'spam'` · `'abuse'` · `'harassment'` · `'other'` | ChatReport.reason, api §3.8 `reason` |
| report `status` *(2026-06-29)* | `'open'` · `'reviewing'` · `'actioned'` · `'dismissed'` | ChatReport.status (admin review queue) |
| reported-party `reportedRole` *(2026-06-29)* | `'customer'` · `'support'` | ChatReport.reportedRole — which side is reported; matches the party `role` enum exactly (reconciled at the WAVE 0 sync gate — was briefly `'user'`) |

The shared "Support" identity = a party with `role:'support'` and `user:null`. Per-agent support later just sets `user` to the agent's `User._id`; **no field changes, no migration.**

---

## 2. Conversation document

| Field | Type | Req | Default | Notes |
|-------|------|-----|---------|-------|
| `_id` | ObjectId | auto | — | |
| `customer` | ObjectId → User | yes | — | THE ownership + primary-query scope (1:1) |
| `participants` | `[Participant]` | yes | `[]` | exactly 2 in MVP |
| `subject` | String(≤150) | no | `null` | optional label, text-searchable |
| `status` | String enum | no | `'open'` | `open` / `closed` |
| `blocked` *(2026-06-29)* | Boolean | no | `false` | admin-side T&S block; a blocked customer's send (api §3.5) → **403**. Single-doc precondition, no ChatReport join. |
| `blockedAt` *(2026-06-29)* | Date | no | `null` | when the block was applied; `null` while unblocked (audit trail) |
| `lastMessage` | `LastMessage` | no | `{}` | denormalized newest-message snapshot |
| `lastMessageAt` | Date | no | `null` | **activity sort key** — bumped ONLY on new message |
| `relatedTicket` | ObjectId → SupportTicket | no | `null` | coexist back-link; ticket untouched |
| `archivedFor` | `[ObjectId]` | no | `[]` | Phase 2 per-user archive |
| `pinnedFor` | `[ObjectId]` | no | `[]` | Phase 2 per-user pin |
| `createdAt` / `updatedAt` | Date | auto | — | `timestamps:true` |

**Participant** (subdoc, `_id:false`):

| Field | Type | Req | Default | Notes |
|-------|------|-----|---------|-------|
| `user` | ObjectId → User | no | `null` | `null` = shared Support |
| `role` | String enum | yes | — | `customer` / `support` |
| `unreadCount` | Number(≥0) | no | `0` | denormalized per-party unread |
| `lastReadMessageId` | ObjectId → Message | no | `null` | read watermark |
| `lastReadAt` | Date | no | `null` | |
| `notificationsMuted` | Boolean | no | `false` | Phase 2 |

**LastMessage** (subdoc, `_id:false`): `messageId` (ObjectId→Message), `body` (String≤5000), `type` (String), `senderRole` (enum), `senderUser` (ObjectId→User|null), `at` (Date). Server-built on every send; never client-supplied.

### Conversation.serialize(viewerUserId) → REST/SSE shape
```
{ id, customer, subject, status, blocked,
  participants: [{ role, user|null, unreadCount, lastReadMessageId|null, lastReadAt }],
  lastMessage: { id, body, type, senderRole, senderUser|null, at } | null,
  lastMessageAt, relatedTicket|null,
  unreadCount,            // the viewer's own party unread (0 if viewer not matched)
  createdAt, updatedAt }
```
Pass the customer's id for the customer list; the shared-support inbox reads the `support` participant's `unreadCount` directly. `blocked` is exposed (so the customer UI can disable the composer and the admin UI can reflect block state); `blockedAt` is internal and NOT serialized.

---

## 3. Message document

| Field | Type | Req | Default | Notes |
|-------|------|-----|---------|-------|
| `_id` | ObjectId | auto | — | per-message id + **pagination cursor** |
| `conversation` | ObjectId → Conversation | yes | — | scope of every read |
| `senderRole` | String enum | yes | — | `customer` / `support` (always set) |
| `senderUser` | ObjectId → User | no | `null` | customer id, or `null` for shared Support |
| `type` | String enum | no | `'text'` | MVP emits `text` only |
| `body` | String(≤5000) | no | `''` | trimmed |
| `status` | String enum | no | `'sent'` | rollup tick: `sent`→`delivered`→`read` |
| `deliveredAt` | Date | no | `null` | |
| `readAt` | Date | no | `null` | |
| `receipts` | `[Receipt]` | no | `[]` | per-recipient truth; ≤1 in MVP |
| `replyTo` | ObjectId → Message | no | `null` | Phase 2 quote-reply |
| `attachments` | `[Attachment]` | no | `[]` | Phase 2 |
| `reactions` | `[Reaction]` | no | `[]` | Phase 2 |
| `editedAt` | Date | no | `null` | edit marker (no history array) |
| `deletedFor` | `[ObjectId]` | no | `[]` | per-user "delete for me" (query filter, NOT serialized) |
| `deletedForEveryone` | Boolean | no | `false` | Phase 2 retract |
| `deletedAt` | Date | no | `null` | Phase 2 retract time |
| `createdAt` / `updatedAt` | Date | auto | — | `timestamps:true` |

**Receipt** (`_id:false`): `user` (ObjectId→User|null), `role` (enum, req), `at` (Date).
**Attachment** (`_id:false`, Phase 2): `url` (req), `name`, `mimeType`, `size`, `width`, `height`.
**Reaction** (`_id:false`, Phase 2): `user` (ObjectId→User|null), `role` (enum, req), `emoji` (req), `at` (Date).

### Message.serialize() → REST/SSE shape (identical in both)
```
{ id, conversation, senderRole, senderUser|null, type, body,
  status, deliveredAt, readAt,
  receipts: [{ role, user|null, at }],
  replyTo|null, attachments, reactions: [{ role, user|null, emoji, at }],
  editedAt, deletedForEveryone, createdAt, updatedAt }
```
`deletedFor` is internal and NOT exposed. This object is the exact payload of the SSE `message` frame's `data`.

---

## 3A. ChatReport document *(AMENDMENT — 2026-06-29; resolves api §9-B)*

Standalone collection (NOT flags-on-Conversation — owner-locked decision). Rationale: reports grow unbounded against a hot, frequently-rewritten Conversation doc; they have an independent lifecycle (created by the report endpoint, mutated by an admin review queue); and "review queue oldest-open first" + "reports for a conversation" are first-class indexed reads. The enforcement flag (`Conversation.blocked`) is kept separate from this audit/review record so a send-precondition is a single-document read with no join.

File: `backend/models/ChatReport.js` → `mongoose.model('ChatReport')`.

| Field | Type | Req | Default | Notes |
|-------|------|-----|---------|-------|
| `_id` | ObjectId | auto | — | |
| `conversation` | ObjectId → Conversation | yes | — | the reported thread |
| `reportedRole` | String enum | yes | — | `'customer'` / `'support'` — which side is reported; matches the party `role` enum exactly |
| `reportedUser` | ObjectId → User | no | `null` | the specific user when known; `null` for the shared-Support identity |
| `reporter` | ObjectId → User | yes | — | who filed it (the authenticated caller) |
| `reason` | String enum | yes | — | `'spam'` / `'abuse'` / `'harassment'` / `'other'` |
| `details` | String(≤2000) | no | `''` | optional free text (trimmed); cap matches api §3.8 |
| `status` | String enum | no | `'open'` | `'open'` / `'reviewing'` / `'actioned'` / `'dismissed'` (admin review lifecycle) |
| `createdAt` / `updatedAt` | Date | auto | — | `timestamps:true`; `createdAt` is the review-queue sort key |

### ChatReport.serialize() → REST/admin shape
```
{ id, conversation, reportedRole, reportedUser|null, reporter,
  reason, details, status, createdAt, updatedAt }
```
One shape, used by REST and any review/SSE frame alike (same discipline as the other three models). api §3.8 success may return `{ success:true, report: ChatReport.serialize() }`.

---

## 4. Index strategy (each index = one real query shape)

**Conversation**
| Index | Query it serves | Shape |
|-------|-----------------|-------|
| `{ customer: 1, lastMessageAt: -1 }` | customer's chat list by activity | eq → sort |
| `{ status: 1, lastMessageAt: -1 }` | shared Support agent inbox | eq → sort |
| `{ subject: 'text', 'lastMessage.body': 'text' }` | conversation search (subject / last-message text) | text |
| `{ customer: 1 }` partial `{status:'open'}` **unique** | find-or-create guard: ≤1 open conversation per customer | unique partial |

Participant search (find a customer's conversation by name) reuses the `customer` index: resolve User→id→equality. No extra index. **`blocked`/`blockedAt` get NO index** — they are read on an already-fetched, owner-scoped conversation doc (the send precondition), never as a standalone query predicate.

**Message**
| Index | Query it serves | Shape |
|-------|-----------------|-------|
| `{ conversation: 1, _id: -1 }` | paginate thread newest-first by `_id` cursor | eq → sort/range |
| `{ conversation: 1, senderRole: 1, status: 1 }` | mark other party's messages read (updateMany) + unread backstop count | eq → eq → eq |

**ChatReport** *(2026-06-29)*
| Index | Query it serves | Shape |
|-------|-----------------|-------|
| `{ status: 1, createdAt: -1 }` | admin review queue: open reports, triage order | eq → sort |
| `{ conversation: 1 }` | all reports filed against one conversation (review context) | eq |

### MVP query coverage (M1–M5) — verified 2026-06-29
| Slice | Query | Index that serves it | Path |
|-------|-------|----------------------|------|
| M1/M5 | customer conversation list, activity-sorted | `{ customer:1, lastMessageAt:-1 }` | index scan |
| M1/M5 | support inbox, status + activity-sorted | `{ status:1, lastMessageAt:-1 }` | index scan |
| M1/M5 | message history by `_id` cursor within a conversation | `{ conversation:1, _id:-1 }` | index scan |
| M2 | mark other party's messages read (`updateMany`) | `{ conversation:1, senderRole:1, status:1 }` | index scan |
| M5 | conversation text search (subject + lastMessage.body) | `{ subject:'text','lastMessage.body':'text' }` | text index |
| M3/M4 | typing / presence | — | ephemeral, not persisted (no index) |

All M1–M5 read shapes are covered by the **existing** indexes; this amendment adds none to Conversation/Message. A Message-body text index is explicitly **out of scope** (P2; MongoDB allows only one text index per collection — the Conversation text index holds that slot).

---

## 5. Decisions downstream agents MUST respect

1. **Shared Support = `role:'support'`, `user:null`.** Never invent a placeholder User. Per-agent later just fills `user`.
2. **Sort the conversation list on `lastMessageAt`, never `updatedAt`.** `updatedAt` moves on read/unread writes and would corrupt the activity order. Bump `lastMessageAt` only when a message is created.
3. **Messages are a standalone collection — never embed.** Paginate with the `_id` cursor (`_id < cursor`, `sort {_id:-1}`, `limit n`). Do not reintroduce a message cap.
4. **`status` is the 1:1 rollup; `receipts[]` is the per-recipient source of truth.** The SSE `receipt` frame (`{messageId, status}`) flips `status` + sets `deliveredAt`/`readAt`; keep them consistent in the same write.
5. **`unreadCount` is denormalized on `participants[]`.** Bump for the non-sender on send, reset to 0 on read — in the SAME document write as the message-status change where possible; these are single-document atomic updates (no transaction needed for the 1:1 case). The new-message write spans two docs (insert Message + update Conversation): do them in that order and treat the `publish()` as a post-commit hint, never a gate.
6. **One serialize() shape, used by REST and SSE alike** (mirrors `notificationModel.serialize`) to prevent field-name drift between the api-architect and realtime-engineer contracts.
7. **Coexist with `SupportTicket`** — do not read, write, or migrate it. Optional `relatedTicket` back-link only.
8. **Realtime rides the existing `user:<id>` channel + `{event,data}` envelope.** New events `message` / `receipt` / `typing` / `presence` are added to the `streamController.streamNotifications` switch alongside `chat|notification|unread`; typing and presence are ephemeral and NOT persisted by this data layer.
9. **Block is enforced on `Conversation.blocked`, reports are stored in `ChatReport`** *(2026-06-29)*. The send precondition reads `blocked` on the already-fetched conversation (no join). Setting/clearing the block is an admin-only single-document update that must also set/clear `blockedAt`. Filing a report inserts a `ChatReport` and does NOT mutate the conversation (the two actions are independent — a report does not auto-block).

---

## 6. Integrity & performance audit (gaps Mongo will not enforce)

- **Referential integrity** between Message.conversation and Conversation is app-enforced — the send controller must verify the conversation exists and the sender is a participant before insert (ownership: foreign/non-participant → 404, never leak existence, per `supportController` discipline). Same applies to `ChatReport.conversation` / `ChatReport.reporter` — the report endpoint files only against a conversation the caller owns (or, for support, any conversation), and `reporter` is the authenticated user; Mongo enforces neither.
- **Block flag consistency** *(2026-06-29)*: `blocked` and `blockedAt` must move together (set both on block, clear `blockedAt`→`null` on unblock) in a single-document update — there is no schema-level invariant tying them. Filing a `ChatReport` and blocking are deliberately decoupled (a report never auto-blocks; an admin acts on the review queue).
- **Two-document write** on send (insert Message, then update Conversation.lastMessage/lastMessageAt/unread). Not atomic across docs; order matters and the realtime publish must be post-commit. A transaction is optional and only warranted if a stricter invariant is later required.
- **Hot-document contention** on the Conversation doc (unread/lastMessage updates) is bounded at MVP scale (1:1, human cadence). Re-evaluate if a conversation ever fans out to a large agent group. The `blocked` field adds no contention — it is written only on the rare admin block action.
- **Unbounded arrays guarded:** `participants`, `receipts`, `reactions`, `deletedFor`, `archivedFor`, `pinnedFor` are all bounded by participant count (2 in MVP). `lastMessage` is a fixed scalar snapshot. The only unbounded growth — the message stream and the report stream — live in their OWN collections (`Message`, `ChatReport`), so neither approaches the 16MB ceiling. Reports are explicitly NOT an embedded `Conversation.reports[]` for exactly this reason.
- **Text index caveat:** MongoDB allows ONE text index per collection; the Conversation text index covers subject + last-message body. Search *within* messages (full Message.body) is explicitly Phase 2 and would need its own collection-level decision then. `ChatReport` has no text index (review queue is status/time-ordered, not searched).
