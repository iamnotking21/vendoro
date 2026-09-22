# F9 P1-A Attachments — Security Audit (upload / serve surface)

Auditor: `security-hardening-expert`. Date: 2026-06-30. Scope: adversarial review of the
P1-A attachment upload + serve + bind pipeline against a **malicious authenticated user**
(and, where the parser is global, an unauthenticated one). REVIEW-ONLY — no feature code
was rewritten.

Files reviewed: `backend/config/chatAttachmentStore.js`, `backend/utils/chatAttachmentValidation.js`,
`backend/controllers/chatController.js`, `backend/routes/chatRoute.js`,
`backend/models/ChatAttachment.js`, `backend/middlewares/rateLimit.js`, `backend/app.js`.
Frozen intent: `docs/F9-chat-api-contract.md` §P1-A, `docs/F9-chat-schema-contract.md` §3B/§3C.

## Verdict: **FIX-THEN-SHIP**

The authz core of this slice is genuinely strong — the IDOR download gate (3-rule, 404-no-leak,
in-query ownership re-fetch), the send-time bind/replay check (atomic `boundAt:null` filter),
the magic-byte MIME sniff (SVG/HTML/script rejected, stored type is the sniffed type), filename
sanitization, and the serve headers (`nosniff` + forced disposition) all **PASS** and close the
stored-XSS / content-sniff / IDOR vectors the contract called out.

**One HIGH must be fixed before ship:** the multipart parser (`express-fileupload`) is mounted
globally with **no size limit**, so an attacker buffers an unbounded request body into process
memory *before* any auth or rate limiter runs — a trivial, unauthenticated memory-exhaustion DoS.
One MEDIUM (unbounded unbound-attachment storage growth; GC sweep never scheduled) should be fixed
or explicitly accepted. Lows/infos are optional hardening.

---

## Findings

| # | Severity | File:line | Issue | Fix |
|---|----------|-----------|-------|-----|
| F1 | **HIGH** | `backend/app.js:24` (+ ordering vs `:27`) | `app.use(fileUpload())` has **no `limits.fileSize`** and is mounted globally, before `globalLimiter` (l.27) and before any route auth. `express-fileupload` defaults to buffering the **entire** body into RAM (`req.files.file.data`). The size cap (`enforceSizeCap`, `chatAttachmentValidation.js:155`) runs only *after* the full buffer exists, and the route-level `chatUploadLimiter` runs *after* the global parser. So a single unauthenticated `POST` (multipart) of an N-GB body to **any** `/api/v1` route is fully buffered into memory before a 413/429/401 can fire. Concurrent requests → OOM. The limiter cannot bound it. | Bound the parser AND scope it. Pass `limits:{ fileSize: FILE_MAX_BYTES }, abortOnLimit:true, responseOnLimit, useTempFiles:false`. Prefer mounting `fileUpload({...})` **only on the two upload routes**, *after* `isAuthenticatedUser` + `chatUploadLimiter`, so unauth/throttled requests never buffer. Then in `handleUpload` reject `file.truncated === true` → **413** (`abortOnLimit` truncates rather than throwing). Keep the existing post-parse `enforceSizeCap` for the per-class 10 MB image vs 25 MB file split. |
| F2 | MEDIUM | `backend/models/ChatAttachment.js:94`; `chatController.js:917-924` | Unbound attachments (`boundAt:null`) accumulate forever. The orphan-GC sweep (`deleteMany({boundAt:null, createdAt:{$lt:cutoff}})`) is *specified* and indexed but **never scheduled/implemented** (explicit TODO). A malicious user uploads up to 20/min × ≤25 MB and never sends → ~500 MB/min/IP of GridFS bytes that are never reclaimed → disk-exhaustion DoS. | Schedule the sweep (a `setInterval`/cron job) with a short unbound TTL (e.g. 1–2 h), deleting both the `ChatAttachment` rows and their GridFS bytes via `store.remove(storageKey)`. Until then, this is an accepted-risk that should be recorded, not silently shipped. Optionally cap concurrent unbound uploads per user. |
| F3 | LOW | `backend/controllers/chatController.js:586-644` (route `chatRoute.js:69-70`) | Serve endpoint has **no per-action limiter** — only the global 600/15min. A user holding one valid bound id can hotlink-storm the stream (each hit = `findById` + possible `Conversation.findOne` + GridFS read). | Optional `chatServeLimiter` via `makeLimiter` (the contract leaves this open for P1.3). Global limiter is an adequate floor for MVP; low priority. |
| F4 | LOW | `backend/controllers/chatController.js:234-256` + `186-192` | Bind TOCTOU: `resolveSendPayload` checks `boundAt===null` via `findById`, then `bindAttachments` does the atomic `updateMany({boundAt:null})`. Two concurrent sends of the **same** id both pass the check and both embed the snapshot; only one `updateMany` wins. Result: the same attachment snapshot appears in two messages (the loser binds zero). **Not** an IDOR/cross-user issue — confined to the sender's own id within their own conversation, and serve-authz still resolves correctly. Cosmetic/integrity only. | Acceptable as-is (contract acknowledges "binds at most once"). If strictness is wanted later, move the bind into the same step and treat a zero-match `updateMany` as a 400. |
| F5 | INFO | `backend/utils/chatAttachmentValidation.js:177-199`; `package.json` | `image-size` is **not installed**, so `probeDimensions` always returns `{width:null,height:null}`. Upside: no image-decode CPU/ReDoS surface at all. Downside: `width/height` are always `null` (client can't reserve layout / CLS hint is absent), diverging from the §P1-A.0 intent. | If dimensions are wanted, add `image-size` (header-only parser; keep the existing try/catch + 8 KB slice posture). Otherwise document that dimensions are intentionally null. No security action required. |
| F6 | INFO | `backend/utils/chatAttachmentValidation.js:139-148` | A malicious HTML *fragment* with no `<html>/<svg>/<script>/<?xml>/<!doctype>` token (e.g. `<img src=x onerror=...>`) passes `looksLikeMarkup`, is `isProbablyText`, and is accepted **iff** declared `text/plain`/`text/csv`. This is **safe in practice**: it is `type:'file'` → served `Content-Disposition: attachment` (forced download) + `X-Content-Type-Options: nosniff` + `Content-Type: text/plain`, so it is never rendered inline as HTML. | No change required. Mitigation already in place (forced-download + nosniff for all non-image types). Noted so reviewers don't "fix" the markup detector into rejecting benign text. |

---

## Verification per audit question

**1. Content-type confusion / polyglot — PASS.**
Validation is by magic-byte sniff of the actual bytes (`validateUpload`, `chatAttachmentValidation.js:112`); the stored `mimeType` is the **sniffed** value, never the client header (images are fully byte-determined; zip/OLE subtype is taken from the declared header *only* if itself allowlisted, else `application/zip`/415). SVG/HTML/XHTML/JS carry no binary signature, fall to `looksLikeMarkup` (l.76) and are **415** — the stored-XSS vector is closed. A PNG-polyglot (valid PNG header + embedded HTML/script) is stored as `image/png` and served inline, but inline `image/png` + `nosniff` is not script-executable in any browser, so it is harmless. Zip bombs / OOXML macros: the server **never decompresses or opens** uploaded bytes (only stores them in GridFS and force-downloads them), so there is no decompression or macro-execution surface server-side. Empty/short buffers are handled (l.653 zero-byte → 400; `startsWith` guards short reads).

**2. Serve-endpoint XSS / drive-by — PASS.**
`X-Content-Type-Options: nosniff` is set unconditionally (`chatController.js:622`). `Content-Type` is the stored validated `mimeType` only (l.623). `Content-Disposition` is `inline` **only** for `type:'image'` and `attachment; filename="…"` for `type:'file'` (l.626-631). Because every renderable-as-markup type is 415'd at upload, the only content-types ever served inline are `image/{png,jpeg,gif,webp}` — none execute script. No path gets HTML/JS served with a renderable content-type. Filename in the header is sanitized (no CR/LF/quote → no header injection).

**3. IDOR on download — PASS.** (highest-risk surface)
`serveAttachment` (l.586): invalid ObjectId → 404, not found → 404. The 3-rule gate (l.602-618): (1) `uploaderUser === viewer` (unbound preview); (2) bound **and** `req.user.role==='admin'`; (3) bound **and** `Conversation.findOne({_id: attachment.conversation, customer: req.user._id})` — ownership **re-fetched in-query**, never trusting the stored `conversation` field. Every deny path returns **404** (no 403, no existence leak). Verified: user A id-guessing user B's bound attachment → rule 3 query returns null → 404; unbound attachment → only rule 1 (uploader) reaches it, admins included are excluded until bind → correct; cross-customer read → 404.

**4. Bind-check integrity — PASS.**
`resolveSendPayload` (l.234-250): each id must be a string + valid ObjectId, must exist, must be owned by the sender (customer → `uploaderUser===req.user`; admin → `uploaderRole==='support'`), and must be **unbound** (`boundAt!==null` → 400). All failures collapse to one generic `"One or more attachments are invalid"` 400 (no-leak). `bindAttachments` (l.186) is the replay guard: `updateMany({_id:{$in}, boundAt:null}, …)` — the `boundAt:null` filter makes the bind atomic, so a replayed/already-bound id binds zero. Cross-user and cross-role attach are both blocked; cross-conversation is impossible because customer send is owner-scoped and the attachment is the sender's own. (TOCTOU duplicate-embed = F4, low.)

**5. DoS / resource exhaustion — FAIL (F1 HIGH, F2 MEDIUM).**
Size caps are **not** enforced before buffering: `express-fileupload` has no `limits` (F1) and `enforceSizeCap` runs post-buffer (`chatController.js:660`). The GridFS write itself *is* bounded (l.667 `store.put` runs only after `enforceSizeCap` would have thrown 413), and there is **no decompression** anywhere, so zip-bombs are inert. But the in-memory buffering is unbounded and bypasses both limiters (F1), and never-bound uploads grow storage without a running GC (F2).

**6. Path traversal / filename — PASS.**
`sanitizeFilename` (l.164) strips any path prefix, control chars (`\x00-\x1f\x7f`, incl. CR/LF), residual separators and quotes, trims, and clamps to 255. `storageKey` is the **server-generated** GridFS file `_id` (opaque, `chatAttachmentStore.js:51`), never user-controlled; the serve path fetches bytes by `storageKey` from the DB, never by filename. No traversal in storage or retrieval; no header injection in `Content-Disposition`.

**7. Injection — PASS.**
`str()` coercion (l.37) guards every scalar body/query field (body, subject, details, reason, status, cursor, upToMessageId, relatedTicket) so arrays/objects → `''` and cannot smuggle query operators. The `attachments[]` array is length-checked (`> MAX_ATTACHMENTS` → 400) **before** any DB access, and each element is rejected unless `typeof === 'string' && isValidObjectId` (l.236) — an object like `{$ne:null}` as an element is caught by the `typeof` test. JSON body is bounded by `express.json()`'s default 100 KB. No user-controlled value reaches a query unguarded.

---

## Recommended dispatch order
1. **F1 (HIGH)** — bound + scope `express-fileupload`; reject `file.truncated`. Blocks ship.
2. **F2 (MEDIUM)** — schedule the orphan-GC sweep, or record an explicit accepted-risk with a tracking ticket.
3. F3/F4/F5/F6 — optional hardening / documentation; not ship-blocking.
