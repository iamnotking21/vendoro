const jwt = require('jsonwebtoken');
const User = require('../../models/userModel');
const Product = require('../../models/productModel');
const Order = require('../../models/orderModel');

let seq = 0;
const next = () => seq++;

// --- Users -------------------------------------------------------------
// password defaults to 'password123' (>= 8 chars). It is select:false, so to
// assert login you pass a known password here and use it in the request.
async function createUser(overrides = {}) {
    const n = next();
    const { password = 'password123', ...rest } = overrides;
    return User.create({
        name: `User ${n}`,
        email: `user${n}@test.com`,
        gender: 'male',
        password,
        avatar: { public_id: `avatar_${n}`, url: `http://img.test/avatar_${n}.png` },
        role: 'user',
        ...rest,
    });
}

const createAdmin = (overrides = {}) => createUser({ role: 'admin', ...overrides });

// --- Products ----------------------------------------------------------
async function createProduct(overrides = {}) {
    const n = next();
    const { user, ...rest } = overrides;
    const owner = user || (await createAdmin())._id;
    return Product.create({
        name: `Product ${n}`,
        description: `Description ${n}`,
        highlights: ['highlight one'],
        specifications: [{ title: 'spec', description: 'value' }],
        price: 1000,
        cuttedPrice: 1500,
        images: [{ public_id: `prod_${n}`, url: `http://img.test/prod_${n}.png` }],
        brand: {
            name: `Brand ${n}`,
            logo: { public_id: `logo_${n}`, url: `http://img.test/logo_${n}.png` },
        },
        category: 'Electronics',
        stock: 50,
        warranty: 1,
        user: owner,
        ...rest,
    });
}

// --- Orders ------------------------------------------------------------
// Pass `user` (ObjectId) and optionally `orderItems`. Defaults build a valid
// single-line order with a unique paymentInfo.id (the unique index demands it).
async function createOrder(overrides = {}) {
    const n = next();
    const { user, orderItems, ...rest } = overrides;
    const buyer = user || (await createUser())._id;
    const items = orderItems || [
        {
            name: `Product ${n}`,
            price: 1000,
            quantity: 1,
            image: `http://img.test/prod_${n}.png`,
            product: (await createProduct())._id,
        },
    ];
    return Order.create({
        shippingInfo: {
            address: '123 Test St',
            city: 'Testville',
            state: 'TS',
            country: 'India',
            pincode: 123456,
            phoneNo: 9999999999,
        },
        orderItems: items,
        user: buyer,
        paymentInfo: { id: `pay_${n}_${Date.now()}`, status: 'succeeded' },
        paidAt: new Date(),
        totalPrice: items.reduce((t, i) => t + i.price * i.quantity, 0),
        ...rest,
    });
}

// --- Auth --------------------------------------------------------------
// Sign a JWT for a user the same way userModel.getJWTToken does, so it passes
// isAuthenticatedUser. Returns the raw token; attach it as the `token` cookie.
function tokenFor(user) {
    return jwt.sign({ id: user._id }, process.env.JWT_SECRET, {
        expiresIn: process.env.JWT_EXPIRE,
    });
}

// Convenience for supertest: .set('Cookie', cookieFor(user))
const cookieFor = (user) => [`token=${tokenFor(user)}`];

module.exports = {
    createUser,
    createAdmin,
    createProduct,
    createOrder,
    tokenFor,
    cookieFor,
};
