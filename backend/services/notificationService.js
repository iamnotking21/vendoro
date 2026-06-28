const Notification = require('../models/notificationModel');
const User = require('../models/userModel');
const { publishNotification, publishUnread } = require('../realtime/notificationEvents');

// Maps a notification `type` to the user-preference category that gates it.
// `generic` is intentionally ABSENT — it is the ungated escape hatch for must-see
// system messages and is always created in-app. `promotion` is gated by `promotions`.
const CATEGORY_FOR_TYPE = {
    order_placed: 'orderUpdates',
    order_shipped: 'orderUpdates',
    order_delivered: 'orderUpdates',
    order_cancelled: 'orderUpdates',
    return_update: 'returns',
    promotion: 'promotions',
};

// Persist + emit a single in-app notification, BEST-EFFORT.
// Contract (see F5 realtime/schema docs):
//   - MUST be called AFTER the parent write has committed (never inside a transaction).
//   - MUST NEVER throw into the caller — order placement / status update must succeed
//     even if notification persistence or emit fails. A lost notification is cosmetic;
//     a rolled-back order is not. Everything is wrapped in one top-level try/catch that
//     logs and returns null.
//
// Flow: (1) gate on the user's in-app preference for this type's category BEFORE any
// write/emit; (2) persist the Notification; (3) publish the serialized notification on
// the user's channel; (4) publish the recomputed absolute unread count so live badges
// (including other tabs) self-heal.
async function createNotification({ user, type, title, message, link, meta }) {
    try {
        const userId = user.toString();

        // Preference gating. 'generic' (and any future ungated type) has no category
        // and is always created. For gated categories, only `inApp === false` opts
        // out — absent/legacy prefs hydrate to the schema default (true), so existing
        // users keep receiving notifications with no migration.
        const category = CATEGORY_FOR_TYPE[type];
        if (category) {
            const u = await User.findById(userId)
                .select('notificationPreferences')
                .lean();
            const inApp = u && u.notificationPreferences
                && u.notificationPreferences[category]
                ? u.notificationPreferences[category].inApp
                : true;
            if (inApp === false) return null; // opted out: no persist, no emit
        }

        const doc = await Notification.create({
            user: userId,
            type,
            title,
            message,
            link,
            meta,
            read: false,
        });

        // Emit the public shape so the live frame is byte-identical to a row from
        // GET /notifications (same `id` lets the client dedupe against a refetch).
        publishNotification(userId, doc.serialize());

        // Recompute the authoritative unread total (index-only count over the partial
        // unread index) and push it so the badge updates without client arithmetic.
        const unreadCount = await Notification.countDocuments({ user: userId, read: false });
        publishUnread(userId, unreadCount);

        return doc;
    } catch (err) {
        // Failure isolation: a notification is an accessory to the parent action,
        // never a gate on it. Log and swallow — NEVER rethrow.
        console.log(`[notify] createNotification failed (${type}): ${err.message}`);
        return null;
    }
}

module.exports = { createNotification };
