const express = require('express');
const {
    isAuthenticatedUser,
    authorizeRoles,
    attachUserIfPresent,
} = require('../middlewares/auth');

const {
    applyAsSeller,
    getMySellerApplications,
    getAllSellerApplications,
} = require('../controllers/sellerController');

const {
    createTicket,
    getMyTickets,
    getTicket,
    replyToTicket,
} = require('../controllers/supportController');

const {
    createAdLead,
    getAllAdLeads,
} = require('../controllers/adLeadController');

const router = express.Router();

// 3D — Sell on Flipkart (SellerApplication)
// Create is optional-auth: anonymous allowed, linked to the user iff a valid token.
router.route('/seller/apply').post(attachUserIfPresent, applyAsSeller);
router.route('/seller/applications/mine').get(isAuthenticatedUser, getMySellerApplications);
router.route('/admin/seller/applications')
    .get(isAuthenticatedUser, authorizeRoles('admin'), getAllSellerApplications);

// 3E — 24x7 Customer Care (SupportTicket) — always authenticated, owner-scoped.
// NOTE on route ordering: the literal '/support/tickets' collection routes are
// declared before the '/support/tickets/:id' param route, so '/tickets' never
// gets captured as an id. (Express matches in declaration order.)
router.route('/support/tickets')
    .post(isAuthenticatedUser, createTicket)
    .get(isAuthenticatedUser, getMyTickets);
router.route('/support/tickets/:id').get(isAuthenticatedUser, getTicket);
router.route('/support/tickets/:id/reply').post(isAuthenticatedUser, replyToTicket);

// 3F — Advertise (AdLead)
router.route('/advertise/leads').post(attachUserIfPresent, createAdLead);
router.route('/admin/advertise/leads')
    .get(isAuthenticatedUser, authorizeRoles('admin'), getAllAdLeads);

module.exports = router;
