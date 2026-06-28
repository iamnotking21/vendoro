// Integration tests for F4 — cancellations, returns (RMA), and refunds.
const request = require('supertest');
const app = require('../../app');
const db = require('../helpers/db');
const Order = require('../../models/orderModel');
const Product = require('../../models/productModel');
const Return = require('../../models/returnModel');
const { createUser, createAdmin, createProduct, createOrder, cookieFor } = require('../helpers/factories');

beforeAll(() => db.connect());
afterEach(() => db.clear());
afterAll(() => db.close());

// Build a delivered order owned by `user` containing `product` at `qty`.
async function deliveredOrder(user, product, qty = 2, deliveredAt = new Date()) {
    return createOrder({
        user: user._id,
        orderItems: [{
            name: product.name, price: product.price, quantity: qty,
            image: 'http://img.test/p.png', product: product._id,
        }],
        orderStatus: 'Delivered',
        deliveredAt,
    });
}

describe('F4 — cancel (pre-ship)', () => {
    it('cancels a Processing order and records a prepaid refund intent', async () => {
        const user = await createUser();
        const order = await createOrder({ user: user._id, orderStatus: 'Processing' });

        const res = await request(app).put(`/api/v1/order/${order._id}/cancel`).set('Cookie', cookieFor(user));

        expect(res.status).toBe(200);
        expect(res.body.order.orderStatus).toBe('Cancelled');
        expect(res.body.order.cancelledAt).toBeTruthy();
        expect(res.body.order.refund.status).toBe('Pending'); // prepaid -> gateway refund intent
        expect(res.body.order.refund.amount).toBe(order.totalPrice);
    });

    it('refuses to cancel once shipped', async () => {
        const user = await createUser();
        const order = await createOrder({ user: user._id, orderStatus: 'Shipped' });
        const res = await request(app).put(`/api/v1/order/${order._id}/cancel`).set('Cookie', cookieFor(user));
        expect(res.status).toBe(400);
    });

    it('does not let a non-owner cancel (404)', async () => {
        const owner = await createUser();
        const other = await createUser();
        const order = await createOrder({ user: owner._id, orderStatus: 'Processing' });
        const res = await request(app).put(`/api/v1/order/${order._id}/cancel`).set('Cookie', cookieFor(other));
        expect(res.status).toBe(404);
    });
});

describe('F4 — request return (post-delivery)', () => {
    it('creates a return for a delivered order within the window', async () => {
        const user = await createUser();
        const product = await createProduct({ stock: 10 });
        const order = await deliveredOrder(user, product);

        const res = await request(app).post(`/api/v1/order/${order._id}/return`).set('Cookie', cookieFor(user))
            .send({ reason: 'Damaged on arrival' });

        expect(res.status).toBe(201);
        expect(res.body.return.status).toBe('Requested');

        const fresh = await Order.findById(order._id);
        expect(fresh.orderStatus).toBe('Return-Requested');
        expect(fresh.activeReturn).toBeTruthy();
    });

    it('rejects a return for a non-delivered order', async () => {
        const user = await createUser();
        const order = await createOrder({ user: user._id, orderStatus: 'Processing' });
        const res = await request(app).post(`/api/v1/order/${order._id}/return`).set('Cookie', cookieFor(user))
            .send({ reason: 'changed mind' });
        expect(res.status).toBe(400);
    });

    it('rejects a return after the window has passed', async () => {
        const user = await createUser();
        const product = await createProduct();
        const old = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000); // 30 days ago
        const order = await deliveredOrder(user, product, 1, old);
        const res = await request(app).post(`/api/v1/order/${order._id}/return`).set('Cookie', cookieFor(user))
            .send({ reason: 'too late' });
        expect(res.status).toBe(400);
    });

    it('requires a reason', async () => {
        const user = await createUser();
        const product = await createProduct();
        const order = await deliveredOrder(user, product);
        const res = await request(app).post(`/api/v1/order/${order._id}/return`).set('Cookie', cookieFor(user))
            .send({});
        expect(res.status).toBe(400);
    });
});

describe('F4 — admin process return', () => {
    it('approve restores stock, refunds, and marks the order Returned', async () => {
        const user = await createUser();
        const admin = await createAdmin();
        const product = await createProduct({ stock: 10 });
        const order = await deliveredOrder(user, product, 3); // qty 3

        const req1 = await request(app).post(`/api/v1/order/${order._id}/return`).set('Cookie', cookieFor(user))
            .send({ reason: 'Defective' });
        const returnId = req1.body.return._id;

        const res = await request(app).put(`/api/v1/admin/return/${returnId}`).set('Cookie', cookieFor(admin))
            .send({ action: 'approve' });

        expect(res.status).toBe(200);
        expect(res.body.return.status).toBe('Approved');
        expect(res.body.return.refundAmount).toBe(order.totalPrice);

        const freshOrder = await Order.findById(order._id);
        expect(freshOrder.orderStatus).toBe('Returned');
        expect(freshOrder.refund.amount).toBe(order.totalPrice);

        // Stock restored by the returned quantity (10 + 3).
        const freshProduct = await Product.findById(product._id);
        expect(freshProduct.stock).toBe(13);
    });

    it('reject reverts the order to Delivered and does not touch stock', async () => {
        const user = await createUser();
        const admin = await createAdmin();
        const product = await createProduct({ stock: 10 });
        const order = await deliveredOrder(user, product, 2);

        const req1 = await request(app).post(`/api/v1/order/${order._id}/return`).set('Cookie', cookieFor(user))
            .send({ reason: 'Just because' });
        const returnId = req1.body.return._id;

        const res = await request(app).put(`/api/v1/admin/return/${returnId}`).set('Cookie', cookieFor(admin))
            .send({ action: 'reject' });

        expect(res.status).toBe(200);
        const freshOrder = await Order.findById(order._id);
        expect(freshOrder.orderStatus).toBe('Delivered');
        expect(freshOrder.activeReturn).toBeNull();

        const freshProduct = await Product.findById(product._id);
        expect(freshProduct.stock).toBe(10); // unchanged
    });

    it('forbids a non-admin from processing returns', async () => {
        const user = await createUser();
        const product = await createProduct();
        const order = await deliveredOrder(user, product);
        const req1 = await request(app).post(`/api/v1/order/${order._id}/return`).set('Cookie', cookieFor(user))
            .send({ reason: 'x' });

        const res = await request(app).put(`/api/v1/admin/return/${req1.body.return._id}`).set('Cookie', cookieFor(user))
            .send({ action: 'approve' });
        expect(res.status).toBe(403);
    });

    it('lists returns for an admin', async () => {
        const user = await createUser();
        const admin = await createAdmin();
        const product = await createProduct();
        const order = await deliveredOrder(user, product);
        await request(app).post(`/api/v1/order/${order._id}/return`).set('Cookie', cookieFor(user))
            .send({ reason: 'list me' });

        const res = await request(app).get('/api/v1/admin/returns').set('Cookie', cookieFor(admin));
        expect(res.status).toBe(200);
        expect(res.body.returns).toHaveLength(1);
    });
});
