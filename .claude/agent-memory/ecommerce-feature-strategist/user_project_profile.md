---
name: user-project-profile
description: This is a learning/portfolio Flipkart MERN clone, not a production marketplace — scope advice should cut vanity features
metadata:
  type: user
---

The user is building a **Flipkart MERN clone as a learning/portfolio project** (MERN: Express API + React/Redux classic, MongoDB/Mongoose, same-origin deploy — see root [[deployment-same-origin]] auto-memory). It is not a real production marketplace.

How to apply:
- When prioritizing features, explicitly separate **quick wins** (backend/redux already exists, only UI wiring missing) from **net-new builds**, and flag **vanity/marketing placeholders** (Sell on Flipkart, Advertise, 24x7 Customer Care, Supercoin/Plus Zone) as out-of-scope — they should stay as external links or be removed, not built.
- Recommend MVPs sized for a solo learner, not enterprise. Tie each to a portfolio-credibility outcome (demonstrates CRUD, auth, real-time, etc.) rather than GMV/revenue metrics.
- The repo already has substantial backend: carts, coupons, addresses, returns, COD, JWT access+refresh auth, realtime SSE order status. Don't recommend rebuilding these.
