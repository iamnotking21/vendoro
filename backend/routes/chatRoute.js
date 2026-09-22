const express = require('express');
const fileUpload = require('express-fileupload');
const { isAuthenticatedUser, authorizeRoles } = require('../middlewares/auth');
const {
    chatSendLimiter,
    chatTypingLimiter,
    chatReportLimiter,
    chatUploadLimiter,
    chatAttachmentServeLimiter,
    chatLinkPreviewLimiter,
} = require('../middlewares/rateLimit');
const { UPLOAD_MAX_BYTES } = require('../utils/chatAttachmentValidation');

const {
    // customer (owner-scoped)
    findOrCreateConversation,
    listConversations,
    getConversation,
    getMessages,
    sendMessage,
    markRead,
    typing,
    reportConversation,
    reactToMessage,
    getLinkPreview,
    editMessage,
    deleteMessage,
    searchMessages,
    forwardMessage,
    setConversationState,
    deleteConversation,
    uploadAttachment,
    serveAttachment,
    // admin (shared Support identity)
    adminListConversations,
    adminGetConversation,
    adminGetMessages,
    adminSendMessage,
    adminMarkRead,
    adminTyping,
    adminUpdateConversation,
    adminReportConversation,
    adminSetConversationState,
    adminReactToMessage,
    adminEditMessage,
    adminDeleteMessage,
    adminSearchMessages,
    adminForwardMessage,
    adminUploadAttachment,
} = require('../controllers/chatController');

const router = express.Router();

// F9 real-time chat (FROZEN api contract docs/F9-chat-api-contract.md). Wired exactly
// like leadRoute: literal collection segments are declared before ':id' param routes so
// 'conversations' is never captured as an id (Express matches in declaration order).
// Customer routes are isAuthenticatedUser + owner-scoped in-controller; admin routes are
// isAuthenticatedUser + authorizeRoles('admin') (shared Support identity). send/typing
// carry their per-action rate-limit backstops (api §6); the global limiter already
// covers the whole /api/v1 surface. P1-A adds upload + serve routes (api §P1-A).

// F9 P1-A security F1 — the multipart parser is mounted HERE (route-level), NOT globally
// in app.js, and ONLY behind auth + the upload limiter, with a HARD per-file byte cap.
// `limits.fileSize` makes busboy STOP buffering past the cap (the RAM bound that fixes the
// unauthenticated buffering-DoS); a request that exceeds it is delivered to the handler
// with `file.truncated === true` (we 413 it there — see chatController.handleUpload). We
// use abortOnLimit:false (NOT the lib's self-aborting 413) specifically so the truncated
// upload still reaches our handler and gets the house `{success:false,message}` JSON
// envelope instead of express-fileupload's plain-text 413. The cap is the LARGER of the
// two class caps (the 25MB file cap); the per-class split (10MB image / 25MB file) stays
// in the post-parse enforceSizeCap. useTempFiles:false keeps bytes in req.files.file.data.
const chatUploadParser = fileUpload({
    limits: { fileSize: UPLOAD_MAX_BYTES },
    abortOnLimit: false,
    useTempFiles: false,
});

// ---- Customer endpoints (§3) -------------------------------------------------
router.route('/chat/conversations')
    .post(isAuthenticatedUser, findOrCreateConversation)   // §3.1 find-or-create
    .get(isAuthenticatedUser, listConversations);          // §3.2 list + search

router.route('/chat/conversations/:id')
    .get(isAuthenticatedUser, getConversation)             // §3.3 get one (404 no-leak)
    .delete(isAuthenticatedUser, deleteConversation);      // P1-D delete-for-me (soft)

router.route('/chat/conversations/:id/state')
    .patch(isAuthenticatedUser, setConversationState);     // P1-D pin / archive / mute (per-user)

router.route('/chat/conversations/:id/messages')
    .get(isAuthenticatedUser, getMessages)                 // §3.4 history (newest-first)
    .post(isAuthenticatedUser, chatSendLimiter, sendMessage); // §3.5 send (429 backstop)

router.route('/chat/conversations/:id/read')
    .post(isAuthenticatedUser, markRead);                  // §3.6 mark read (watermark)

router.route('/chat/conversations/:id/typing')
    .post(isAuthenticatedUser, chatTypingLimiter, typing); // §3.7 typing (ephemeral)

router.route('/chat/conversations/:id/report')
    .post(isAuthenticatedUser, chatReportLimiter, reportConversation); // §3.8 report -> ChatReport (429 backstop)

// P2-A search — literal '/messages/search' MUST precede the '/messages/:messageId' param
// route so 'search' is never captured as a messageId (Express matches in declaration order).
router.route('/chat/conversations/:id/messages/search')
    .get(isAuthenticatedUser, searchMessages);                        // P2-A search within a thread

router.route('/chat/conversations/:id/messages/:messageId')
    .patch(isAuthenticatedUser, chatSendLimiter, editMessage)          // P2 edit (429 backstop)
    .delete(isAuthenticatedUser, deleteMessage);                      // P2 delete-for-everyone

router.route('/chat/conversations/:id/messages/:messageId/reactions')
    .post(isAuthenticatedUser, chatSendLimiter, reactToMessage);       // P2 toggle reaction (429 backstop)

router.route('/chat/conversations/:id/messages/:messageId/forward')
    .post(isAuthenticatedUser, chatSendLimiter, forwardMessage);       // P2-C forward (it is a send → 429 backstop)

// ---- Link preview (P3) — SSRF-guarded; shared handler, both scopes (any authed user).
router.route('/chat/link-preview')
    .get(isAuthenticatedUser, chatLinkPreviewLimiter, getLinkPreview);
router.route('/admin/chat/link-preview')
    .get(isAuthenticatedUser, authorizeRoles('admin'), chatLinkPreviewLimiter, getLinkPreview);

// ---- Customer attachments (§P1-A) — literal collection route before the :id serve route.
// Parser sits AFTER auth + limiter so unauthenticated/throttled requests never buffer a byte.
router.route('/chat/attachments')
    .post(isAuthenticatedUser, chatUploadLimiter, chatUploadParser, uploadAttachment);   // §P1-A.1a upload

router.route('/chat/attachments/:id')
    .get(isAuthenticatedUser, chatAttachmentServeLimiter, serveAttachment); // §P1-A.6 IDOR-gated stream (customer + admin), 429 backstop

// ---- Admin endpoints (§4) — shared Support identity --------------------------
router.route('/admin/chat/conversations')
    .get(isAuthenticatedUser, authorizeRoles('admin'), adminListConversations); // §4.1 inbox

router.route('/admin/chat/conversations/:id')
    .get(isAuthenticatedUser, authorizeRoles('admin'), adminGetConversation)    // §4.2 get any
    .patch(isAuthenticatedUser, authorizeRoles('admin'), adminUpdateConversation); // §4.7 close/reopen/block

router.route('/admin/chat/conversations/:id/state')
    .patch(isAuthenticatedUser, authorizeRoles('admin'), adminSetConversationState); // P2 admin pin/archive

router.route('/admin/chat/conversations/:id/messages')
    .get(isAuthenticatedUser, authorizeRoles('admin'), adminGetMessages)        // §4.3 history
    .post(isAuthenticatedUser, authorizeRoles('admin'), chatSendLimiter, adminSendMessage); // §4.4 reply

router.route('/admin/chat/conversations/:id/read')
    .post(isAuthenticatedUser, authorizeRoles('admin'), adminMarkRead);         // §4.5 mark read

router.route('/admin/chat/conversations/:id/typing')
    .post(isAuthenticatedUser, authorizeRoles('admin'), chatTypingLimiter, adminTyping); // §4.6 typing

router.route('/admin/chat/conversations/:id/report')
    .post(isAuthenticatedUser, authorizeRoles('admin'), chatReportLimiter, adminReportConversation); // §4.8 report (429 backstop)

router.route('/admin/chat/conversations/:id/messages/search')
    .get(isAuthenticatedUser, authorizeRoles('admin'), adminSearchMessages); // P2-A search any thread

router.route('/admin/chat/conversations/:id/messages/:messageId')
    .patch(isAuthenticatedUser, authorizeRoles('admin'), chatSendLimiter, adminEditMessage)   // P2 edit support msg
    .delete(isAuthenticatedUser, authorizeRoles('admin'), adminDeleteMessage);                // P2 moderate (delete any)

router.route('/admin/chat/conversations/:id/messages/:messageId/reactions')
    .post(isAuthenticatedUser, authorizeRoles('admin'), chatSendLimiter, adminReactToMessage); // P2 toggle reaction

router.route('/admin/chat/conversations/:id/messages/:messageId/forward')
    .post(isAuthenticatedUser, authorizeRoles('admin'), chatSendLimiter, adminForwardMessage); // P2-C forward (same-customer)

// ---- Admin attachments (§P1-A.1b) — parser AFTER auth + role gate + limiter --------------
router.route('/admin/chat/attachments')
    .post(isAuthenticatedUser, authorizeRoles('admin'), chatUploadLimiter, chatUploadParser, adminUploadAttachment); // §P1-A.1b upload

module.exports = router;
