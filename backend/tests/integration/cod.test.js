// Integration tests for F3 — Cash on Delivery + payment method handling.
const request = require('supertest');
const app = require('../../app');
const db = require('../helpers/db');
const Order = require('../../models/orderModel');
const { createUser, createAdmin, createProduct, cookieFor } = require('../helpers/factories');

beforeAll(() => db.connect());
afterEach(() => db.clear());
afterAll(() => db.close());

const shippingInfo = {
    address: '123 Test St', city: 'Testville', state: 'TS',
    country: 'India', pincode: 123456, phoneNo: 9999999999,
};

const codBody = (product, key) => ({
    shippingInfo,
    orderItems: [{ product: product._id, quantity: 2 }],
    paymentMethod: 'COD',
    paymentInfo: { id: key },
});

describe('F3 — COD order creation', () => {
    it('creates a COD order with namespaced id, COD-Pending status, and no paidAt', async () => {
        const user = await createUser();
        const product = await createProduct({ price: 1000, stock: 100 });

        const res = await request(app).post('/api/v1/order/new').set('Cookie', cookieFor(user))
            .send(codBody(product, 'checkout-key-1'));

        expect(res.status).toBe(201);
        expect(res.body.order.paymentMethod).toBe('COD');
        expect(res.body.order.paymentInfo.id).toBe('COD_checkout-key-1');
        expect(res.body.order.paymentInfo.status).toBe('COD-Pending');
        expect(res.body.order.paidAt).toBeUndefined();
        expect(res.body.order.totalPrice).toBe(2000);
    });

    it('is idempotent on the client key (double-submit -> Already Placed)', async () => {
        const user = await createUser();
        const product = await createProduct({ price: 1000, stock: 100 });
        const cookie = cookieFor(user);

        const first = await request(app).post('/api/v1/order/new').set('Cookie', cookie)
            .send(codBody(product, 'same-key'));
        expect(first.status).toBe(201);

        const second = await request(app).post('/api/v1/order/new').set('Cookie', cookie)
            .send(codBody(product, 'same-key'));
        expect(second.status).toBe(400);
        expect(await Order.countDocuments()).toBe(1);
    });

    it('rejects COD above the eligibility cap', async () => {
        const prev = process.env.COD_MAX_AMOUNT;
        process.env.COD_MAX_AMOUNT = '1000';
        try {
            const user = await createUser();
            const product = await createProduct({ price: 1000, stock: 100 }); // 2 x 1000 = 2000 > cap
            const res = await request(app).post('/api/v1/order/new').set('Cookie', cookieFor(user))
                .send(codBody(product, 'big-cod'));
            expect(res.status).toBe(400);
            expect(await Order.countDocuments()).toBe(0);
        } finally {
            process.env.COD_MAX_AMOUNT = prev;
        }
    });

    it('rejects an invalid payment method', async () => {
        const user = await createUser();
        const product = await createProduct();
        const res = await request(app).post('/api/v1/order/new').set('Cookie', cookieFor(user))
            .send({ shippingInfo, orderItems: [{ product: product._id, quantity: 1 }], paymentMethod: 'BITCOIN', paymentInfo: { id: 'x' } });
        expect(res.status).toBe(400);
    });
});

describe('F3 — prepaid path unchanged', () => {
    it('defaults to PAYTM and sets paidAt', async () => {
        const user = await createUser();
        const product = await createProduct({ price: 500, stock: 10 });
        const res = await request(app).post('/api/v1/order/new').set('Cookie', cookieFor(user))
            .send({
                shippingInfo,
                orderItems: [{ product: product._id, quantity: 1 }],
                paymentInfo: { id: `pay_${Date.now()}`, status: 'TXN_SUCCESS' },
            });
        expect(res.status).toBe(201);
        expect(res.body.order.paymentMethod).toBe('PAYTM');
        expect(res.body.order.paidAt).toBeTruthy();
        expect(res.body.order.paymentInfo.status).toBe('TXN_SUCCESS');
    });
});

describe('F3 — COD reconcile on delivery', () => {
    it('marks COD-Paid and sets paidAt when admin delivers', async () => {
        const user = await createUser();
        const admin = await createAdmin();
        const product = await createProduct({ price: 1000, stock: 100 });

        const created = await request(app).post('/api/v1/order/new').set('Cookie', cookieFor(user))
            .send(codBody(product, 'deliver-me'));
        const orderId = created.body.order._id;

        const del = await request(app).put(`/api/v1/admin/order/${orderId}`).set('Cookie', cookieFor(admin))
            .send({ status: 'Delivered' });
        expect(del.status).toBe(200);

        const order = await Order.findById(orderId);
        expect(order.paymentInfo.status).toBe('COD-Paid');
        expect(order.paidAt).toBeTruthy();
        expect(order.orderStatus).toBe('Delivered');
    });
});
