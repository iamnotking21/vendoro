const express = require('express');
const {
    listNotifications,        // GET    /notifications
    getUnreadCount,           // GET    /notifications/unread-count
    markRead,                 // PATCH  /notifications/:id/read
    markAllRead,              // PUT    /notifications/read-all
    deleteNotification,       // DELETE /notifications/:id
    getPreferences,           // GET    /notifications/preferences
    updatePreferences,        // PUT    /notifications/preferences
} = require('../controllers/notificationController');
// streamNotifications lives in streamController so it shares the private openStream()
// + the single per-user `activeStreams` cap (see streamController for the rationale).
const { streamNotifications } = require('../controllers/streamController');
const { isAuthenticatedUser } = require('../middlewares/auth');

const router = express.Router();

// --- literal paths FIRST (load-bearing): must precede '/notifications/:id', or
//     Express captures `unread-count`, `read-all`, `preferences`, `stream` as :id ---
router.route('/notifications').get(isAuthenticatedUser, listNotifications);
router.route('/notifications/unread-count').get(isAuthenticatedUser, getUnreadCount);
router.route('/notifications/read-all').put(isAuthenticatedUser, markAllRead);
router.route('/notifications/stream').get(isAuthenticatedUser, streamNotifications);
router.route('/notifications/preferences')
    .get(isAuthenticatedUser, getPreferences)
    .put(isAuthenticatedUser, updatePreferences);

// --- parameterized paths LAST ---
router.route('/notifications/:id/read').patch(isAuthenticatedUser, markRead);
router.route('/notifications/:id').delete(isAuthenticatedUser, deleteNotification);

module.exports = router;
