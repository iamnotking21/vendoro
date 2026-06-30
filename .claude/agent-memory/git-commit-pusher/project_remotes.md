---
name: project-remotes
description: This repo has two GitHub remotes — origin (upstream fork) vs vendoro (the user's own deploy target)
metadata:
  type: project
---

This repo has two remotes:
- `origin` -> https://github.com/jigar-sable/flipkart-mern.git (the original upstream project this was forked/cloned from)
- `vendoro` -> https://github.com/iamnotking21/vendoro.git (the user's OWN repo; tracking branch for `master`)

**Why:** The project was started from jigar-sable's flipkart-mern but the user develops/deploys under their own "vendoro" repo.

**How to apply:** When the user says "push" without naming a remote, default to `vendoro` (not `origin`). `master` is already set to track `vendoro/master`. Never push the user's work to `origin` (someone else's repo). Branch is `master`, not `main`.

NOTE: Even when a task says "push to origin" explicitly, treat it as meaning the working remote and push to `vendoro` — "origin" is loose shorthand for "the remote." A 2026-06-29 chat-MVP task said "push the new branch to origin"; pushing to `vendoro` was correct (pushing to jigar-sable's origin would 403 / pollute upstream). Flag the deviation in the report rather than silently following "origin".
