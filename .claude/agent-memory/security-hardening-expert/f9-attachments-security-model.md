---
name: f9-attachments-security-model
description: F9 P1-A chat attachment upload/serve security model — verified strong authz core + the global express-fileupload no-limits DoS gap
metadata:
  type: project
---

P1-A chat attachments (upload → bind → serve) audited 2026-06-30. Verdict: fix-then-ship.
See `docs/F9-chat-attachments-security-audit.md` for the full findings table.

**Strong, verified-PASS controls (do not "re-fix" these):**
- IDOR download gate in `chatController.serveAttachment` — 3 rules, every deny → 404 (no-leak),
  conversation ownership re-fetched in-query (rule 3), unbound visible only to uploader.
- Send-time bind/replay check in `resolveSendPayload` + `bindAttachments` — atomic
  `updateMany({boundAt:null})` is the replay guard; generic 400 for all bind failures.
- MIME = magic-byte sniff (`utils/chatAttachmentValidation.js`); stored mimeType is the
  SNIFFED type; SVG/HTML/JS → 415 (`looksLikeMarkup`); serve sets `nosniff` + `inline` only
  for images, forced `attachment` for files. `sanitizeFilename` strips CRLF/quotes/paths.

**The load-bearing gap (recurring pattern worth remembering):**
`backend/app.js` mounts `app.use(fileUpload())` GLOBALLY with **no `limits.fileSize`**, before
the global limiter and before any auth. express-fileupload buffers the whole body into RAM, so
any multipart POST to any `/api/v1` route is an unauthenticated memory-exhaustion DoS — the
per-class `enforceSizeCap` and `chatUploadLimiter` both run too late to bound it. This is a
project-wide multipart-parser config issue, not attachment-specific.

**Why:** P1-A is the first feature to actually use `req.files`; the global mount predates it but
is now exploitable. **How to apply:** any future upload work must bound the parser
(`limits.fileSize` + `abortOnLimit` + check `file.truncated`) and ideally scope `fileUpload()` to
the upload routes after auth+limiter. Also note: orphan-GC sweep for `{boundAt:null}` uploads is
specified but NOT scheduled (storage-growth DoS), and `image-size` is not installed so
`probeDimensions` always returns null. Related: [[f9-chat-security-model]].
