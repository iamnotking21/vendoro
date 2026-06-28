# F5 Wave 2 — API Contracts

Status: design / implementation-ready. No application code changed by this document.

Envelope convention (existing): success responses use `{ success: true, ... }`; errors flow
through `ErrorHandler` + `asyncErrorHandler` and serialize to `{ success: false, message }`.
All routes mounted under `/api/v1` (see `backend/app.js`).

---

## Contract 1 — GET /api/v1/coupons/available  ("My Coupons")

Auth: required, `isAuthenticatedUser`. No role gate.

Route file: `backend/routes/couponRoute.js`
Add line (place above the `/admin/...` block):

    router.route('/coupons/available').get(isAuthenticatedUser, getAvailableCoupons);

Also add `getAvailableCoupons` to the destructured import from `../controllers/couponController`.

Controller file: `backend/controllers/couponController.js`
Signature:

    exports.getAvailableCoupons = asyncErrorHandler(async (req, res, next) => { ... });

### Eligibility filter (server-side, on the Coupon collection)

- `isActive === true`
- `startsAt <= now`
- `expiresAt >= now`
- NOT globally exhausted: `usageLimit == null` OR `usedCount < usageLimit`

Recommended query (uses `$expr` so the null-vs-limit logic stays in one round trip):

    const now = new Date();
    Coupon.find({
        isActive: true,
        startsAt:  { $lte: now },
        expiresAt: { $gte: now },
        $expr: { $or: [
            { $eq: ['$usageLimit', null] },
            { $lt: ['$usedCount', '$usageLimit'] },
        ] },
    })
    .sort({ expiresAt: 1 })   // soonest-expiring first; index { expiresAt: 1 } already exists
    .lean();

### Public coupon shape (whitelist — project these, drop everything else)

| field             | type              | source            |
|-------------------|-------------------|-------------------|
| code              | string            | code              |
| description       | string            | description       |
| discountType      | 'percentage'\|'flat' | discountType   |
| discountValue     | number            | discountValue     |
| minCartValue      | number            | minCartValue      |
| maxDiscountAmount | number \| null    | maxDiscountAmount |
| expiresAt         | string (ISO-8601) | expiresAt         |

MUST NOT leak: `_id`, `__v`, `usedCount`, `usageLimit`, `perUserLimit`, `createdBy`,
`startsAt`, `createdAt`, `isActive`. Map explicitly; never spread the raw document.

### Response envelope (200)

    {
      "success": true,
      "count": 2,
      "coupons": [
        {
          "code": "WELCOME10",
          "description": "10% off your first order",
          "discountType": "percentage",
          "discountValue": 10,
          "minCartValue": 500,
          "maxDiscountAmount": 150,
          "expiresAt": "2026-07-31T18:30:00.000Z"
        }
      ]
    }

Empty result is a 200 with `count: 0, coupons: []` (not 404).

### Status codes

| code | when                                   |
|------|----------------------------------------|
| 200  | success (including empty list)         |
| 401  | not authenticated (isAuthenticatedUser)|

### Limitation (call out explicitly)

The schema tracks only a GLOBAL `usedCount`; there is no per-user redemption ledger.
Therefore "available to me" enforces only the global active-window and global usage cap.
A coupon the current user has already redeemed up to its `perUserLimit` will STILL appear
here. Do not invent a per-user filter — `applyCoupon` / order placement remain the
authoritative enforcement point for `perUserLimit`. Documenting this prevents the client
from treating the list as "redeemable by me right now".

---

## Contract 2 — GET /api/v1/reviews/me  ("My Reviews & Ratings")

Auth: required, `isAuthenticatedUser`. No role gate.

Route file: `backend/routes/productRoute.js`
Add line (place near the existing `/review` route):

    router.route('/reviews/me').get(isAuthenticatedUser, getMyReviews);

Also add `getMyReviews` to the destructured import from `../controllers/productController`.

Controller file: `backend/controllers/productController.js`
Signature:

    exports.getMyReviews = asyncErrorHandler(async (req, res, next) => { ... });

### Recommended approach: aggregation over the Product collection

Reviews are embedded in `Product.reviews[]`; there is no standalone Review collection.
Use an aggregation, not find()+filter, because:

1. `$match { 'reviews.user': userId }` prunes to only products this user reviewed before unwinding.
2. `$unwind '$reviews'` + a second `$match { 'reviews.user': userId }` isolates the user's
   own subdocuments (a single product may also hold other users' reviews).
3. `$project` reshapes at the DB and emits only the first image, so we never ship whole
   product documents (with all images/specs/other reviews) to Node just to discard them.

find()+filter would pull every matching full product into app memory and filter in JS —
wasteful and leaks unrelated reviewers' data into process memory. (The companion
query-optimizer agent owns the exact index/pipeline tuning; this contract only fixes the shape.)

Pipeline sketch (shape-defining, not the final optimized form):

    Product.aggregate([
      { $match: { 'reviews.user': req.user._id } },
      { $unwind: '$reviews' },
      { $match: { 'reviews.user': req.user._id } },
      { $sort: { 'reviews._id': -1 } },   // newest-first proxy (see note)
      { $project: {
          _id: 0,
          reviewId:    '$reviews._id',
          productId:   '$_id',
          productName: '$name',
          productImage: { $ifNull: [ { $arrayElemAt: ['$images.url', 0] }, null ] },
          rating:      '$reviews.rating',
          comment:     '$reviews.comment',
      } },
    ]);

### Item shape

| field        | type              | source                       |
|--------------|-------------------|------------------------------|
| reviewId     | string (ObjectId) | reviews._id                  |
| productId    | string (ObjectId) | product _id                  |
| productName  | string            | product.name                 |
| productImage | string \| null    | product.images[0].url        |
| rating       | number            | reviews.rating               |
| comment      | string            | reviews.comment              |

### Response envelope (200)

    {
      "success": true,
      "count": 1,
      "reviews": [
        {
          "reviewId": "66b0c1f2e1a4d2f3a8b9c0d1",
          "productId": "66a9f2b1c3d4e5f6a7b8c9d0",
          "productName": "Apple iPhone 15 (Black, 128 GB)",
          "productImage": "https://res.cloudinary.com/.../iphone15.jpg",
          "rating": 5,
          "comment": "Great phone, fast delivery."
        }
      ]
    }

Empty result is a 200 with `count: 0, reviews: []` (not 404).

### Status codes

| code | when                                   |
|------|----------------------------------------|
| 200  | success (including empty list)         |
| 401  | not authenticated (isAuthenticatedUser)|

### Note on ordering

Embedded reviews have NO `createdAt` field, so true authored-time sort is impossible.
The subdocument `_id` is a default ObjectId (timestamp-prefixed), so `sort reviews._id
desc` is a reasonable newest-first proxy. If deterministic recency is later required,
add `createdAt` to the review subschema (additive, non-breaking) and sort on it.
