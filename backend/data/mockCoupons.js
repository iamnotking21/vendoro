// ============================================================================
// TEST / DEV FIXTURE — NOT production data.
// Sample coupons used only by backend/devSeeder.js.
//
// `createdBy` (required ref -> User) is injected by devSeeder (seeded admin id).
// `expiresAt` is computed at seed time from `expiresInDays` so fixtures never go
// stale — couponModel requires expiresAt and the app rejects expired coupons.
// All codes are listed in CODES so devSeeder can clean up ONLY these on re-run.
// Mirrors couponModel field names/enums exactly (discountType, discountValue,
// minCartValue, maxDiscountAmount, usageLimit, perUserLimit).
// ============================================================================

const mockCoupons = [
    {
        code: 'WELCOME10',
        description: '10% off your first order (up to ₹500).',
        discountType: 'percentage',
        discountValue: 10,
        minCartValue: 1000,
        maxDiscountAmount: 500,
        expiresInDays: 30,
        isActive: true,
        usageLimit: 1000,
        perUserLimit: 1,
    },
    {
        code: 'FLAT250',
        description: 'Flat ₹250 off on orders above ₹2000.',
        discountType: 'flat',
        discountValue: 250,
        minCartValue: 2000,
        maxDiscountAmount: null,
        expiresInDays: 60,
        isActive: true,
        usageLimit: null,
        perUserLimit: 2,
    },
    {
        code: 'BIGBILLION',
        description: 'Big Billion Days — 15% off (up to ₹3000) on orders above ₹5000.',
        discountType: 'percentage',
        discountValue: 15,
        minCartValue: 5000,
        maxDiscountAmount: 3000,
        expiresInDays: 14,
        isActive: true,
        usageLimit: 500,
        perUserLimit: 1,
    },
    {
        code: 'EXPIREDTEST',
        description: 'Intentionally expired coupon for negative-path testing.',
        discountType: 'flat',
        discountValue: 100,
        minCartValue: 0,
        maxDiscountAmount: null,
        expiresInDays: -1, // already expired — exercises the "coupon expired" branch
        isActive: true,
        usageLimit: null,
        perUserLimit: 1,
    },
];

// Codes (uppercased like the model) used by devSeeder cleanup.
const CODES = mockCoupons.map((c) => c.code.toUpperCase());

module.exports = { mockCoupons, CODES };
