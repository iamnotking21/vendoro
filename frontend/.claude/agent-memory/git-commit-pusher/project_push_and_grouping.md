---
name: push-target-vendoro
description: Push target is the vendoro remote (iamnotking21/vendoro), NOT origin; feature work ships as wave-grouped atomic conventional commits
metadata:
  type: project
---

Remotes: `origin` = https://github.com/jigar-sable/flipkart-mern.git (upstream, do
not push), `vendoro` = https://github.com/iamnotking21/vendoro.git. Feature work is
pushed to **vendoro master**.

**Why:** This is the team's working fork; origin is the upstream the project was
forked from.

**How to apply:** Push with `git push vendoro master` unless told otherwise.

Wave-commit-grouping convention (`[[wave-commit-grouping]]`): each feature "Wave" is
split into atomic Conventional Commits, typically in this order: `feat(x): backend`,
`feat(x): frontend`, optional `chore(routing): wire ...`, `docs: ...`, then
`build(frontend): regenerate ... bundle` (the React `frontend/build/*` artifacts are
committed). All commits use the trailer
`Co-Authored-By: Claude Opus 4.8 (1M context) <noreply@anthropic.com>`. Routinely
EXCLUDED from feature commits (left uncommitted): `backend/seeder.js`,
`backend/utils/tokens.js`, `server.js`, `backend/config/env.js`, `backend/data/`,
`backend/devSeeder.js`, `.claude/agent-memory/`, `.claude/skills/`, `frontend/.claude/`,
and the dotenv hunk of `backend/app.js` (see [[app-js-hunk-staging]]).

**Co-mingled in-flight redesign (ecommerce-ui-redesigner):** The admin components
(`Admin/Dashboard.jsx`, `MainData.jsx`, `Actions.jsx`, `OrderTable/ProductTable/
ReviewsTable/UserTable.jsx`, `Sidebar/Sidebar.css`, and the styling hunks of
`Sidebar/Sidebar.jsx`) are a SEPARATE UI redesign onto the brand/surface/ink design
tokens — not feature work. Do NOT exclude it: the regenerated `frontend/build/*`
bundle bakes in BOTH the feature and the redesign, so excluding the redesign source
would leave the committed build inconsistent with source. Ship it as its own atomic
`style(admin): ...` commit, placed BEFORE the `build(frontend)` commit. Note
`Sidebar.jsx` is the one entangled file: its `SupportAgentIcon` import + the "Support"
navMenu entry are FEATURE hunks (1st two hunks); the rest are redesign — split with a
hunk patch like the app.js technique. The redesign reuses design tokens already in the
committed tailwind config/index.css (no config change needed). Verify the build
actually contains the redesign before bundling: `grep -oE "brand-gradient|card-lift|
surface-muted" frontend/build/static/css/main.*.css`.
