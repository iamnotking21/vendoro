# F9 — Chat Data-Model Contract (FROZEN)

Owner: `database-architect` (WAVE 0, root blocker). Status: **FROZEN** — this is the synchronization keystone for §5.1.1 of `F9-realtime-chat-orchestration-plan.md`. `api-architect` and `realtime-engineer` MUST use these exact field names, types, and enums. Any change requires a recorded amendment here first.

Files written:
- `backend/models/Conversation.js` → `mongoose.model('Conversation')`
- `backend/models/Message.js` → `mongoose.model('Message')`
- `backend/models/ChatReport.js` → `mongoose.model('ChatReport')` *(amendment 2026-06-29)*
- `backend/models/ChatAttachment.js` → `mongoose.model('ChatAttachment')` *(amendment 2026-06-30, P1-A)*

Locked MVP decisions honored: customer↔support only · one shared "Support" identity (`role:'support'`, `user:null`) · coexist with `SupportTicket` (never migrated/modified) · SSE-receive + REST-send · per-message `_id` in a standalone collection.

### Amendment log
- **2026-06-29** — Block/report T&S floor (resolves api §9-B). Added the standalone **`ChatReport`** collection (§3A) and the **`blocked` / `blockedAt`** flag on `Conversation` (§2). Recorded the report `reason` enum `['spam','abuse','harassment','other']` and `status` enum `['open','reviewing','actioned','dismissed']` (§1) so api §3.8 / §4.7 stop guessing. Storage decision was **standalone collection, NOT flags-on-Conversation** (owner-locked). No existing field renamed; M1–M5 indexes unchanged.
- **2026-06-29 (P1-A)** — *(SUPERSEDED by 2026-06-30 below.)* First-cut attachment activation: a single-collection subdoc-with-`_id` on `Message.attachments[]` plus a `{ 'attachments._id': 1 }` resolver index. Superseded after the api §P1-A sync gate revealed the upload flow is **two-phase** (upload returns an id; a later send binds it) — an attachment must exist and be authz-checkable on its own download BEFORE any message references it, which an embedded-only subdoc cannot represent.
- **2026-06-30 (P1-A, reconciled with api §P1-A)** — Attachment activation, final two-collection design. Added the standalone **`ChatAttachment`** collection (§3C) = backing-store + upload/authz record (uploader, `storageKey`, bind-state); `Message.attachments[]` is now the **embedded immutable PUBLIC SNAPSHOT** (§3B) captured at send time, so history reads stay join-free. The public `id` = `ChatAttachment._id` (also the serve `:id`); `url = /api/v1/chat/attachments/<id>`. **Storage = GridFS (owner-confirmed), self-hosted, no SaaS** — `storageKey` is the GridFS file id (internal, never serialized). Dropped the obsolete `{ 'attachments._id': 1 }` Message index (download resolves the standalone record by `_id`); added a `{ boundAt:1, createdAt:1 }` GC index on `ChatAttachment`. `Message.type` enum unchanged (`image`/`file` pre-provisioned). No existing message migrated (`attachments` was always `[]`). Reconciles byte-for-byte with api §P1-A.0/§P1-A.2/§P1-A.3.

---

## 1. Enums (the canonical sets — do not redefine downstream)

| Enum | Values | Used by |
|------|--------|---------|
| message delivery `status` | `'sent'` · `'delivered'` · `'read'` | Message.status, SSE `receipt` frame |
| party `role` | `'customer'` · `'support'` | participants[].role, senderRole, receipts[].role |
| message `type` | `'text'` · `'image'` · `'file'` · `'system'` | Message.type (MVP emits `'text'` only; `'image'`/`'file'` activated P1-A) |
| conversation `status` | `'open'` · `'closed'` | Conversation.status |
| presence `state` (realtime only, NOT persisted) | `'online'` · `'away'` · `'offline'` | SSE `presence` frame (realtime-engineer owns) |
| report `reason` *(2026-06-29)* | `'spam'` · `'abuse'` · `'harassment'` · `'other'` | ChatReport.reason, api §3.8 `reason` |
| report `status` *(2026-06-29)* | `'open'` · `'reviewing'` · `'actioned'` · `'dismissed'` | ChatReport.status (admin review queue) |
| reported-party `reportedRole` *(2026-06-29)* | `'customer'` · `'support'` | ChatReport.reportedRole — which side is reported; matches the party `role` enum exactly (reconciled at the WAVE 0 sync gate — was briefly `'user'`) |
| attachment `type` *(2026-06-30 P1-A)* | `'image'` · `'file'` | ChatAttachment.type, Message.attachments[].type; mirrors the `'image'`/`'file'` of Message.type |
| uploader `role` *(2026-06-30 P1-A)* | `'customer'` · `'support'` | ChatAttachment.uploaderRole — matches the party `role` enum exactly; drives the send-time bind check (api §P1-A.3) |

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

**LastMessage** (subdoc, `_id:false`): `messageId` (ObjectId→Message), `body` (String≤5000), `type` (String), `senderRole` (enum), `senderUser` (ObjectId→User|null), `at` (Date). Server-built on every send; never client-supplied. *(P1-A note: for an attachment-only message `body` is `''` and `type` is `'image'`/`'file'` — the list UI renders a "Photo"/"Attachment" affordance from `type`. No new field needed.)*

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
| `type` | String enum | no | `'text'` | MVP emits `text`; `image`/`file` activated P1-A (server-DERIVED at send, api §P1-A.3) |
| `body` | String(≤5000) | no | `''` | trimmed; MAY be `''` on an attachment-only message (P1-A) |
| `status` | String enum | no | `'sent'` | rollup tick: `sent`→`delivered`→`read` |
| `deliveredAt` | Date | no | `null` | |
| `readAt` | Date | no | `null` | |
| `receipts` | `[Receipt]` | no | `[]` | per-recipient truth; ≤1 in MVP |
| `replyTo` | ObjectId → Message | no | `null` | Phase 2 quote-reply |
| `attachments` | `[AttachmentSnapshot]` | no | `[]` | **ACTIVATED P1-A** — embedded public snapshots (§3B); ≤ `MAX_ATTACHMENTS` |
| `reactions` | `[Reaction]` | no | `[]` | Phase 2 |
| `editedAt` | Date | no | `null` | edit marker (no history array) |
| `deletedFor` | `[ObjectId]` | no | `[]` | per-user "delete for me" (query filter, NOT serialized) |
| `deletedForEveryone` | Boolean | no | `false` | Phase 2 retract |
| `deletedAt` | Date | no | `null` | Phase 2 retract time |
| `createdAt` / `updatedAt` | Date | auto | — | `timestamps:true` |

**Receipt** (`_id:false`): `user` (ObjectId→User|null), `role` (enum, req), `at` (Date).
**AttachmentSnapshot** (`_id:false`, embedded — see §3B): denormalized display snapshot of a `ChatAttachment`. (The reserved MVP placeholder `{url,name,mimeType,size,width,height}` is superseded.)
**Reaction** (`_id:false`, Phase 2): `user` (ObjectId→User|null), `role` (enum, req), `emoji` (req), `at` (Date).

### Message.serialize() → REST/SSE shape (identical in both)
```
{ id, conversation, senderRole, senderUser|null, type, body,
  status, deliveredAt, readAt,
  receipts: [{ role, user|null, at }],
  replyTo|null,
  attachments: [{ id, type, url, filename, mimeType, size, width|null, height|null }],   // §3B
  reactions: [{ role, user|null, emoji, at }],
  editedAt, deletedForEveryone, createdAt, updatedAt }
```
`deletedFor` is internal and NOT exposed. This object is the exact payload of the SSE `message` frame's `data`. *(P1-A: `attachments[]` serializes identically in REST and SSE — same `serialize()` call site, no per-transport branching. Each element's `id`/`url` are derived from the embedded `attachment` ref; see §3B.)*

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
One shape, used by REST and any review/SSE frame alike (same discipline as the other models). api §3.8 success may return `{ success:true, report: ChatReport.serialize() }`.

---

## 3B. Message.attachments[] — embedded public snapshot *(AMENDMENT — 2026-06-30 P1-A)*

Activates `Message.attachments[]` as the **read-optimization half** of a two-collection attachment design (the other half is the standalone `ChatAttachment` record, §3C). **No message is migrated** — `attachments` was always `[]` in MVP.

### Why two collections (the two-phase upload flow forces it)
The api upload flow (api §P1-A.1 → §P1-A.3) is **two-phase**: `POST /chat/attachments` uploads the bytes and returns an attachment `id`, THEN a later `POST .../messages` sends a message referencing that id. So an attachment must **exist and be authz-checkable on its own** `GET /chat/attachments/:id` download **before any message references it**. An embedded-only `Message.attachments[]` cannot represent a just-uploaded, not-yet-sent attachment (no message exists), nor hold the uploader/bind-state the download IDOR check needs. Therefore:
- **`ChatAttachment` (§3C, standalone)** = the backing-store + authz record (uploader, `storageKey`, bind-state). Created at upload time, `boundAt:null`.
- **`Message.attachments[]` (here, embedded)** = the immutable **public snapshot** captured at send time, so message-history reads stay **join-free** on the hot `{ conversation, _id }` pagination path (no per-message populate of `ChatAttachment`).

This mirrors the `ChatReport` precedent (§3A): the unbounded/independent-lifecycle entity is its own collection; the message carries only the denormalized snapshot it needs to render.

### AttachmentSnapshot subdoc (`_id:false`) — STORED fields

| Field | Type | Req | Default | Notes |
|-------|------|-----|---------|-------|
| `attachment` | ObjectId → ChatAttachment | yes | — | the canonical link; **this IS the public `id`** and the serve `:id`. The snapshot has no `_id` of its own (`_id:false`) |
| `type` | String enum | yes | — | `'image'` / `'file'` (denormalized from ChatAttachment) |
| `filename` | String(≤255) | yes | — | trimmed; display + download `Content-Disposition` |
| `mimeType` | String | yes | — | server-validated type (denormalized) |
| `size` | Number(≥0) | yes | — | bytes (denormalized) |
| `width` | Number | no | `null` | px — images only; `null` for files |
| `height` | Number | no | `null` | px — images only; `null` for files |

`storageKey`, the uploader fields, and the bind-state are **NEVER** duplicated here — they live only on `ChatAttachment`. `url` is **not stored**; it is derived in `serialize()` from `attachment`.

### Serialized Attachment shape (the P1-A sync contract — REST ≡ SSE, byte-identical, == api §P1-A.0)
```
{ id, type: 'image'|'file', url, filename, mimeType, size, width|null, height|null }
```
- `id = attachment.toString()` · `url = \`/api/v1/chat/attachments/${id}\`` (same-origin, storage-agnostic).
- This is identical to `ChatAttachment.serialize()` (§3C), so the upload 201 body and the snapshot embedded in a message are byte-identical. **One serialize shape, used everywhere** (the same discipline as `Message.serialize()`).

### Caps (NUMBERS owned by api §P1-A; schema is a backstop)
- **Attachments per message:** schema backstop `MAX_ATTACHMENTS = 10` (Mongoose array validator in `Message.js`) — matches api §P1-A.3 `maxItems:10`. Bounds the array well below 16MB (snapshots are ~150 bytes each, no bytes).
- **Per-file size / MIME allow-list:** enforced at upload (api §P1-A.5: image ≤10MB, file ≤25MB; magic-byte-sniffed allowlist; SVG/html/exe excluded), NOT in this schema (`size`/`mimeType` are recorded only).

---

## 3C. ChatAttachment document *(AMENDMENT — 2026-06-30 P1-A; database-architect owns)*

Standalone collection = the attachment **backing-store + upload/authz record**. File: `backend/models/ChatAttachment.js` → `mongoose.model('ChatAttachment')`.

**Storage = GridFS (owner-confirmed), self-hosted, no SaaS.** Bytes are NOT stored on this document — only metadata + an opaque `storageKey` (the GridFS file `_id`, hex string). `storageKey` is `String` to stay storage-agnostic (a future disk/cloud adapter sets the same field) and parallels the repo's existing `public_id` convention (User.avatar / Product.images). The existing `config/cloudinary.js` avatar path is untouched and explicitly NOT reused for chat (api §P1-A locked: self-hosted binary, `express-fileupload` `req.files.file`, internal store behind the same-origin url).

| Field | Type | Req | Default | Notes |
|-------|------|-----|---------|-------|
| `_id` | ObjectId | auto | — | **the public `id`** + the serve `:id` |
| `uploaderUser` | ObjectId → User | yes | — | uploader's id — authz for the unbound-preview window (api §P1-A.6.4 rule 1). INTERNAL |
| `uploaderRole` | String enum | yes | — | `'customer'` / `'support'` — drives the send-time bind check (api §P1-A.3 #5). INTERNAL |
| `type` | String enum | yes | — | `'image'` / `'file'` (derived from the validated mimeType) |
| `storageKey` | String | yes | — | GridFS file `_id` (hex). **INTERNAL — never serialized** |
| `mimeType` | String | yes | — | server-validated (magic-byte sniffed), from the api §P1-A.5 allowlist |
| `filename` | String(≤255) | yes | — | sanitized basename; display + download |
| `size` | Number(≥0) | yes | — | bytes |
| `width` | Number | no | `null` | px — images only; `null` for files |
| `height` | Number | no | `null` | px — images only; `null` for files |
| `conversation` | ObjectId → Conversation | no | `null` | **bind-state** — `null` until a send binds it; the download authz anchor (§P1-A.6.4 rules 2&3) |
| `message` | ObjectId → Message | no | `null` | **bind-state** — `null` until bound; set on send |
| `boundAt` | Date | no | `null` | **bind-state** — `null` until bound; the replay/reuse guard (a bound attachment cannot be re-attached) |
| `createdAt` / `updatedAt` | Date | auto | — | `timestamps:true`; `createdAt` is the orphan-sweep sort key |

### ChatAttachment.serialize() → public shape (== §3B == api §P1-A.0)
```
{ id, type, url, filename, mimeType, size, width|null, height|null }
```
`url = /api/v1/chat/attachments/<_id>`. `storageKey`, the uploader fields, and the bind-state are **internal and never serialized**. Returned by the upload 201 (`{ success:true, attachment: serialize() }`) and re-embedded verbatim into `Message.attachments[]` at send.

### Bind lifecycle (the state machine)
```
UPLOAD   POST /chat/attachments (multipart file)
         → bytes → GridFS (get storageKey)               [bytes-first]
         → insert ChatAttachment { uploaderUser, uploaderRole, type, storageKey,
             mimeType, filename, size, width|null, height|null,
             conversation:null, message:null, boundAt:null }   ← UNBOUND
         → 201 { attachment: serialize() }
   (download in this window: visible ONLY to uploaderUser — api §P1-A.6.4 rule 1)

SEND     POST .../messages { body?, attachments:[id...] }
         → bind check (api §P1-A.3 #5): each id must EXIST, be owned by the sender
             (uploaderUser===caller for customer / uploaderRole==='support' for admin),
             and be UNBOUND (boundAt===null)  → else 400 (generic, no-leak)
         → derive message.type (all-image→'image', else 'file')
         → insert Message with attachments:[...serialize() snapshots]
         → set each ChatAttachment { conversation, message, boundAt:now }   ← BOUND
         → Conversation lastMessage/lastMessageAt/unread update
   (download once BOUND: owning customer + any admin — rules 2 & 3)

GC       unbound rows past a TTL (never sent) are orphan-swept:
         deleteMany({ boundAt:null, createdAt:{ $lt: cutoff } }) + remove their GridFS
         bytes. (Scheduling is out of P1-A scope — housekeeping job, Phase 2.)
```

### Write order & integrity (app-enforced — Mongo will not)
- **Bytes-first** on upload (GridFS write → then the ChatAttachment insert) so a record never points at missing bytes; a failed insert leaves orphaned bytes (harmless, GC-swept).
- **Bind is part of the send write** (api §P1-A.3 #7): insert Message (snapshots) → set `conversation`/`message`/`boundAt` on each ChatAttachment → then the Conversation update. Cross-document, NOT a transaction (same posture as the existing two-doc send); the realtime publish stays post-commit. Re-binding is prevented by the `boundAt===null` precondition in the bind check.
- **Delete cascade** (Phase 2 delete-for-everyone / hard delete) must remove the GridFS bytes for each bound attachment — Mongo does not cascade. Best-effort, post-commit.
- **Download authz is mandatory** (api §P1-A.6.4): resolve `ChatAttachment` by `_id` (404/no-leak on miss), then allow IFF uploader (rule 1) OR bound-conversation owning customer (rule 2, ownership re-checked in-query) OR admin on a bound conversation (rule 3); else **404** (no-existence-leak — an id-iterating attacker cannot distinguish "exists but not yours" from "not found"). The storage shape makes this possible: `uploaderUser` covers the pre-send window, `conversation` is the post-bind anchor.

---

## 4. Index strategy (each index = one real query shape)

**Conversation**
| Index | Query it serves | Shape |
|-------|-----------------|-------|
| `{ customer: 1, lastMessageAt: -1 }` | customer's chat list by activity | eq → sort |
| `{ status: 1, lastMessageAt: -1 }` | shared Support agent inbox | eq → sort |
| `{ subject: 'text', 'lastMessage.body': 'text' }` | conversation search (subject / last-message text) | text |
| `{ customer: 1 }` partial `{status:'open'}` **unique** | find-or-create guard: ≤1 open conversation per customer | unique partial |

Participant search reuses the `customer` index. **`blocked`/`blockedAt` get NO index** — read on an already-fetched, owner-scoped conversation doc, never as a standalone predicate.

**Message**
| Index | Query it serves | Shape |
|-------|-----------------|-------|
| `{ conversation: 1, _id: -1 }` | paginate thread newest-first by `_id` cursor | eq → sort/range |
| `{ conversation: 1, senderRole: 1, status: 1 }` | mark other party's messages read (updateMany) + unread backstop count | eq → eq → eq |

*P1-A: NO `attachments[]` index on Message.* The download endpoint resolves the standalone `ChatAttachment` by its `_id` (default index); it never scans Message by an embedded attachment id. (The earlier `{ 'attachments._id': 1 }` proposal is dropped — superseded by the two-collection design.)

**ChatReport** *(2026-06-29)*
| Index | Query it serves | Shape |
|-------|-----------------|-------|
| `{ status: 1, createdAt: -1 }` | admin review queue: open reports, triage order | eq → sort |
| `{ conversation: 1 }` | all reports filed against one conversation (review context) | eq |

**ChatAttachment** *(2026-06-30 P1-A)*
| Index | Query it serves | Shape |
|-------|-----------------|-------|
| *(default `_id`)* | download resolve + send-time bind check — both `findById(:id)` | eq |
| `{ boundAt: 1, createdAt: 1 }` | orphan GC sweep of never-bound uploads: `deleteMany({ boundAt:null, createdAt:{ $lt: cutoff } })` | eq → range |

### MVP query coverage (M1–M5) — verified 2026-06-29
| Slice | Query | Index that serves it | Path |
|-------|-------|----------------------|------|
| M1/M5 | customer conversation list, activity-sorted | `{ customer:1, lastMessageAt:-1 }` | index scan |
| M1/M5 | support inbox, status + activity-sorted | `{ status:1, lastMessageAt:-1 }` | index scan |
| M1/M5 | message history by `_id` cursor within a conversation | `{ conversation:1, _id:-1 }` | index scan |
| M2 | mark other party's messages read (`updateMany`) | `{ conversation:1, senderRole:1, status:1 }` | index scan |
| M5 | conversation text search (subject + lastMessage.body) | `{ subject:'text','lastMessage.body':'text' }` | text index |
| M3/M4 | typing / presence | — | ephemeral, not persisted (no index) |
| P1-A | download / bind-check one attachment by id | `ChatAttachment._id` (default) | index scan |
| P1-A | orphan-sweep unbound uploads | `ChatAttachment { boundAt:1, createdAt:1 }` | index scan |

All M1–M5 read shapes are covered by the **existing** Conversation/Message indexes; the P1-A amendment adds **no** index to Message (the obsolete `attachments._id` proposal is dropped) and one composite GC index to the new `ChatAttachment` collection. A Message-body text index remains **out of scope** (P2; one text index per collection — the Conversation text index holds that slot).

---

## 5. Decisions downstream agents MUST respect

1. **Shared Support = `role:'support'`, `user:null`.** Never invent a placeholder User. Per-agent later just fills `user`.
2. **Sort the conversation list on `lastMessageAt`, never `updatedAt`.** Bump `lastMessageAt` only when a message is created.
3. **Messages are a standalone collection — never embed.** Paginate with the `_id` cursor (`_id < cursor`, `sort {_id:-1}`, `limit n`). Do not reintroduce a message cap.
4. **`status` is the 1:1 rollup; `receipts[]` is the per-recipient source of truth.** The SSE `receipt` frame flips `status` + sets `deliveredAt`/`readAt`; keep them consistent in the same write.
5. **`unreadCount` is denormalized on `participants[]`.** Bump for the non-sender on send, reset to 0 on read — single-document atomic updates (no transaction for the 1:1 case). The new-message write spans two docs (insert Message + update Conversation): do them in that order; `publish()` is a post-commit hint, never a gate.
6. **One serialize() shape, used by REST and SSE alike** (mirrors `notificationModel.serialize`). *(P1-A: the attachment public shape is identical across `ChatAttachment.serialize()`, `Message.serialize().attachments[]`, and the upload 201 — `storageKey`/uploader/bind-state stay internal.)*
7. **Coexist with `SupportTicket`** — do not read, write, or migrate it. Optional `relatedTicket` back-link only.
8. **Realtime rides the existing `user:<id>` channel + `{event,data}` envelope.** A message carrying attachments publishes the SAME `message` frame (one `Message.serialize()`); no new SSE event.
9. **Block is enforced on `Conversation.blocked`, reports are stored in `ChatReport`** *(2026-06-29)*. Send precondition reads `blocked` on the already-fetched conversation (no join). Block/unblock is an admin single-document update that also sets/clears `blockedAt`. Filing a report inserts a `ChatReport` and does NOT mutate the conversation (no auto-block).
10. **Attachments are TWO collections** *(2026-06-30 P1-A)*. `ChatAttachment` (standalone) holds bytes-handle + uploader + bind-state and answers the download IDOR check; `Message.attachments[]` embeds the immutable public **snapshot** for join-free history reads. The public `id` = `ChatAttachment._id`; `url` is the same-origin `/api/v1/chat/attachments/:id` derived from it. `storageKey` (GridFS file id) is internal and never serialized. Honor the bind lifecycle (§3C): upload→unbound, send→bound (`boundAt` is the replay guard), unbound orphans GC-swept. Bytes-first write order; download authz per api §P1-A.6.4. Swapping the backing store (GridFS↔disk↔cloud) must not change any `serialize()` or the client contract.

---

## 6. Integrity & performance audit (gaps Mongo will not enforce)

- **Referential integrity** between Message.conversation and Conversation is app-enforced — the send controller verifies the conversation exists and the sender is a participant before insert (foreign/non-participant → 404, never leak existence, per `supportController`). Same for `ChatReport.conversation`/`reporter`. **P1-A:** `ChatAttachment.conversation`/`message` are set only by the send bind step against an owner-verified conversation; the download endpoint re-checks conversation ownership in-query (does NOT trust the stored `conversation` alone) — api §P1-A.6.4.
- **Block flag consistency** *(2026-06-29)*: `blocked` and `blockedAt` move together in a single-document update. Reports and blocks are decoupled (a report never auto-blocks).
- **Attachment ↔ bytes consistency** *(2026-06-30 P1-A)*: the `ChatAttachment` record (`storageKey`) and the GridFS bytes are different collections with no cross-store transaction. Write **bytes-first** so a record never points at missing bytes; orphaned bytes (upload failed after the GridFS write, or a never-bound upload) are harmless and GC-swept (`{ boundAt:null }`). Delete must cascade to GridFS app-side.
- **Bind replay/IDOR** *(2026-06-30 P1-A)*: an attachment is bound to exactly one message — the send bind check requires `boundAt===null` + sender ownership, so a sender cannot attach another user's id or replay a bound id. Mongo enforces neither; it is the controller's precondition (api §P1-A.3 #5). The download IDOR gate (api §P1-A.6.4) is the other half: unbound attachments are visible only to their uploader; bound ones only to the owning customer + admins; all misses → 404 (no-leak).
- **Two-/three-document write** on an attachment send (insert Message → bind each ChatAttachment → update Conversation). Not atomic; order matters; the realtime publish is post-commit. A transaction is optional, warranted only if a stricter invariant is later required.
- **Hot-document contention** on the Conversation doc is bounded at MVP scale (1:1, human cadence). **P1-A:** attachments add NO Conversation contention (snapshots live on Message; bind writes hit the ChatAttachment rows) and only ~150 bytes/attachment to the Message doc (snapshot metadata — bytes are in GridFS), so the 16MB ceiling and the hot pagination read are unaffected.
- **Unbounded arrays guarded:** `participants`, `receipts`, `reactions`, `deletedFor`, `archivedFor`, `pinnedFor` are bounded by participant count (2 in MVP). `attachments` is bounded by `MAX_ATTACHMENTS` (10) and holds snapshot metadata only. The unbounded streams — messages, reports, AND attachment records/bytes — live in their OWN collections (`Message`, `ChatReport`, `ChatAttachment` + GridFS `fs.chunks`), never inline, so none approaches the 16MB ceiling.
- **Text index caveat:** one text index per collection; the Conversation text index covers subject + last-message body. Message-body search is Phase 2. `ChatReport`/`ChatAttachment` have no text index.

## 7. Phase-2 activations (2026-06-30 — P1-B/C/D, additive, no migration)

- **P1-C quote-reply:** `Message.replyTo` (already reserved) is now WRITTEN, paired with a new
  denormalized `Message.replyPreview` subdoc (`{ senderRole, type, body≤200 }`, `_id:false`,
  null when not a reply). `serialize()` emits both. The controller enforces same-conversation
  membership at send time (cross-conversation `replyTo` → 400). The preview is the display half
  (renders the quoted line join-free); `replyTo` is the canonical ref. No index needed.
- **P1-D conversation management:** `Conversation.pinnedFor[]` / `archivedFor[]` (reserved) are now
  WRITTEN, plus a new `Conversation.deletedFor[]` (mirrors `Message.deletedFor[]`). All three are
  per-user id arrays bounded by participant count. `participant.notificationsMuted` (reserved) is
  now WRITTEN. `serialize(viewer)` adds `pinned`/`archived`/`muted` booleans (false for the
  shared-support `viewer=null`). Writes are POSITIONAL/atomic (`$addToSet`/`$pull`/`$set`), never a
  full-doc save — same lost-update discipline as the M2 counter fix. **delete-for-me is SOFT only**
  (audit retention) — the list query excludes `deletedFor∋viewer`; the row is never removed.
- **M2 atomic counters:** the post-send unread bump + `lastMessage`/`lastMessageAt` snapshot and the
  mark-read watermark reset are now POSITIONAL atomic updates (`$inc`/`$set` on the matched
  participant), replacing the read-modify-write `conversation.save()` — closing the lost-update
  window under concurrent send/read.
- **P1-B offline notify:** no schema change. Reads `participant.notificationsMuted` (P1-D) + ephemeral
  presence to gate a best-effort, post-commit email.
- **P2-B reactions:** `Message.reactions[]` (reserved) is now WRITTEN — one entry per party
  (`{ role, user|null, emoji, at }`), bounded by participant count. Toggle via atomic `$pull`/`$push`
  on the matched party element (no whole-doc save), so the two parties never clobber each other.
  A new `message_update` realtime frame carries the re-serialized message (in-place, no list bump) —
  the reusable channel for the rest of P2-B (edit / delete-for-everyone, with audit retention).
- **P2-B edit:** `Message.editedAt` (reserved) is now WRITTEN (atomic `$set` of `body`+`editedAt`).
  Audit guardrail = a bounded EDIT WINDOW (`CHAT_EDIT_WINDOW_MIN`, default 15 min) rather than an
  unbounded edit-history array (consistent with the schema's "only the marker timestamp" design).
- **P2-B delete-for-everyone:** `Message.deletedForEveryone`+`deletedAt` (reserved) now WRITTEN as a
  TOMBSTONE — the row + original `body`/`attachments`/`reactions` are RETAINED for compliance/audit
  (never purged); `serialize()` masks them. New `lastMessage.deleted` flag on the Conversation
  snapshot tombstones the list preview when the retracted message was the last one.
- **P2-A search:** new `Message` text index `{ body: 'text' }` (the one text index per collection,
  complementing the Conversation subject/last-message text index). In-conversation `$text` search,
  excluding deleted-for-me and retracted messages.
- **P2-C forward:** new `Message.forwarded` flag (serialized). A forward copies `body` + attachment
  SNAPSHOTS into the target as a new message; the `ChatAttachment` stays bound to its ORIGINAL message
  (same-customer guard means the serve IDOR gate still authorizes the forwarded view).
- **P2-D video:** attachment `type` enum gains `'video'` on `ChatAttachment`, the `Message.attachments[]`
  snapshot, and `Message.type` (message-level). Validation adds mp4/webm magic-byte detection + a 50 MB
  video class cap; the route parser ceiling is the largest class cap. Served inline. No new index.
- **P3 voice/audio:** attachment `type` enum gains `'audio'` (same three places). Validation adds
  ogg/mp3 magic bytes + EBML-with-`audio/webm`-declared → audio; 25 MB audio class cap. Served inline.
- **Multi-instance presence (heartbeat-TTL):** `presenceTracker` tracks each open stream as a connection
  with a freshness timestamp in a SHARED Redis sorted set (`presence:user:<id>`, `presence:support:agents`;
  member=connId, score=last-heartbeat) when `REDIS_URL` is set; refreshed ~20s, TTL ~60s, pruned on read.
  Crash-safe (a dead instance's connections expire). In-memory fallback otherwise. Presence stays EPHEMERAL
  — schema unchanged.
- **Link preview (P3):** no schema change. `GET /chat/link-preview` is a stateless, SSRF-guarded server
  fetch with an in-process TTL cache; nothing persisted.
