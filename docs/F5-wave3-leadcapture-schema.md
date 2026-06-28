# F5 Wave 3 — Lead-Capture Schemas (Design Only)

Schema design for three **standalone** collections backing "submit a form -> create a
document" flows, plus "list mine" reads (and optional admin "list all"). These are
our-own-version, fully self-contained features (no external Flipkart URLs).

- Scope: **schema + index design only**. No application code is edited here.
- Models studied for convention: `backend/models/couponModel.js`,
  `backend/models/orderModel.js`, `backend/models/returnModel.js`,
  `backend/models/userModel.js`.
- Auth assumed at the route layer (not enforced in schema): `isAuthenticatedUser`
  for owner flows, `authorizeRoles('admin')` for admin list/all + status mutation.
- Controller style follows the existing `{ success: true, ... }` convention.

---

## Convention decisions (apply to all three)

### `createdAt` vs `timestamps: true`

The existing codebase has a **uniform convention**: every standalone model
(`couponModel`, `orderModel`, `returnModel`, `userModel`) declares an explicit
`createdAt: { type: Date, default: Date.now }` and **none** use `timestamps: true`.
No model currently carries an `updatedAt`.

- **SellerApplication** and **AdLead** are write-once lead captures. The submitter
  creates the document and never edits it; only an admin flips `status`. They do not
  need an auto-maintained `updatedAt`. -> **explicit `createdAt`**, matching
  `couponModel` exactly.
- **SupportTicket** is genuinely mutable after creation (replies appended, `status`
  and `priority` changed). A correct, auto-bumped `updatedAt` is valuable for "sort my
  tickets by last activity" and admin triage. Hand-maintaining `updatedAt` on every
  reply/status write is error-prone. -> **`timestamps: true`** is the one justified
  deviation. It yields both `createdAt` and `updatedAt` with no manual bookkeeping.
  (The spec for 3E explicitly lists both `createdAt` and `updatedAt`, which confirms
  this is the right place to diverge.)

### Refs

`mongoose.Schema.ObjectId` + `ref: 'User'` / `ref: 'Order'`, identical to
`orderModel`/`returnModel`.

### Email / phone / GST validation

- Email: the `validator` package is already a dependency (imported in `userModel.js`).
  Use `validator.isEmail` in a `validate` function — stricter than a hand-rolled regex.
- Phone: reuse the project's Indian-mobile rule from `userModel.phoneNo`:
  `String`, `match: /^[6-9]\d{9}$/`.
- GSTIN (3D, optional): India GSTIN is a fixed 15-char format. Validate **only when
  present** so the optional field stays optional.

---

## 3D — `SellerApplication` ("Sell on Flipkart")

A user **or guest** applies to become a seller. `user` is optional so logged-in
submissions are captured (for "list my applications") while anonymous submissions
still succeed.

### Access patterns

| # | Query | Filter | Sort | Index used |
|---|-------|--------|------|-----------|
| D1 | Create application | insert | — | — |
| D2 | List **my** applications | `{ user }` | `createdAt: -1` | `{ user: 1, createdAt: -1 }` |
| D3 | Admin: list all / by status | `{}` or `{ status }` | `createdAt: -1` | `{ status: 1, createdAt: -1 }` |

### Field requiredness

Required: `businessName`, `contactName`, `email`, `phone`, `pickupCity`.
Optional: `user`, `gstin`, `categories` (defaults `[]`), `message`, `status`
(defaults `pending`).

### Schema (paste-ready)

```js
const mongoose = require('mongoose');
const validator = require('validator');

const sellerApplicationSchema = new mongoose.Schema({
    // Optional: logged-in capture enables "list my applications". Guests submit
    // with user = null and are still accepted.
    user: {
        type: mongoose.Schema.ObjectId,
        ref: 'User',
        default: null,
    },
    businessName: {
        type: String,
        required: [true, 'Please enter your business name'],
        trim: true,
        maxlength: 120,
    },
    contactName: {
        type: String,
        required: [true, 'Please enter a contact name'],
        trim: true,
        maxlength: 120,
    },
    email: {
        type: String,
        required: [true, 'Please enter an email'],
        trim: true,
        lowercase: true,
        validate: [validator.isEmail, 'Please enter a valid email'],
    },
    phone: {
        type: String,
        required: [true, 'Please enter a phone number'],
        trim: true,
        match: [/^[6-9]\d{9}$/, 'Please enter a valid 10-digit mobile number'],
    },
    // Optional. Validate ONLY when present so the field stays optional.
    gstin: {
        type: String,
        trim: true,
        uppercase: true,
        default: null,
        validate: {
            validator: function (v) {
                if (v === null || v === undefined || v === '') return true;
                return /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/.test(v);
            },
            message: 'Please enter a valid 15-character GSTIN',
        },
    },
    categories: {
        type: [String],
        default: [],
    },
    pickupCity: {
        type: String,
        required: [true, 'Please enter a pickup city'],
        trim: true,
        maxlength: 80,
    },
    message: {
        type: String,
        trim: true,
        maxlength: 1000,
        default: '',
    },
    status: {
        type: String,
        enum: ['pending', 'approved', 'rejected'],
        default: 'pending',
    },
    createdAt: {
        type: Date,
        default: Date.now,
    },
});

// D2 — "list my applications", newest first. Equality on user, sort on createdAt.
// Docs with user = null are still indexed; that is harmless (guest rows simply
// never match an authenticated user filter).
sellerApplicationSchema.index({ user: 1, createdAt: -1 });

// D3 — admin queue: filter by status, newest first (also serves unfiltered
// "all, newest first" via a full index scan on the status-prefixed b-tree only if
// status is supplied; for pure "list all newest" see note below).
sellerApplicationSchema.index({ status: 1, createdAt: -1 });

module.exports = mongoose.model('SellerApplication', sellerApplicationSchema);
```

Index notes:
- If the admin "list all" is **unfiltered** and sorted by `createdAt` desc, the
  `{ status: 1, createdAt: -1 }` index does **not** serve that sort (status is the
  prefix). Either always filter by status in the admin UI, or add a plain
  `{ createdAt: -1 }` index. Recommended: keep the admin list status-faceted so one
  compound index covers it.
- `categories` is a small bounded array of tags; embed is correct (read with the
  document, never queried independently). No index needed unless you add
  category-faceted admin search, in which case a multikey `{ categories: 1 }` index.

---

## 3E — `SupportTicket` ("24x7 Customer Care")

A **logged-in** user raises a ticket. `user` is required. A short reply thread is
**embedded** (see embed rationale).

### Access patterns

| # | Query | Filter | Sort | Index used |
|---|-------|--------|------|-----------|
| E1 | Create ticket | insert | — | — |
| E2 | List **my** tickets | `{ user }` | `updatedAt: -1` (last activity) | `{ user: 1, updatedAt: -1 }` |
| E3 | List my tickets by status | `{ user, status }` | `updatedAt: -1` | `{ user: 1, status: 1, updatedAt: -1 }` |
| E4 | Get one ticket | `{ _id }` (+ owner check on `user`) | — | `_id` (default) |
| E5 | Admin queue (optional) | `{ status }` | `priority`, `createdAt` | `{ status: 1, priority: 1, createdAt: -1 }` |

### Embed vs reference — `replies`

**Embed.** A support thread is read **together** with its ticket (E4 returns ticket +
all replies in one round trip), has a lifecycle **bound** to the ticket, and is
**bounded** in practice (a handful to a few dozen messages). No independent query hits
a single reply. This is the textbook embed case and mirrors how `orderModel` embeds
`orderItems` and `returnModel` embeds `items`.

Risk called out: `replies` is technically **unbounded**. A pathological thread could
grow without limit and approach the **16MB document ceiling**, and every append
rewrites the growing array (write amplification). Mitigation: cap the thread in the
controller (e.g. reject > 100 replies, ask the user to open a new ticket), and keep
each `message` `maxlength`-bounded (2000). If threads ever need to be large or
queried independently, promote replies to their own `TicketReply` collection
referencing `ticket` — out of scope here, flagged for the future.

`orderId` is a **reference** (optional): an order has an independent lifecycle and is
large; we only need the pointer to deep-link, so referencing (not embedding a
snapshot) is correct.

### Field requiredness

Required: `user`, `subject`, `category`, `message`.
Optional / defaulted: `orderId` (default `null`), `status` (default `open`),
`priority` (default `medium`), `replies` (default `[]`). `createdAt`/`updatedAt`
auto-managed by `timestamps: true`.

### Schema (paste-ready)

```js
const mongoose = require('mongoose');

// Embedded thread message. Bounded, read-with-parent, lifecycle tied to the ticket.
const ticketReplySchema = new mongoose.Schema({
    author: {
        type: String,
        required: true,
        enum: ['user', 'support'],
    },
    message: {
        type: String,
        required: true,
        trim: true,
        maxlength: 2000,
    },
    at: {
        type: Date,
        default: Date.now,
    },
}, { _id: false });

const supportTicketSchema = new mongoose.Schema({
    // Required: tickets are an authenticated-only flow.
    user: {
        type: mongoose.Schema.ObjectId,
        ref: 'User',
        required: true,
    },
    subject: {
        type: String,
        required: [true, 'Please enter a subject'],
        trim: true,
        maxlength: 150,
    },
    category: {
        type: String,
        required: true,
        enum: ['order', 'payment', 'product', 'account', 'other'],
    },
    // Optional deep-link to an order. Reference, not snapshot: independent lifecycle.
    orderId: {
        type: mongoose.Schema.ObjectId,
        ref: 'Order',
        default: null,
    },
    message: {
        type: String,
        required: [true, 'Please describe your issue'],
        trim: true,
        maxlength: 2000,
    },
    status: {
        type: String,
        enum: ['open', 'in_progress', 'resolved', 'closed'],
        default: 'open',
    },
    priority: {
        type: String,
        enum: ['low', 'medium', 'high'],
        default: 'medium',
    },
    // Embedded thread. Cap length in the controller (see design note).
    replies: {
        type: [ticketReplySchema],
        default: [],
    },
}, {
    // The one justified deviation from the explicit-createdAt convention: a ticket is
    // mutable (replies/status), so an auto-maintained updatedAt drives "sort by last
    // activity". timestamps gives createdAt + updatedAt with no manual bookkeeping.
    timestamps: true,
});

// E2 — "list my tickets" by most recent activity. Equality user, sort updatedAt.
supportTicketSchema.index({ user: 1, updatedAt: -1 });

// E3 — "my tickets filtered by status", recent first. equality -> equality -> sort.
// (Prefix {user} also serves a user-only equality lookup; if you only ever sort by
//  updatedAt unfiltered, the index above is the one used.)
supportTicketSchema.index({ user: 1, status: 1, updatedAt: -1 });

// E5 — admin queue (optional): open/high-priority first, then oldest-waiting.
supportTicketSchema.index({ status: 1, priority: 1, createdAt: -1 });

module.exports = mongoose.model('SupportTicket', supportTicketSchema);
```

Note on the spec's requested `{ user, status }` index: it is subsumed by
`{ user: 1, status: 1, updatedAt: -1 }` (the `{user,status}` prefix serves the
equality match; the trailing `updatedAt` additionally serves the sort for free). No
separate two-field index is needed.

---

## 3F — `AdLead` ("Advertise")

A business submits an advertising enquiry. `user` optional (mostly anonymous landing
page submissions; captured when logged in).

### Access patterns

| # | Query | Filter | Sort | Index used |
|---|-------|--------|------|-----------|
| F1 | Create enquiry | insert | — | — |
| F2 | Admin: list all / by status | `{}` or `{ status }` | `createdAt: -1` | `{ createdAt: -1 }` / `{ status: 1, createdAt: -1 }` |
| F3 | List **my** enquiries (optional) | `{ user }` | `createdAt: -1` | `{ user: 1, createdAt: -1 }` |

### Field requiredness

Required: `companyName`, `email`, `phone`, `objective`.
Optional / defaulted: `user` (default `null`), `monthlyBudget` (Number, rupees),
`productCategories` (default `[]`), `message`, `status` (default `new`).

### Schema (paste-ready)

```js
const mongoose = require('mongoose');
const validator = require('validator');

const adLeadSchema = new mongoose.Schema({
    // Optional: captured for logged-in submitters, null for anonymous leads.
    user: {
        type: mongoose.Schema.ObjectId,
        ref: 'User',
        default: null,
    },
    companyName: {
        type: String,
        required: [true, 'Please enter your company name'],
        trim: true,
        maxlength: 120,
    },
    email: {
        type: String,
        required: [true, 'Please enter an email'],
        trim: true,
        lowercase: true,
        validate: [validator.isEmail, 'Please enter a valid email'],
    },
    phone: {
        type: String,
        required: [true, 'Please enter a phone number'],
        trim: true,
        match: [/^[6-9]\d{9}$/, 'Please enter a valid 10-digit mobile number'],
    },
    // Rupees. Optional; non-negative when provided.
    monthlyBudget: {
        type: Number,
        min: [0, 'Budget cannot be negative'],
        default: null,
    },
    objective: {
        type: String,
        required: true,
        enum: ['awareness', 'traffic', 'conversions', 'other'],
    },
    productCategories: {
        type: [String],
        default: [],
    },
    message: {
        type: String,
        trim: true,
        maxlength: 1000,
        default: '',
    },
    status: {
        type: String,
        enum: ['new', 'contacted', 'closed'],
        default: 'new',
    },
    createdAt: {
        type: Date,
        default: Date.now,
    },
});

// F2 — admin "list all enquiries, newest first" (the primary read for this feature).
adLeadSchema.index({ createdAt: -1 });

// F2 (faceted) — admin pipeline view by status, newest first. Add only if the admin
// UI filters by status; otherwise the createdAt index above is sufficient.
adLeadSchema.index({ status: 1, createdAt: -1 });

// F3 — "my enquiries" (only if logged-in users get a history view). Drop if unused.
adLeadSchema.index({ user: 1, createdAt: -1 });

module.exports = mongoose.model('AdLead', adLeadSchema);
```

The spec requires only `{ createdAt: -1 }`. The `{ status: 1, createdAt: -1 }` and
`{ user: 1, createdAt: -1 }` indexes are recommended-if-the-query-exists; do not
create them unless the admin status facet / user history reads are actually built. An
index without a query is waste.

---

## Integrity & performance audit

- **Referential consistency (app-enforced).** `user`, `orderId` are references;
  MongoDB will not cascade or validate them. Controllers must set `user` from
  `req.user._id` (never from the request body) on authenticated flows, and verify
  ownership on `SupportTicket` get/reply (E4) before returning or mutating.
- **Atomicity.** Every write here mutates a **single document** (create; append a
  reply via `$push`; admin status change). Use `$push`/`$set` update operators rather
  than read-modify-write to keep the reply append atomic under concurrency. **No
  multi-document transaction is required** for any of these flows.
- **Unbounded array — `SupportTicket.replies`.** Only unbounded structure in the set.
  Cap in controller (suggested 100 replies) and bound each `message` (2000 chars).
  Far from the 16MB ceiling at that cap (~100 * ~2KB = ~200KB). Revisit only if
  threads must grow large -> promote to a referenced `TicketReply` collection.
- **No hot-document write contention.** These are append-mostly collections of
  independent documents; there is no shared counter or single hot doc (unlike
  `coupon.usedCount`).
- **Email casing.** All three lowercase email on write so admin search / dedup is
  predictable. None enforce `unique` on email (a person may submit multiple
  enquiries/applications legitimately) — intentional, matches lead-capture semantics.
- **Guest rows in `{ user: 1, ... }` indexes.** SellerApplication/AdLead allow
  `user: null`; those rows are indexed under null and never match an authenticated
  filter. Harmless. If you later want to exclude them, switch to a
  `partialFilterExpression: { user: { $exists: true, $ne: null } }` partial index
  (pattern already used in `returnModel`).

## Migration

**No migration needed.** All three are brand-new standalone collections. There are no
existing documents to backfill and no changes to existing collections (`Order`,
`User`, `Coupon`, `Return` are untouched). Indexes build instantly on the empty
collections at first model registration / `createIndexes`. Backward compatible by
construction.

## Index creation summary

| Collection | Index | Serves |
|-----------|-------|--------|
| sellerapplications | `{ user: 1, createdAt: -1 }` | D2 list-mine |
| sellerapplications | `{ status: 1, createdAt: -1 }` | D3 admin list/queue |
| supporttickets | `{ user: 1, updatedAt: -1 }` | E2 list-mine by activity |
| supporttickets | `{ user: 1, status: 1, updatedAt: -1 }` | E3 list-mine by status |
| supporttickets | `{ status: 1, priority: 1, createdAt: -1 }` | E5 admin queue (optional) |
| adleads | `{ createdAt: -1 }` | F2 admin list-all |
| adleads | `{ status: 1, createdAt: -1 }` | F2 admin facet (optional) |
| adleads | `{ user: 1, createdAt: -1 }` | F3 list-mine (optional) |

`_id` (automatic) serves every get-one-by-id (D-get, E4, F-get).
