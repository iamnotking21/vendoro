---
name: brand-direction
description: Brand identity, audience, and palette/typography intent behind the storefront redesign (the rationale, not the raw token values).
metadata:
  type: project
---

**Brand context:** Flipkart-clone — a broad-catalog mass-market Indian e-commerce marketplace (mobiles, fashion, electronics, home, grocery). Tone: trustworthy, energetic, value-driven; NOT ultra-luxury minimal. Keep it recognizably "Flipkart" (iconic blue stays the anchor).

**Palette intent:**
- Brand blue (anchored on the iconic #2874f0) = chrome, primary buttons, links, navigation. Used via a `bg-brand-gradient`.
- Warm orange→amber accent (anchored on #fb641b) reserved for high-intent conversion CTAs only: Buy Now, Place Order, Checkout, Pay, auth submit. This scarcity keeps CTAs visually dominant.
- Green (#388e3c) kept exclusively for rating badges and savings/"Delivered" signals (semantic, do not repurpose).
- Cool neutral surfaces (off-white page bg, slate "ink" text scale) replace flat grays for a more premium feel.

**Typography:** Inter for UI/body, Poppins (`font-display`) for headings — modern, legible, free Google Fonts.

**Why this matters:** the accent-for-conversion-only rule and the green-is-semantic rule are deliberate CRO/consistency decisions; future work should respect them so the visual hierarchy and trust signals stay intact.

**How to apply:** when adding new surfaces, pick the color by *role* (chrome=brand, convert=accent, trust=green, text=ink, surface=neutral), not by aesthetics. Relates to [[premium-redesign]].
