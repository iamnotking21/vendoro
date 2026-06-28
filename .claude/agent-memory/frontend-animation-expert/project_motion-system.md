---
name: project-motion-system
description: This project animates with CSS/Tailwind tokens only (no framer-motion/GSAP); where the motion tokens and primitives live and why no library.
metadata:
  type: project
---

The frontend (`frontend/`, CRA + React 17 + Tailwind 3 + MUI 5) animates entirely with CSS/Tailwind — **no JS animation library is installed, and that is deliberate.**

**Why:** The project optimizes hard for bundle size (route-level `lazy()` in `App.js`, `GENERATE_SOURCEMAP=false`). Adding framer-motion (~34kb gz) would duplicate the existing CSS token system and fight that posture.

**How to apply:** Reach for the existing CSS tokens before considering a library. Only propose framer-motion/GSAP if a need genuinely can't be met by CSS/WAAPI (complex orchestration, shared-element/FLIP, gesture drag, true exit animations) — and call out the bundle cost.

Where things live:
- **Motion tokens** — `tailwind.config.js` `theme.extend`: keyframes `fadeIn/slideUp/slideDown/scaleIn/shimmer/floaty`, animations `fade-in/slide-up/slide-down/scale-in/shimmer/floaty`, easing token `ease-spring` = `cubic-bezier(.22,1,.36,1)`.
- **Global motion CSS** — `src/index.css`: `.card-lift`, `.skeleton` (shimmer), `.glass`, `.reveal`/`.is-visible` (scroll reveal), `.page-transition` (route enter), `.animate-pop` (state-change feedback), and a global `@media (prefers-reduced-motion: reduce)` kill-switch that neutralizes all transitions/animations.
- **Reusable primitives** — `src/hooks/useReducedMotion.js` (reactive media-query hook) and `src/components/Layouts/Reveal.jsx` (IntersectionObserver fade+rise wrapper, props `as/className/delay/y/threshold/once`, auto-disables under reduced motion).

Gotcha learned: a lingering `transform` (even `translate3d(0,0,0)`) on a wrapper creates a containing block that traps `position:fixed` descendants (e.g. MUI `BackdropLoader`, non-portaled overlays). Resting reveal state uses `transform:none`; `.page-transition` uses `animation-fill-mode: backwards` so no transform persists after play. Keep this in mind for any new full-page wrapper animation.
