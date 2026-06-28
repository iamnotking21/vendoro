const Notification = require('../models/notificationModel');
const User = require('../models/userModel');
const asyncErrorHandler = require('../middlewares/asyncErrorHandler');
const ErrorHandler = require('../utils/errorHandler');
const { publishUnread } = require('../realtime/notificationEvents');

// List pagination bounds (API doc §3.1): default 20, hard cap 50. Above-cap values
// are CLAMPED (not rejected) to keep the badge/list cheap.
const DEFAULT_LIMIT = 20;
const MAX_LIMIT = 50;

// Preference write contract (API doc §3.6 + schema doc §3): the body is a partial,
// nested map { <category>: { inApp?, email? } }. These whitelists are the contract —
// any key outside them is a 400, so a PUT can NEVER set an arbitrary field, and the
// field-scoped $set below provably cannot touch name/email/password/role/tokenVersion.
const PREF_CATEGORIES = ['orderUpdates', 'promotions', 'returns'];
const PREF_CHANNELS = ['inApp', 'email'];

// Mirror the schema defaults so even a partially-populated / legacy doc serializes
// to the documented baseline (all inApp on, email off).
function serializePreferences(prefs) {
    const p = prefs || {};
    const cat = (c) => ({
        inApp: c && typeof c.inApp === 'boolean' ? c.inApp : true,
        email: c && typeof c.email === 'boolean' ? c.email : false,
    });
    return {
        orderUpdates: cat(p.orderUpdates),
        promotions: cat(p.promotions),
        returns: cat(p.returns),
    };
}

// GET /api/v1/notifications — list mine (paginated, newest-first). §3.1
exports.listNotifications = asyncErrorHandler(async (req, res, next) => {
    const userId = req.user._id;

    let page = Number(req.query.page) || 1;
    if (!Number.isInteger(page) || page < 1) page = 1; // a negative skip would 500
    let limit = Number(req.query.limit) || DEFAULT_LIMIT;
    if (!Number.isFinite(limit) || limit < 1) limit = DEFAULT_LIMIT;
    if (limit > MAX_LIMIT) limit = MAX_LIMIT; // clamp, don't reject

    // `unread=true` filters to unread only; any other value returns all.
    const unreadOnly = req.query.unread === 'true';
    const filter = { user: userId };
    if (unreadOnly) filter.read = false;

    // totalCount tracks the ACTIVE filter; unreadCount is always the GLOBAL unread
    // total (independent of ?unread / page), so the badge stays authoritative.
    const [notifications, totalCount, unreadCount] = await Promise.all([
        Notification.find(filter)
            .sort({ createdAt: -1 })
            .skip((page - 1) * limit)
            .limit(limit),
        Notification.countDocuments(filter),
        Notification.countDocuments({ user: userId, read: false }),
    ]);

    res.status(200).json({
        success: true,
        count: notifications.length, // items on THIS page (task-mandated)
        unreadCount,
        page,
        limit,
        totalCount,
        notifications: notifications.map((n) => n.serialize()),
    });
});

// GET /api/v1/notifications/unread-count — cheap badge poll. §3.2
exports.getUnreadCount = asyncErrorHandler(async (req, res, next) => {
    // Index-only count over the partial unread index — no document hydration.
    const unreadCount = await Notification.countDocuments({ user: req.user._id, read: false });
    res.status(200).json({ success: true, unreadCount });
});

// PATCH /api/v1/notifications/:id/read — mark one read (owner-only). §3.3
exports.markRead = asyncErrorHandler(async (req, res, next) => {
    // Ownership-scoped query: a foreign/missing id yields null -> 404 (never 403),
    // so existence is not leaked. Invalid (non-ObjectId) id is a 400 via the global
    // CastError handler upstream.
    const notification = await Notification.findOne({ _id: req.params.id, user: req.user._id });
    if (!notification) {
        return next(new ErrorHandler("Notification not found", 404));
    }

    // Idempotent: set readAt only on the first false->true transition.
    if (!notification.read) {
        notification.read = true;
        notification.readAt = Date.now();
        await notification.save();
    }

    const unreadCount = await Notification.countDocuments({ user: req.user._id, read: false });
    // Self-heal other live tabs' badges (read-elsewhere). Best-effort.
    publishUnread(req.user._id.toString(), unreadCount);

    res.status(200).json({
        success: true,
        notification: notification.serialize(),
        unreadCount,
    });
});

// PUT /api/v1/notifications/read-all — mark all my unread as read. §3.4
exports.markAllRead = asyncErrorHandler(async (req, res, next) => {
    // One updateMany over the partial unread set — no per-doc loop. Idempotent: with
    // zero unread it returns { unreadCount: 0, modifiedCount: 0 }.
    const result = await Notification.updateMany(
        { user: req.user._id, read: false },
        { $set: { read: true, readAt: Date.now() } }
    );

    publishUnread(req.user._id.toString(), 0);

    res.status(200).json({
        success: true,
        unreadCount: 0, // invariant after read-all
        modifiedCount: result.modifiedCount ?? result.nModified ?? 0,
    });
});

// DELETE /api/v1/notifications/:id — delete one (owner-only). §3.5
exports.deleteNotification = asyncErrorHandler(async (req, res, next) => {
    // Ownership-scoped delete: foreign/missing id -> null -> 404. Returns the
    // mutated row count so we know whether anything was removed.
    const notification = await Notification.findOneAndDelete({ _id: req.params.id, user: req.user._id });
    if (!notification) {
        return next(new ErrorHandler("Notification not found", 404));
    }

    // Recompute in case the deleted notification was unread.
    const unreadCount = await Notification.countDocuments({ user: req.user._id, read: false });
    publishUnread(req.user._id.toString(), unreadCount);

    res.status(200).json({ success: true, unreadCount });
});

// GET /api/v1/notifications/preferences — read my prefs. §3.6 GET
exports.getPreferences = asyncErrorHandler(async (req, res, next) => {
    // req.user is the full hydrated doc, so legacy users without the field still
    // resolve the schema defaults. Serialize to the flat, channel-honest shape.
    res.status(200).json({
        success: true,
        preferences: serializePreferences(req.user.notificationPreferences),
    });
});

// PUT /api/v1/notifications/preferences — partial merge update. §3.6 PUT
exports.updatePreferences = asyncErrorHandler(async (req, res, next) => {
    const body = req.body;
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
        return next(new ErrorHandler("No preferences provided", 400));
    }

    const categories = Object.keys(body);
    if (categories.length === 0) {
        return next(new ErrorHandler("No preferences provided", 400));
    }

    // Build a field-scoped $set of ONLY `notificationPreferences.<category>.<channel>`
    // paths from validated keys. This is the guardrail: the write provably cannot
    // mutate any sibling user field (name/email/password/role/tokenVersion).
    const update = {};
    for (const category of categories) {
        if (!PREF_CATEGORIES.includes(category)) {
            return next(new ErrorHandler(`Unknown preference: ${category}`, 400));
        }
        const channels = body[category];
        if (!channels || typeof channels !== 'object' || Array.isArray(channels)) {
            return next(new ErrorHandler(`Preference ${category} must be an object`, 400));
        }
        const channelKeys = Object.keys(channels);
        if (channelKeys.length === 0) {
            return next(new ErrorHandler(`Preference ${category} has no channels`, 400));
        }
        for (const channel of channelKeys) {
            if (!PREF_CHANNELS.includes(channel)) {
                return next(new ErrorHandler(`Unknown channel: ${channel}`, 400));
            }
            if (typeof channels[channel] !== 'boolean') {
                return next(new ErrorHandler(`Preference ${category}.${channel} must be a boolean`, 400));
            }
            update[`notificationPreferences.${category}.${channel}`] = channels[channel];
        }
    }

    const user = await User.findByIdAndUpdate(
        req.user._id,
        { $set: update },
        { new: true, runValidators: true }
    ).select('notificationPreferences');

    res.status(200).json({
        success: true,
        preferences: serializePreferences(user.notificationPreferences),
    });
});
