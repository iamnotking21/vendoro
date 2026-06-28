---
name: presentational-only
description: Redesign work on this repo must be presentational only — never change logic, redux, routing, props, or data flow.
metadata:
  type: feedback
---

All UI redesign work on this project is strictly presentational: change only JSX structure for layout/styling and `className` / MUI `sx` values. Never alter application logic, Redux wiring, routing, API calls, props, data flow, event handlers, state, dispatch, conditionals, or keys. Preserve all used imports, alt text, aria-* attributes, and button `type` attributes; do not remove features.

**Why:** the user scoped the engagement explicitly as a visual redesign of an existing, working app — touching behavior risks regressions in a functioning store.

**How to apply:** before editing any component, separate the presentational layer from the logic. When a styling change seems to need a structural/JSX change, keep all handlers/state/keys intact and only re-wrap/re-class markup. Relates to [[premium-redesign]].
