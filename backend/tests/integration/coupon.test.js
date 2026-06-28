// Integration tests for coupons (F2): admin CRUD, apply/preview, and redemption
// at order placement (newOrder transaction).
const request = require('supertest');
const app = require('../../app');
const db = require('../helpers/db');
const Coupon = require('../../models/couponModel');
const Cart = require('../../models/cartModel');
const Order = require('../../models/orderModel');
const { createUser, createAdmin, createProduct, cookieFor } = require('../helpers/factories');

beforeAll(() => db.connect());
afterEach(() => db.clear());
afterAll(() => db.close());

const future = () => new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
const past = () => new Date(Date.now() - 60 * 1000);

async function makeCoupon(over = {}) {
    const admin = await createAdmin();
    return Coupon.create({
        code: over.code || 'SAVE10',
        discountType: 'percentage',
        discountValue: 10,
        expiresAt: future(),
        createdBy: admin._id,
        ...over,
    });
}

// Seed the user's server cart with a product at a known subtotal.
async function seedCart(userId, price, qty) {
    const product = await createProduct({ price, stock: 100 });
    await Cart.create({
        user: userId,
        items: [{ product: product._id, quantity: qty, priceAtAdd: price }],
    });
    return product;
}

describe('Admin coupon CRUD', () => {
    it('lets an admin create, list, update, and delete a coupon', async () => {
        const admin = await createAdmin();
        const cookie = cookieFor(admin);

        const created = await request(app).post('/api/v1/admin/coupon/new').set('Cookie', cookie).send({
            code: 'welcome50',
            discountType: 'flat',
            discountValue: 50,
            expiresAt: future(),
        });
        expect(created.status).toBe(201);
        expect(created.body.coupon.code).toBe('WELCOME50'); // uppercased
        const id = created.body.coupon._id;

        const list = await request(app).get('/api/v1/admin/coupons').set('Cookie', cookie);
        expect(list.status).toBe(200);
        expect(list.body.coupons).toHaveLength(1);

        const upd = await request(app).put(`/api/v1/admin/coupon/${id}`).set('Cookie', cookie)
            .send({ discountValue: 75 });
        expect(upd.status).toBe(200);
        expect(upd.body.coupon.discountValue).toBe(75);

        const del = await request(app).delete(`/api/v1/admin/coupon/${id}`).set('Cookie', cookie);
        expect(del.status).toBe(200);
        expect(await Coupon.countDocuments()).toBe(0);
    });

    it('forbids non-admins from creating coupons', async () => {
        const user = await createUser();
        const res = await request(app).post('/api/v1/admin/coupon/new').set('Cookie', cookieFor(user))
            .send({ code: 'X', discountType: 'flat', discountValue: 10, expiresAt: future() });
        expect(res.status).toBe(403);
    });
});

describe('POST /api/v1/coupon/apply (preview)', () => {
    it('computes a percentage discount against the server cart subtotal', async () => {
        const user = await createUser();
        await seedCart(user._id, 1000, 2); // subtotal 2000
        await makeCoupon({ code: 'SAVE10', discountType: 'percentage', discountValue: 10 });

        const res = await request(app).post('/api/v1/coupon/apply').set('Cookie', cookieFor(user))
            .send({ code: 'save10' });

        expect(res.status).toBe(200);
        expect(res.body.subtotal).toBe(2000);
        expect(res.body.discountAmount).toBe(200);
        expect(res.body.payable).toBe(1800);
    });

    it('caps a percentage discount at maxDiscountAmount', async () => {
        const user = await createUser();
        await seedCart(user._id, 1000, 5); // subtotal 5000
        await makeCoupon({ code: 'BIG', discountType: 'percentage', discountValue: 50, maxDiscountAmount: 1000 });

        const res = await request(app).post('/api/v1/coupon/apply').set('Cookie', cookieFor(user))
            .send({ code: 'BIG' });
        expect(res.body.discountAmount).toBe(1000); // capped, not 2500
    });

    it('404s for an unknown code and 400s when below minCartValue', async () => {
        const user = await createUser();
        await seedCart(user._id, 100, 1); // subtotal 100
        await makeCoupon({ code: 'MIN500', minCartValue: 500 });

        const unknown = await request(app).post('/api/v1/coupon/apply').set('Cookie', cookieFor(user))
            .send({ code: 'NOPE' });
        expect(unknown.status).toBe(404);

        const tooSmall = await request(app).post('/api/v1/coupon/apply').set('Cookie', cookieFor(user))
            .send({ code: 'MIN500' });
        expect(tooSmall.status).toBe(400);
    });

    it('400s for an expired coupon', async () => {
        const user = await createUser();
        await seedCart(user._id, 1000, 1);
        await makeCoupon({ code: 'OLD', expiresAt: past(), startsAt: past() });

        const res = await request(app).post('/api/v1/coupon/apply').set('Cookie', cookieFor(user))
            .send({ code: 'OLD' });
        expect(res.status).toBe(400);
    });
});

describe('Coupon redemption at newOrder', () => {
    const orderBody = (product, couponCode) => ({
        shippingInfo: {
            address: '123 Test St', city: 'Testville', state: 'TS',
            country: 'India', pincode: 123456, phoneNo: 9999999999,
        },
        orderItems: [{ product: product._id, quantity: 2 }],
        paymentInfo: { id: `pay_${Date.now()}_${Math.floor(product.price)}`, status: 'succeeded' },
        couponCode,
    });

    it('discounts totalPrice and records the coupon on the order, incrementing usedCount', async () => {
        const user = await createUser();
        const product = await createProduct({ price: 1000, stock: 100 });
        const coupon = await makeCoupon({ code: 'SAVE10', discountType: 'percentage', discountValue: 10 });

        const res = await request(app).post('/api/v1/order/new').set('Cookie', cookieFor(user))
            .send(orderBody(product, 'save10'));

        expect(res.status).toBe(201);
        expect(res.body.order.totalPrice).toBe(1800); // 2000 - 10%
        expect(res.body.order.discountAmount).toBe(200);
        expect(res.body.order.couponCode).toBe('SAVE10');

        const fresh = await Coupon.findById(coupon._id);
        expect(fresh.usedCount).toBe(1);
    });

    it('rejects a second redemption beyond perUserLimit', async () => {
        const user = await createUser();
        const product = await createProduct({ price: 1000, stock: 100 });
        await makeCoupon({ code: 'ONCE', discountType: 'flat', discountValue: 100, perUserLimit: 1 });

        const first = await request(app).post('/api/v1/order/new').set('Cookie', cookieFor(user))
            .send(orderBody(product, 'ONCE'));
        expect(first.status).toBe(201);

        const second = await request(app).post('/api/v1/order/new').set('Cookie', cookieFor(user))
            .send(orderBody(product, 'ONCE'));
        expect(second.status).toBe(400);
        // No second order created for this user via the coupon path.
        expect(await Order.countDocuments({ user: user._id, couponCode: 'ONCE' })).toBe(1);
    });

    it('enforces the global usageLimit (no over-redemption)', async () => {
        const u1 = await createUser();
        const u2 = await createUser();
        const product = await createProduct({ price: 1000, stock: 100 });
        const coupon = await makeCoupon({ code: 'LIMIT1', discountType: 'flat', discountValue: 100, usageLimit: 1 });

        const r1 = await request(app).post('/api/v1/order/new').set('Cookie', cookieFor(u1))
            .send(orderBody(product, 'LIMIT1'));
        expect(r1.status).toBe(201);

        const r2 = await request(app).post('/api/v1/order/new').set('Cookie', cookieFor(u2))
            .send(orderBody(product, 'LIMIT1'));
        expect(r2.status).toBe(400);

        const fresh = await Coupon.findById(coupon._id);
        expect(fresh.usedCount).toBe(1);
    });

    it('places the order normally when no coupon is supplied', async () => {
        const user = await createUser();
        const product = await createProduct({ price: 1000, stock: 100 });

        const res = await request(app).post('/api/v1/order/new').set('Cookie', cookieFor(user))
            .send(orderBody(product, undefined));
        expect(res.status).toBe(201);
        expect(res.body.order.totalPrice).toBe(2000);
        expect(res.body.order.discountAmount).toBe(0);
        expect(res.body.order.couponCode).toBeNull();
    });
});
