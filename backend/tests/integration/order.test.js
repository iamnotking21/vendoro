const mongoose = require('mongoose');
const request = require('supertest');

const app = require('../../app');
const db = require('../helpers/db');
const {
    createUser,
    createAdmin,
    createProduct,
    createOrder,
    cookieFor,
} = require('../helpers/factories');

const Order = require('../../models/orderModel');
const Product = require('../../models/productModel');
// Globally mocked in tests/setup.js — requiring it here gives us the jest.fn().
const sendEmail = require('../../utils/sendEmail');

// A syntactically valid ObjectId that is guaranteed not to exist in the DB.
const missingId = () => new mongoose.Types.ObjectId().toString();

beforeAll(() => db.connect());
afterEach(() => db.clear());
afterAll(() => db.close());

describe('Order routes', () => {
    // ------------------------------------------------------------------
    // newOrder — POST /api/v1/order/new  (auth user)
    // ------------------------------------------------------------------
    describe('newOrder (POST /api/v1/order/new)', () => {
        it('400 when orderItems is missing', async () => {
            const user = await createUser();

            const res = await request(app)
                .post('/api/v1/order/new')
                .set('Cookie', cookieFor(user))
                .send({ paymentInfo: { id: 'pay_x', status: 'succeeded' } });

            expect(res.status).toBe(400);
            expect(res.body.message).toBe('No order items');
        });

        it('400 when orderItems is an empty array', async () => {
            const user = await createUser();

            const res = await request(app)
                .post('/api/v1/order/new')
                .set('Cookie', cookieFor(user))
                .send({ orderItems: [], paymentInfo: { id: 'pay_x' } });

            expect(res.status).toBe(400);
            expect(res.body.message).toBe('No order items');
        });

        it('400 when paymentInfo.id is missing', async () => {
            const user = await createUser();
            const product = await createProduct();

            const res = await request(app)
                .post('/api/v1/order/new')
                .set('Cookie', cookieFor(user))
                .send({
                    orderItems: [{ product: product._id.toString(), quantity: 1 }],
                    paymentInfo: {},
                });

            expect(res.status).toBe(400);
            expect(res.body.message).toBe('Payment information is required');
        });

        it('400 "Order Already Placed" when an order with the same paymentInfo.id exists (idempotency)', async () => {
            const user = await createUser();
            const product = await createProduct();
            // Seed an existing order on a known payment id.
            await createOrder({ user: user._id, paymentInfo: { id: 'pay_dup', status: 'succeeded' } });

            const res = await request(app)
                .post('/api/v1/order/new')
                .set('Cookie', cookieFor(user))
                .send({
                    orderItems: [{ product: product._id.toString(), quantity: 1 }],
                    paymentInfo: { id: 'pay_dup', status: 'succeeded' },
                });

            expect(res.status).toBe(400);
            expect(res.body.message).toBe('Order Already Placed');
        });

        it('404 when a referenced product id is unknown', async () => {
            const user = await createUser();
            const unknown = missingId();

            const res = await request(app)
                .post('/api/v1/order/new')
                .set('Cookie', cookieFor(user))
                .send({
                    orderItems: [{ product: unknown, quantity: 1 }],
                    paymentInfo: { id: 'pay_unknown', status: 'succeeded' },
                });

            expect(res.status).toBe(404);
            expect(res.body.message).toBe(`Product not found: ${unknown}`);
        });

        it('400 on invalid quantity (0)', async () => {
            const user = await createUser();
            const product = await createProduct();

            const res = await request(app)
                .post('/api/v1/order/new')
                .set('Cookie', cookieFor(user))
                .send({
                    orderItems: [{ product: product._id.toString(), quantity: 0 }],
                    paymentInfo: { id: 'pay_q0', status: 'succeeded' },
                });

            expect(res.status).toBe(400);
            expect(res.body.message).toBe(`Invalid quantity for ${product.name}`);
        });

        it('400 on non-integer quantity', async () => {
            const user = await createUser();
            const product = await createProduct();

            const res = await request(app)
                .post('/api/v1/order/new')
                .set('Cookie', cookieFor(user))
                .send({
                    orderItems: [{ product: product._id.toString(), quantity: 1.5 }],
                    paymentInfo: { id: 'pay_qf', status: 'succeeded' },
                });

            expect(res.status).toBe(400);
            expect(res.body.message).toBe(`Invalid quantity for ${product.name}`);
        });

        it('201 success: server recomputes totalPrice from the DB price, ignoring the client price', async () => {
            const user = await createUser();
            // DB price is 1000; client will lie and send price: 1.
            const product = await createProduct({ price: 1000, stock: 50 });

            const res = await request(app)
                .post('/api/v1/order/new')
                .set('Cookie', cookieFor(user))
                .send({
                    shippingInfo: {
                        address: '1 St', city: 'C', state: 'S', country: 'India',
                        pincode: 111111, phoneNo: 9999999999,
                    },
                    // Bogus client price (1) + bogus total are ignored by the server.
                    orderItems: [{ product: product._id.toString(), quantity: 2, price: 1, name: 'spoof' }],
                    paymentInfo: { id: 'pay_ok', status: 'succeeded' },
                    totalPrice: 2,
                });

            expect(res.status).toBe(201);
            expect(res.body.success).toBe(true);
            // 1000 (DB price) * 2 = 2000, NOT the spoofed 1 * 2.
            expect(res.body.order.totalPrice).toBe(2000);
            expect(res.body.order.orderItems[0].price).toBe(1000);
            expect(res.body.order.orderItems[0].name).toBe(product.name);

            // Persisted value reflects the recomputed total, not the client's.
            const saved = await Order.findById(res.body.order._id);
            expect(saved.totalPrice).toBe(2000);

            // Confirmation email was dispatched through the mocked boundary, and the
            // order:new admin event path ran (a throw there would have failed the request).
            expect(sendEmail).toHaveBeenCalledTimes(1);
            expect(sendEmail.mock.calls[0][0].email).toBe(user.email);
        });
    });

    // ------------------------------------------------------------------
    // getSingleOrderDetails — GET /api/v1/order/:id  (auth)
    // ------------------------------------------------------------------
    describe('getSingleOrderDetails (GET /api/v1/order/:id)', () => {
        it('404 when the order does not exist', async () => {
            const user = await createUser();

            const res = await request(app)
                .get(`/api/v1/order/${missingId()}`)
                .set('Cookie', cookieFor(user));

            expect(res.status).toBe(404);
            expect(res.body.message).toBe('Order Not Found');
        });

        it('404 when the requester is neither owner nor admin', async () => {
            const owner = await createUser();
            const stranger = await createUser();
            const order = await createOrder({ user: owner._id });

            const res = await request(app)
                .get(`/api/v1/order/${order._id}`)
                .set('Cookie', cookieFor(stranger));

            // Leaks nothing: same 404 as a non-existent order.
            expect(res.status).toBe(404);
            expect(res.body.message).toBe('Order Not Found');
        });

        it('200 for the owner', async () => {
            const owner = await createUser();
            const order = await createOrder({ user: owner._id });

            const res = await request(app)
                .get(`/api/v1/order/${order._id}`)
                .set('Cookie', cookieFor(owner));

            expect(res.status).toBe(200);
            expect(res.body.order._id).toBe(order._id.toString());
            expect(res.body.order.user.email).toBe(owner.email);
        });

        it('200 for an admin viewing another user\'s order', async () => {
            const owner = await createUser();
            const admin = await createAdmin();
            const order = await createOrder({ user: owner._id });

            const res = await request(app)
                .get(`/api/v1/order/${order._id}`)
                .set('Cookie', cookieFor(admin));

            expect(res.status).toBe(200);
            expect(res.body.order._id).toBe(order._id.toString());
        });
    });

    // ------------------------------------------------------------------
    // myOrders — GET /api/v1/orders/me  (auth)
    // ------------------------------------------------------------------
    describe('myOrders (GET /api/v1/orders/me)', () => {
        it('returns only the requesting user\'s orders', async () => {
            const userA = await createUser();
            const userB = await createUser();
            await createOrder({ user: userA._id });
            await createOrder({ user: userA._id });
            await createOrder({ user: userB._id });

            const res = await request(app)
                .get('/api/v1/orders/me')
                .set('Cookie', cookieFor(userA));

            expect(res.status).toBe(200);
            expect(res.body.orders).toHaveLength(2);
            res.body.orders.forEach((o) => {
                expect(o.user).toBe(userA._id.toString());
            });
        });
    });

    // ------------------------------------------------------------------
    // getAllOrders — GET /api/v1/admin/orders  (admin)
    // ------------------------------------------------------------------
    describe('getAllOrders (GET /api/v1/admin/orders)', () => {
        it('403 for a non-admin user', async () => {
            const user = await createUser();

            const res = await request(app)
                .get('/api/v1/admin/orders')
                .set('Cookie', cookieFor(user));

            expect(res.status).toBe(403);
            expect(res.body.message).toBe('Role: user is not allowed');
        });

        it('returns every order and the correct totalAmount for an admin', async () => {
            const admin = await createAdmin();
            const buyer = await createUser();
            await createOrder({ user: buyer._id, totalPrice: 1500 });
            await createOrder({ user: buyer._id, totalPrice: 2500 });

            const res = await request(app)
                .get('/api/v1/admin/orders')
                .set('Cookie', cookieFor(admin));

            expect(res.status).toBe(200);
            expect(res.body.orders).toHaveLength(2);
            expect(res.body.totalAmount).toBe(4000);
        });
    });

    // ------------------------------------------------------------------
    // updateOrder — PUT /api/v1/admin/order/:id  (admin)
    // ------------------------------------------------------------------
    describe('updateOrder (PUT /api/v1/admin/order/:id)', () => {
        it('404 when the order does not exist', async () => {
            const admin = await createAdmin();

            const res = await request(app)
                .put(`/api/v1/admin/order/${missingId()}`)
                .set('Cookie', cookieFor(admin))
                .send({ status: 'Shipped' });

            expect(res.status).toBe(404);
            expect(res.body.message).toBe('Order Not Found');
        });

        it('400 "Already Delivered" when the order is already Delivered', async () => {
            const admin = await createAdmin();
            const buyer = await createUser();
            const order = await createOrder({ user: buyer._id, orderStatus: 'Delivered' });

            const res = await request(app)
                .put(`/api/v1/admin/order/${order._id}`)
                .set('Cookie', cookieFor(admin))
                .send({ status: 'Shipped' });

            expect(res.status).toBe(400);
            expect(res.body.message).toBe('Already Delivered');
        });

        it('Shipped: decrements each line item\'s stock atomically and sets shippedAt', async () => {
            const admin = await createAdmin();
            const buyer = await createUser();
            const product = await createProduct({ stock: 50 });
            const order = await createOrder({
                user: buyer._id,
                orderItems: [{
                    name: product.name,
                    price: product.price,
                    quantity: 5,
                    image: 'http://img.test/p.png',
                    product: product._id,
                }],
            });

            const res = await request(app)
                .put(`/api/v1/admin/order/${order._id}`)
                .set('Cookie', cookieFor(admin))
                .send({ status: 'Shipped' });

            expect(res.status).toBe(200);
            expect(res.body.success).toBe(true);

            const updatedProduct = await Product.findById(product._id);
            expect(updatedProduct.stock).toBe(45); // 50 - 5

            const updatedOrder = await Order.findById(order._id);
            expect(updatedOrder.orderStatus).toBe('Shipped');
            expect(updatedOrder.shippedAt).toBeTruthy();
        });

        it('Delivered: sets deliveredAt without touching stock', async () => {
            const admin = await createAdmin();
            const buyer = await createUser();
            const order = await createOrder({ user: buyer._id, orderStatus: 'Processing' });

            const res = await request(app)
                .put(`/api/v1/admin/order/${order._id}`)
                .set('Cookie', cookieFor(admin))
                .send({ status: 'Delivered' });

            expect(res.status).toBe(200);

            const updatedOrder = await Order.findById(order._id);
            expect(updatedOrder.orderStatus).toBe('Delivered');
            expect(updatedOrder.deliveredAt).toBeTruthy();
        });

        it('insufficient stock: shipping a qty greater than stock fails and rolls back (no decrement)', async () => {
            const admin = await createAdmin();
            const buyer = await createUser();
            const product = await createProduct({ stock: 2 });
            const order = await createOrder({
                user: buyer._id,
                orderItems: [{
                    name: product.name,
                    price: product.price,
                    quantity: 5, // exceeds stock of 2
                    image: 'http://img.test/p.png',
                    product: product._id,
                }],
            });

            const res = await request(app)
                .put(`/api/v1/admin/order/${order._id}`)
                .set('Cookie', cookieFor(admin))
                .send({ status: 'Shipped' });

            expect(res.status).toBe(400);
            expect(res.body.message).toBe('Insufficient stock to fulfill order');

            // Transaction rolled back: stock untouched, status not advanced.
            const updatedProduct = await Product.findById(product._id);
            expect(updatedProduct.stock).toBe(2);

            const updatedOrder = await Order.findById(order._id);
            expect(updatedOrder.orderStatus).toBe('Processing');
            expect(updatedOrder.shippedAt).toBeFalsy();
        });
    });

    // ------------------------------------------------------------------
    // deleteOrder — DELETE /api/v1/admin/order/:id  (admin)
    // ------------------------------------------------------------------
    describe('deleteOrder (DELETE /api/v1/admin/order/:id)', () => {
        it('404 when the order does not exist', async () => {
            const admin = await createAdmin();

            const res = await request(app)
                .delete(`/api/v1/admin/order/${missingId()}`)
                .set('Cookie', cookieFor(admin));

            expect(res.status).toBe(404);
            expect(res.body.message).toBe('Order Not Found');
        });

        it('200 removes the order from the DB', async () => {
            const admin = await createAdmin();
            const buyer = await createUser();
            const order = await createOrder({ user: buyer._id });

            const res = await request(app)
                .delete(`/api/v1/admin/order/${order._id}`)
                .set('Cookie', cookieFor(admin));

            expect(res.status).toBe(200);
            expect(res.body.success).toBe(true);

            const gone = await Order.findById(order._id);
            expect(gone).toBeNull();
        });
    });
});
