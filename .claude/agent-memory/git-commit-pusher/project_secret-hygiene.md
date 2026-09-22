---
name: project-secret-hygiene
description: Secret-handling layout for this repo — config.env gitignored, only .example tracked; settings.local.json must never be committed
metadata:
  type: project
---

Secret/config layout verified safe:
- Real secrets live in `backend/config/config.env` which IS gitignored (root .gitignore line `/backend/config/config.env`). Only `backend/config/config.env.example` (placeholders only) is tracked.
- `.claude/settings.local.json` is machine-specific (local permission allowlist, temp paths). It is now gitignored — never commit it.
- No hardcoded secrets in source; all secrets read via `process.env`. Frontend build bundles contain no private keys.
- Repo had NO git user identity configured. Set repo-local: name `iamnotking21`, email `ningking957@gmail.com`.

**Why:** Same-origin/env-based deployment (see user's auto-memory "deployment-same-origin") means any inline secret is high-severity; deployment relies on env config, not committed values.

**How to apply:** Before any commit, confirm `config.env` and `settings.local.json` are not staged. Keep `config.env.example` placeholder-only. See [[project-remotes]] for push target.
