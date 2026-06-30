# Memory Index

- [Vault vuln patterns](vault-vuln-patterns.md) — masked-round-trip bug, object/array regex injection, missing mongo-sanitize/helmet
- [Vault security conventions](vault-security-conventions.md) — ownership, serialize whitelist, makeLimiter, atomic race-safety patterns to match
- [Vault security model](vault-security-model.md) — Wave 3 vault enforcement points + verified cross-cutting gaps (no mongo-sanitize, no redeem limiter, vpa PAN sweep missing)
- [F9 chat security model](f9-chat-security-model.md) — live-chat authz verified + WAVE-4 hardening; str() injection guard, XSS-safe render, report limiter, typing block/closed gates
- [F9 attachments security model](f9-attachments-security-model.md) — P1-A upload/serve: strong IDOR+bind+MIME core; HIGH global express-fileupload no-limits DoS gap
