---
name: premium-redesign
description: Full-project premium UI/UX reskin of the Flipkart-clone storefront; where the design system lives and how it was rolled out.
metadata:
  type: project
---

A full presentational redesign of the Flipkart-clone MERN storefront was carried out (frontend = React 17 / CRA + Tailwind v3 + MUI v5 + react-slick + Redux).

**Where the design system lives:** added as a `theme.extend` block in `frontend/tailwind.config.js` (the base theme is defined *directly*, not via extend, so new tokens were appended under a new `extend` key to avoid clobbering existing `primary.*`/gray/etc. keys that components depend on). Global styles + reusable utility classes (`.skeleton`, `.card-lift`, `.glass`, `.no-scrollbar`, focus-visible ring, custom scrollbars, Google Fonts import) live in `frontend/src/index.css`.

**Why:** the original was a flat literal Flipkart clone; goal was a modern, premium, conversion-focused look while keeping it recognizably Flipkart.

**How to apply:** for any future styling work, reuse the existing tokens (read the config's `theme.extend`) rather than inventing new ones — keeps the storefront cohesive. See [[brand-direction]] for palette intent and [[presentational-only]] for the hard constraint that governs all redesign edits here.
