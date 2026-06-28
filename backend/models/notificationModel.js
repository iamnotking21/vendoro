const mongoose = require('mongoose');

// Per-user, in-app notification. Standalone collection (NOT embedded on the user)
// for three reasons consistent with returnModel's rationale:
//   1. Unbounded growth — a user accrues notifications forever; embedding an
//      ever-growing array on the User doc would march toward the 16MB ceiling and
//      bloat every user read. A collection scales horizontally instead.
//   2. Independent lifecycle — notifications are created by order/return/promo
//      flows, read independently, and auto-expire (TTL). Different write owners
//      than the User doc.
//   3. Query shape — "my feed newest-first" + "my unread count" are first-class
//      indexed reads that want their own collection + indexes.
const notificationSchema = new mongoose.Schema({
    user: {
        type: mongoose.Schema.ObjectId,
        ref: 'User',
        required: true,
        // No standalone `index: true` here — the compound { user, createdAt } and
        // the partial unread index below both lead with `user`, so a single-field
        // user index would be redundant (the compound is a usable prefix).
    },
    type: {
        type: String,
        required: true,
        enum: [
            'order_placed',
            'order_shipped',
            'order_delivered',
            'order_cancelled',
            'return_update',
            'promotion',
            'generic',
        ],
    },
    title: {
        type: String,
        required: [true, 'Notification title is required'],
        trim: true,
        maxlength: 120,
    },
    message: {
        type: String,
        required: [true, 'Notification message is required'],
        trim: true,
        maxlength: 500,
    },
    // Optional in-app deep link, e.g. '/order/<id>' or '/returns/<id>'. Relative
    // app path only — never an absolute/external URL. The producer that sets it
    // owns the XSS/open-redirect guard; the schema keeps it a plain string.
    link: {
        type: String,
        trim: true,
        maxlength: 300,
        default: null,
    },
    read: {
        type: Boolean,
        default: false,
    },
    // Set exactly when `read` flips false -> true. null while unread.
    readAt: {
        type: Date,
        default: null,
    },
    // Small, OPTIONAL denormalized bag of scalar ids for client deep-linking /
    // dedupe (e.g. { orderId, orderStatus }). SERVER-BUILT ONLY — never populated
    // from client input. Kept loose (Object) and bounded by convention to a few
    // scalars; do NOT grow it into an array or nested document (that reintroduces
    // the unbounded-growth problem at the field level).
    meta: {
        type: Object,
        default: () => ({}),
    },
    createdAt: {
        type: Date,
        default: Date.now,
    },
});

// Q1 — "list my notifications, newest first" (paginated feed). Equality on user +
// descending sort served by a single compound index (same shape as orderModel's
// { user: 1, createdAt: -1 }).
notificationSchema.index({ user: 1, createdAt: -1 });

// Q2/Q4 — unread badge count + "mark all read". PARTIAL index over ONLY unread
// docs (returnModel's partialFilterExpression precedent). This is the hot path
// (every page load / poll), so it gets a dedicated index — but because it only
// indexes read:false docs it stays tiny and SELF-PRUNES: marking a notification
// read removes its key. countDocuments({ user, read:false }) is an index-only count.
notificationSchema.index(
    { user: 1 },
    { partialFilterExpression: { read: false } }
);

// Q6 — retention sweep. TTL index auto-deletes documents 90 days after creation.
// expireAfterSeconds = 90 * 24 * 60 * 60 = 7776000.
notificationSchema.index(
    { createdAt: 1 },
    { expireAfterSeconds: 7776000 }
);

// Public JSON shape: `id` instead of `_id`, drop `__v` and the internal `meta`
// bag/`user` ref. This is the ONLY shape sent to the client for notifications,
// and the SSE `notification` frame reuses it so live and fetched rows are identical.
notificationSchema.methods.serialize = function () {
    return {
        id: this._id.toString(),
        type: this.type,
        title: this.title,
        message: this.message,
        link: this.link,
        read: this.read,
        readAt: this.readAt,
        createdAt: this.createdAt,
    };
};

module.exports = mongoose.model('Notification', notificationSchema);
