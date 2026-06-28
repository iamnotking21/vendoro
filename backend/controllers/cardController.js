const User = require('../models/userModel');
const asyncErrorHandler = require('../middlewares/asyncErrorHandler');
const ErrorHandler = require('../utils/errorHandler');

// ============================================================================
// SECURITY-CRITICAL — TOKEN-ONLY display vault.
// The full PAN (card number) and CVV are NEVER received or stored here. The
// client derives last4 + brand client-side and sends ONLY display tokens. This
// controller is the runtime enforcement of that contract:
//   1) assertNoForbiddenKeys()  — reject any body mentioning PAN/CVV/etc (first).
//   2) typeof-first allowlist validation (array/object-injection safe).
//   3) pick()/explicit build — only the six allowed fields are ever persisted.
// See docs/F5-wave3-vault-security.md §1, §2.
// ============================================================================

const MAX_CARDS = 10;

// brand allowlist matches the schema enum exactly so controller-accepted values
// can never fail schema validation on save. Matched case-insensitively, stored
// normalized (lowercase).
const BRAND_ALLOWLIST = new Set(['visa', 'mastercard', 'rupay', 'amex']);

// §1.2 — forbidden payment-data key names (normalized: lowercased, non-alphanumerics
// stripped). Presence of ANY at ANY depth => reject the whole request (do NOT
// strip-and-continue: a legitimate demo client never sends these).
const FORBIDDEN_CARD_KEYS = new Set([
    'number', 'cardnumber', 'card_number', 'pan', 'primaryaccountnumber',
    'cvv', 'cvc', 'cvv2', 'csc', 'cid', 'securitycode', 'security_code',
    'track', 'track1', 'track2', 'magstripe', 'magneticstripe', 'magnetic_stripe',
    'pin', 'fullexpiry', 'expiry', 'exp', 'iin', 'bin', 'emv', 'cryptogram', 'arqc', 'dukpt',
]);

// Recursively scan keys so a nested { meta: { cvv } } cannot smuggle data in.
// Throws a generic ErrorHandler (caught by asyncErrorHandler) — never echoes the
// offending key or value back.
function assertNoForbiddenKeys(obj, depth = 0) {
    if (depth > 6 || obj === null || typeof obj !== 'object') return;
    for (const key of Object.keys(obj)) {
        const norm = key.toLowerCase().replace(/[^a-z0-9]/g, '');
        if (FORBIDDEN_CARD_KEYS.has(norm)) {
            throw new ErrorHandler('Invalid payment data', 400);
        }
        assertNoForbiddenKeys(obj[key], depth + 1);
    }
}

// Public shape: expose `id`, never `_id`/`__v`. Whitelist explicitly (the contract
// is locked even though nothing sensitive is stored).
const serialize = (c) => ({
    id: c._id,
    brand: c.brand,
    last4: c.last4,
    expiryMonth: c.expiryMonth,
    expiryYear: c.expiryYear,
    holderName: c.holderName,
    isDefault: c.isDefault,
});

// Allowlist validation. typeof-FIRST everywhere (array/object injection class:
// `/^\d{4}$/.test(['1234'])` is true via coercion — the typeof gate stops it).
// Returns an error message string, or null when valid. NEVER truncates/slices a
// too-long value; an over-long last4 (e.g. a full PAN) is REJECTED outright.
function validateCard(body) {
    const { last4, brand, expiryMonth, expiryYear, holderName } = body;

    // last4: exact 4 digits, anchored. Reject longer — never slice (§2.2).
    if (typeof last4 !== 'string' || !/^\d{4}$/.test(last4)) {
        return 'last4 must be exactly 4 digits';
    }
    // brand: closed allowlist, case-insensitive.
    if (typeof brand !== 'string' || !BRAND_ALLOWLIST.has(brand.toLowerCase().trim())) {
        return 'Unsupported or missing card brand';
    }
    // expiryMonth: integer 1..12 (reject string "04", arrays, etc).
    if (!Number.isInteger(expiryMonth) || expiryMonth < 1 || expiryMonth > 12) {
        return 'Expiry month must be an integer between 1 and 12';
    }
    // expiryYear: integer, current year .. +25, upper-bounded.
    const now = new Date();
    const nowYear = now.getFullYear();
    const nowMonth = now.getMonth() + 1; // 1-based
    if (!Number.isInteger(expiryYear) || expiryYear < nowYear || expiryYear > nowYear + 25) {
        return 'Invalid expiry year';
    }
    // Combined "not in the past" — computed against server `now`.
    if (expiryYear === nowYear && expiryMonth < nowMonth) {
        return 'Card has expired';
    }
    // holderName: 1..60 after trim, letters/marks/space/.'- only (no digits).
    if (typeof holderName !== 'string') {
        return 'Please provide a valid card holder name';
    }
    const hn = holderName.trim();
    if (hn.length < 1 || hn.length > 60) {
        return 'Card holder name must be 1 to 60 characters';
    }
    if (!/^[\p{L}\p{M}.'\- ]+$/u.test(hn)) {
        return 'Card holder name contains invalid characters';
    }
    // §1.3 content sweep: reject any accepted string carrying a 12–19 digit run
    // (a PAN-shaped value hidden in an innocent field).
    if (/\b\d{12,19}\b/.test(last4) || /\b\d{12,19}\b/.test(hn)) {
        return 'Invalid payment data';
    }
    return null;
}

// Build the persisted object from EXACTLY the allowed fields (never spread
// req.body, so a stray forbidden field can never be written even if the reject
// guard were bypassed). Values are pre-validated; normalize brand + trim name.
const pick = (body) => ({
    last4: body.last4,
    brand: body.brand.toLowerCase().trim(),
    expiryMonth: body.expiryMonth,
    expiryYear: body.expiryYear,
    holderName: body.holderName.trim(),
});

// GET /api/v1/cards
exports.getCards = asyncErrorHandler(async (req, res) => {
    const user = await User.findById(req.user.id);
    res.status(200).json({
        success: true,
        cards: user.savedCards.map(serialize),
    });
});

// POST /api/v1/cards  { last4, brand, expiryMonth, expiryYear, holderName, isDefault? }
exports.addCard = asyncErrorHandler(async (req, res, next) => {
    // 1) FORBIDDEN-KEY GUARD FIRST — before any validation or DB access. Throws a
    //    generic 400 ("Invalid payment data") and propagates via asyncErrorHandler.
    assertNoForbiddenKeys(req.body);

    // 2) typeof-first allowlist validation.
    const error = validateCard(req.body);
    if (error) return next(new ErrorHandler(error, 400));

    const persisted = pick(req.body);

    const user = await User.findById(req.user.id);

    if (user.savedCards.length >= MAX_CARDS) {
        return next(new ErrorHandler(`You can save at most ${MAX_CARDS} cards`, 400));
    }
    // Dedupe on last4+brand+expiry tuple.
    const dup = user.savedCards.some((c) =>
        c.last4 === persisted.last4 &&
        c.brand === persisted.brand &&
        c.expiryMonth === persisted.expiryMonth &&
        c.expiryYear === persisted.expiryYear
    );
    if (dup) return next(new ErrorHandler('This card is already saved', 409));

    // First card is always default; an explicit isDefault clears the others.
    const makeDefault = user.savedCards.length === 0 || req.body.isDefault === true;
    if (makeDefault) user.savedCards.forEach((c) => { c.isDefault = false; });

    user.savedCards.push({ ...persisted, isDefault: makeDefault });
    await user.save();

    const created = user.savedCards[user.savedCards.length - 1];
    res.status(201).json({
        success: true,
        card: serialize(created),
        cards: user.savedCards.map(serialize),
    });
});

// DELETE /api/v1/cards/:id
// NOTE: there is intentionally NO update-of-card endpoint. last4/brand are
// immutable (avoids the masked-value round-trip trap, §2.4); to change a card,
// delete and re-add.
exports.deleteCard = asyncErrorHandler(async (req, res, next) => {
    const user = await User.findById(req.user.id);
    // Owner-scoped subdoc lookup: a foreign/unknown id isn't in THIS user's array
    // → null → generic 404 (no enumeration oracle, no IDOR).
    const card = user.savedCards.id(req.params.id);
    if (!card) return next(new ErrorHandler('Card not found', 404));

    const wasDefault = card.isDefault;
    user.savedCards.pull(card._id);

    if (wasDefault && user.savedCards.length > 0) {
        user.savedCards[0].isDefault = true;
    }
    await user.save();

    res.status(200).json({
        success: true,
        cards: user.savedCards.map(serialize),
    });
});

// PUT /api/v1/cards/:id/default
exports.setDefaultCard = asyncErrorHandler(async (req, res, next) => {
    const user = await User.findById(req.user.id);
    const card = user.savedCards.id(req.params.id);
    if (!card) return next(new ErrorHandler('Card not found', 404));

    user.savedCards.forEach((c) => { c.isDefault = false; });
    card.isDefault = true;
    await user.save();

    res.status(200).json({
        success: true,
        cards: user.savedCards.map(serialize),
    });
});
