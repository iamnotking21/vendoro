const express = require('express');

const {
    getMyGiftCards,
    redeemGiftCard,
    createGiftCard,
} = require('../controllers/giftCardController');
const {
    getUpis,
    addUpi,
    updateUpi,
    deleteUpi,
    setDefaultUpi,
} = require('../controllers/upiController');
const {
    getCards,
    addCard,
    deleteCard,
    setDefaultCard,
} = require('../controllers/cardController');
const { isAuthenticatedUser, authorizeRoles } = require('../middlewares/auth');
const { giftCardRedeemLimiter } = require('../middlewares/rateLimit');

const router = express.Router();

// ---- 3A Gift cards (user-scoped) ----
router.route('/gift-cards').get(isAuthenticatedUser, getMyGiftCards);
router.route('/gift-cards/redeem').post(isAuthenticatedUser, giftCardRedeemLimiter, redeemGiftCard);
// Admin-only demo issuance (mirrors /admin/coupon/new).
router.route('/admin/gift-cards/new').post(isAuthenticatedUser, authorizeRoles('admin'), createGiftCard);

// ---- 3B Saved UPI (user-scoped, full CRUD) ----
router.route('/upi')
    .get(isAuthenticatedUser, getUpis)
    .post(isAuthenticatedUser, addUpi);
router.route('/upi/:id')
    .put(isAuthenticatedUser, updateUpi)
    .delete(isAuthenticatedUser, deleteUpi);
router.route('/upi/:id/default').put(isAuthenticatedUser, setDefaultUpi);

// ---- 3C Saved cards (user-scoped; SECURITY-CRITICAL; no update-of-number) ----
router.route('/cards')
    .get(isAuthenticatedUser, getCards)
    .post(isAuthenticatedUser, addCard);
router.route('/cards/:id').delete(isAuthenticatedUser, deleteCard);
router.route('/cards/:id/default').put(isAuthenticatedUser, setDefaultCard);

module.exports = router;
