const crypto = require('crypto');
const GiftCard = require('../models/giftCardModel');
const asyncErrorHandler = require('../middlewares/asyncErrorHandler');
const ErrorHandler = require('../utils/errorHandler');

// DEMO BOUNDARY: gift-card balance is PLAY MONEY confined to this app's own order
// math. Redeeming only attaches ownership; it must NEVER trigger a real external
// payment, refund, or payout. Any future spend path MUST debit with a guarded
// atomic `$inc` (filter `balance: { $gte: amount }`), never read-modify-write.

// Public shape: expose `id`, never `_id`/`owner`/`__v`. `code` is select:false and
// is only shown on the OWNER's own listing / at issuance — never another user's.
const serialize = (g) => ({
    id: g._id,
    code: g.code,
    balance: g.balance,
    status: g.status,
    expiresAt: g.expiresAt,
});

// CSPRNG code generator. Crockford-style alphabet with no 0/1/I/O (unambiguous);
// 32 evenly divides 256 so there is no modulo bias. 20 chars over a 32-symbol
// alphabet ≈ 100 bits — not brute-forceable. Every char is inside the redeem
// shape-check class /^[0-9A-HJ-NP-Z]{16,32}$/.
const CODE_ALPHABET = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
function generateGiftCardCode(len = 20) {
    const bytes = crypto.randomBytes(len);
    let out = '';
    for (let i = 0; i < len; i++) {
        out += CODE_ALPHABET[bytes[i] % CODE_ALPHABET.length];
    }
    return out;
}

// GET /api/v1/gift-cards — list mine + total balance.
// Ownership: filter is `owner: req.user._id` (never accept an owner from the
// client). `.select('+code')` opts the bearer code in for the OWNER's own list.
exports.getMyGiftCards = asyncErrorHandler(async (req, res) => {
    const cards = await GiftCard.find({ owner: req.user._id })
        .select('+code')
        .sort({ createdAt: -1 })
        .lean();

    const totalBalance = cards.reduce((sum, c) => sum + (c.balance || 0), 0);

    res.status(200).json({
        success: true,
        count: cards.length,
        totalBalance,
        giftCards: cards.map(serialize),
    });
});

// POST /api/v1/gift-cards/redeem  { code } — claim a code.
// Atomic, race-safe, enumeration-resistant. Every failure path returns the SAME
// generic 400 (no oracle on existence/ownership/expiry/double-claim).
exports.redeemGiftCard = asyncErrorHandler(async (req, res, next) => {
    // String-coerce first (typeof-safe against { code: { $gt: '' } } injection),
    // then anchored shape-check before touching the DB.
    const code = String(req.body.code || '').trim().toUpperCase();
    if (!/^[0-9A-HJ-NP-Z]{16,32}$/.test(code)) {
        return next(new ErrorHandler('Invalid or already-used gift card', 400));
    }

    const now = new Date();

    // Atomic claim: only an UNCLAIMED, unexpired card with this code transitions
    // to claimed. Two requests racing the same code: exactly one matches
    // `owner: null, status: 'unclaimed'` and wins; the loser's filter no longer
    // matches → null → same generic error. No double-claim, no read-modify-write.
    const claimed = await GiftCard.findOneAndUpdate(
        { code, owner: null, status: 'unclaimed', expiresAt: { $gt: now } },
        { $set: { owner: req.user._id, status: 'active', redeemedAt: now } },
        { new: true }
    ).select('+code');

    if (!claimed) {
        // Generic: do not reveal whether the code never existed, is mistyped, is
        // already owned (by anyone, including the caller), or is expired.
        return next(new ErrorHandler('Invalid or already-used gift card', 400));
    }

    // Refreshed owner list for convenience (contract: returns the new card + list).
    const cards = await GiftCard.find({ owner: req.user._id })
        .select('+code')
        .sort({ createdAt: -1 })
        .lean();
    const totalBalance = cards.reduce((sum, c) => sum + (c.balance || 0), 0);

    res.status(201).json({
        success: true,
        giftCard: serialize(claimed),
        giftCards: cards.map(serialize),
        totalBalance,
    });
});

// POST /api/v1/admin/gift-cards/new  (authorizeRoles('admin')) — DEMO ENABLEMENT.
// Mirrors couponController.createCoupon: lets a demo mint a redeemable card. The
// full code is returned EXACTLY ONCE here (issuance) and never re-returned for
// another user. Balance is forced to equal initialBalance (controller invariant).
exports.createGiftCard = asyncErrorHandler(async (req, res, next) => {
    const initialBalance = Number(req.body.initialBalance);
    if (!Number.isInteger(initialBalance) || initialBalance < 1) {
        return next(new ErrorHandler('initialBalance must be a positive integer (rupees)', 400));
    }

    // Generate a non-guessable code server-side unless one is explicitly supplied
    // (a supplied code must still satisfy the redeem shape-check to be claimable).
    const code = req.body.code
        ? String(req.body.code).trim().toUpperCase()
        : generateGiftCardCode();

    // A supplied code must satisfy the SAME shape the redeem path requires,
    // otherwise an admin could mint a card that is permanently unredeemable.
    if (req.body.code && !/^[0-9A-HJ-NP-Z]{16,32}$/.test(code)) {
        return next(new ErrorHandler('Gift card code must be 16-32 chars using 2-9 and A-Z (excluding I, O)', 400));
    }

    // Default expiry 1 year out if not supplied; must be a valid future date.
    const expiresAt = req.body.expiresAt
        ? new Date(req.body.expiresAt)
        : new Date(Date.now() + 365 * 24 * 60 * 60 * 1000);
    if (Number.isNaN(expiresAt.getTime()) || expiresAt.getTime() <= Date.now()) {
        return next(new ErrorHandler('expiresAt must be a valid future date', 400));
    }

    const card = await GiftCard.create({
        code,
        initialBalance,
        balance: initialBalance, // invariant: balance == initialBalance at creation
        currency: 'INR',
        owner: null,
        status: 'unclaimed',
        expiresAt,
    });

    res.status(201).json({
        success: true,
        // Issuance response: include the full code so the demo operator can hand
        // it out. Whitelisted shape — owner/_id/__v never exposed.
        giftCard: {
            id: card._id,
            code: card.code,
            initialBalance: card.initialBalance,
            balance: card.balance,
            currency: card.currency,
            status: card.status,
            expiresAt: card.expiresAt,
        },
    });
});
