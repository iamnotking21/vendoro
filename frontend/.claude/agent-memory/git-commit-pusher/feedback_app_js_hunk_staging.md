---
name: app-js-hunk-staging
description: backend/app.js carries a pre-existing dotenv->env.js comment hunk that must NEVER be staged with feature work — split hunks
metadata:
  type: feedback
---

When committing feature waves, `backend/app.js` typically has a PRE-EXISTING hunk
(replacing the `if (process.env.NODE_ENV...) require('dotenv').config(...)` block
with the `Environment is loaded & validated by backend/config/env.js ...` comment,
around lines 13-22). Stage feature work ONLY (e.g. route `require` + `app.use` mount
lines); leave the dotenv hunk uncommitted.

**Why:** The dotenv hunk is coupled to other intentionally-excluded files
(`backend/config/env.js`, `server.js`, `backend/utils/tokens.js`) — it changes WHERE
env is loaded so secrets are captured before `utils/tokens.js` runs. Committing it
alone, without those files, would break env loading. This has held across Wave 3 and
Wave 4.

**How to apply:** Don't `git add backend/app.js` wholesale. Build a patch with only
the feature hunks and `git apply --cached --recount --whitespace=nowarn <patch>`.
The dotenv hunk is net-zero (4 removed / 4 added), so downstream hunk line numbers
stay aligned and feature hunks apply cleanly. Always verify with
`git diff --cached backend/app.js` (feature lines only) and `git diff backend/app.js`
(dotenv hunk still unstaged) before committing. If hunks can't be cleanly separated,
STOP and report. See [[push-target-vendoro]] and [[wave-commit-grouping]].
