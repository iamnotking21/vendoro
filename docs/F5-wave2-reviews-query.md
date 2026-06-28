# F5 Wave 2 — `GET /api/v1/reviews/me` query design

Return every review authored by the current user across ALL products. Reviews are
**embedded** in `productModel.js` as `reviews: [{ user, name, rating, comment }]`
(subdoc `_id` present, NO `createdAt`). There is no standalone Review collection, so
"all reviews by user X" means reaching into the `reviews` array of every product.

Auth: `req.user._id` comes from the `isAuthenticatedUser` middleware. This endpoint is
self-scoped (no `:userId` param) so there is no authz surface beyond "must be logged in".

---

## 1. Recommended aggregation pipeline (CJS)

```js
const mongoose = require('mongoose');

const userId = new mongoose.Types.ObjectId(req.user._id);

const pipeline = [
  // Stage 1 — narrow to products that contain a review by this user.
  // This is the only stage that can use an index; it cuts the set BEFORE $unwind
  // so we never explode reviews from products the user never touched.
  { $match: { 'reviews.user': userId } },

  // Stage 2 — one document per embedded review.
  { $unwind: '$reviews' },

  // Stage 3 — keep only THIS user's reviews. After $unwind the array-level match
  // from stage 1 is no longer sufficient (a matched product may hold other users'
  // reviews too), so we re-filter on the unwound element.
  { $match: { 'reviews.user': userId } },

  // Stage 4 — project the flat item shape the client renders.
  {
    $project: {
      _id: 0,
      reviewId: '$reviews._id',
      productId: '$_id',
      productName: '$name',
      productImage: { $arrayElemAt: ['$images.url', 0] }, // images is [{public_id,url}]
      rating: '$reviews.rating',
      comment: '$reviews.comment',
    },
  },
];

const reviews = await Product.aggregate(pipeline);
```

Notes:
- `productImage` uses `{ $arrayElemAt: ['$images.url', 0] }` (NOT `$first` on the raw
  array) because each image is `{ public_id, url }`; we want the URL string, the field
  the UI actually consumes. Returns `null` cleanly if a product has no images.
- No `createdAt` exists on embedded reviews, so the result CANNOT be sorted newest-first
  at the DB level. If the UI needs ordering, sort by `productName` (`{ $sort: { productName: 1 } }`
  after `$project`) or escalate the missing-timestamp model gap to database-architect.
- Stages 1 and 3 share the same filter on purpose — stage 1 is the index-eligible
  array predicate, stage 3 is the per-element predicate after unwind. Both are required.

---

## 2. Index recommendation

**Yes — add the multikey index.** Exact line for `productModel.js`:

```js
// Reverse lookup: find all products a given user has reviewed (reviews/me endpoint).
productSchema.index({ 'reviews.user': 1 });
```

Justification:
- **Access path.** Without it, stage 1 `$match` is a `COLLSCAN` — every product document
  is read and its `reviews` array inspected. With it, stage 1 becomes a multikey `IXSCAN`
  that jumps straight to the products holding this user's reviews. `docs examined` drops
  from "all products" to "products this user reviewed".
- **Scale today vs. tomorrow.** At 14 seeded products a COLLSCAN is microseconds and the
  index is not strictly needed *today*. But this is a write-once / read-cheap index on a
  collection that grows monotonically with the catalog, and the endpoint is per-user
  fan-in across the WHOLE collection — exactly the access pattern that degrades linearly
  as products are added. Adding it now is cheap and prevents a silent COLLSCAN regression
  at 10k+ products. Define the index against the query shape, not the current row count.
- **Trade-off (multikey).** This is a multikey index (one index entry per element of every
  `reviews` array), so it costs more on review writes/edits than a scalar index and uses
  more storage proportional to total review count. That cost is acceptable: reviews are
  written far less often than this list is read, and there is no compound-with-multikey or
  multikey-on-multiple-arrays pitfall here (only one array field is indexed).

---

## 3. `Product.find()` + in-JS map vs. aggregation — recommendation for THIS project

A simpler form works and is correct:

```js
const products = await Product.find({ 'reviews.user': userId })
  .select('name images reviews')   // projection: don't over-fetch description/specs/etc.
  .lean();

const myReviews = products.flatMap(p =>
  p.reviews
    .filter(r => String(r.user) === String(userId))
    .map(r => ({
      reviewId: r._id,
      productId: p._id,
      productName: p.name,
      productImage: p.images?.[0]?.url ?? null,
      rating: r.rating,
      comment: r.comment,
    }))
);
```

This is **acceptable and arguably preferable at the current scale** (14 products, tiny
review arrays). It uses the SAME `{ 'reviews.user': 1 }` index for the `find`, the
`.select(...)` keeps it from dragging full product docs over the wire, and `.lean()`
skips Mongoose hydration. The filter/map happens on a handful of small documents.

**When the aggregation becomes worth it:**
- Review arrays grow large (hot products with hundreds/thousands of reviews) — `$unwind`
  + `$match` filters element-by-element inside the DB instead of shipping whole arrays to
  Node and discarding most elements in JS.
- You need DB-side `$sort`, `$skip`/`$limit` pagination, or `$count` over the user's
  reviews without materializing everything in app memory.
- The output shape must be assembled with `$lookup` (it does not here — product name and
  image are already embedded).

**Recommendation for this project:** ship the `find().select().lean()` + map version now
for clarity, but standardize the returned item shape to exactly match the aggregation
`$project` above so swapping to the pipeline later is a drop-in change. Add the
`{ 'reviews.user': 1 }` index regardless — both approaches depend on it. If/when reviews
per product become large or pagination is required, switch to the pipeline in section 1.

---

## 4. N+1 trap to avoid

Do **NOT** fetch the user's product/order list and then loop issuing one query per
product (`for (const id of ids) await Product.findById(id)`), and do not `populate` per
review. Both turn one request into N round trips. The whole point of either approach above
is a **single** query: the array predicate `{ 'reviews.user': userId }` (index-backed)
gathers every relevant product in one DB call, and reviews are already embedded so there
is nothing to join per row. One round trip, full stop.

---

## Handoffs / synchronization points

- **database-architect** — owns adding the `{ 'reviews.user': 1 }` index to the live
  schema, and owns the model gap that embedded reviews have **no `createdAt`** (blocks
  reliable newest-first ordering and stable pagination). If chronological sort is a
  requirement, that is a schema change, not an index.
- **backend-engineer** — implements the route/controller for `GET /api/v1/reviews/me`
  behind `isAuthenticatedUser`, using the item shape defined above.
- **caching-strategist** — only if the aggregation variant is adopted AND the endpoint
  becomes hot; the `find().lean()` variant at current scale does not warrant caching.
