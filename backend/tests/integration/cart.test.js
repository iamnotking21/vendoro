// Integration tests for the persistent cart (backend/controllers/cartController.js).
// Real in-memory Mongo; auth via cookieFor; rate limiting disabled in tests.
const request = require('supertest');
const app = require('../../app');
const db = require('../helpers/db');
const Product = require('../../models/productModel');
const { createUser, createProduct, cookieFor } = require('../helpers/factories');

beforeAll(() => db.connect());
afterEach(() => db.clear());
afterAll(() => db.close());

async function authUser() {
    const user = await createUser();
    return { user, cookie: cookieFor(user) };
}

describe('GET /api/v1/cart', () => {
    it('lazily creates and returns an empty cart', async () => {
        const { cookie } = await authUser();
        const res = await request(app).get('/api/v1/cart').set('Cookie', cookie);

        expect(res.status).toBe(200);
        expect(res.body.cart.items).toEqual([]);
        expect(res.body.cart.subtotal).toBe(0);
        expect(res.body.cart.totalQuantity).toBe(0);
    });

    it('401s without auth', async () => {
        const res = await request(app).get('/api/v1/cart');
        expect(res.status).toBe(401);
    });
});

describe('POST /api/v1/cart/item', () => {
    it('adds an item with a server-computed line total', async () => {
        const { cookie } = await authUser();
        const product = await createProduct({ price: 1000, stock: 50 });

        const res = await request(app)
            .post('/api/v1/cart/item')
            .set('Cookie', cookie)
            .send({ productId: product._id, quantity: 2 });

        expect(res.status).toBe(201);
        expect(res.body.cart.items).toHaveLength(1);
        const line = res.body.cart.items[0];
        expect(line.product).toBe(String(product._id));
        expect(line.price).toBe(1000);
        expect(line.quantity).toBe(2);
        expect(line.lineTotal).toBe(2000);
        expect(res.body.cart.subtotal).toBe(2000);
    });

    it('increments quantity when the same product is added again, clamped to stock', async () => {
        const { cookie } = await authUser();
        const product = await createProduct({ price: 500, stock: 3 });

        await request(app).post('/api/v1/cart/item').set('Cookie', cookie)
            .send({ productId: product._id, quantity: 2 });
        const res = await request(app).post('/api/v1/cart/item').set('Cookie', cookie)
            .send({ productId: product._id, quantity: 5 });

        expect(res.status).toBe(201);
        expect(res.body.cart.items).toHaveLength(1);
        expect(res.body.cart.items[0].quantity).toBe(3); // clamped to stock
    });

    it('404s for a missing product', async () => {
        const { cookie } = await authUser();
        const res = await request(app).post('/api/v1/cart/item').set('Cookie', cookie)
            .send({ productId: '64b000000000000000000000', quantity: 1 });
        expect(res.status).toBe(404);
    });

    it('400s for invalid quantity', async () => {
        const { cookie } = await authUser();
        const product = await createProduct();
        const res = await request(app).post('/api/v1/cart/item').set('Cookie', cookie)
            .send({ productId: product._id, quantity: 0 });
        expect(res.status).toBe(400);
    });

    it('400s when the product is out of stock', async () => {
        const { cookie } = await authUser();
        const product = await createProduct({ stock: 0 });
        const res = await request(app).post('/api/v1/cart/item').set('Cookie', cookie)
            .send({ productId: product._id, quantity: 1 });
        expect(res.status).toBe(400);
    });
});

describe('PUT/DELETE /api/v1/cart/item/:productId', () => {
    it('sets an explicit quantity', async () => {
        const { cookie } = await authUser();
        const product = await createProduct({ stock: 50 });
        await request(app).post('/api/v1/cart/item').set('Cookie', cookie)
            .send({ productId: product._id, quantity: 1 });

        const res = await request(app).put(`/api/v1/cart/item/${product._id}`).set('Cookie', cookie)
            .send({ quantity: 4 });

        expect(res.status).toBe(200);
        expect(res.body.cart.items[0].quantity).toBe(4);
    });

    it('404s when setting qty on an item not in the cart', async () => {
        const { cookie } = await authUser();
        const product = await createProduct();
        const res = await request(app).put(`/api/v1/cart/item/${product._id}`).set('Cookie', cookie)
            .send({ quantity: 2 });
        expect(res.status).toBe(404);
    });

    it('removes an item', async () => {
        const { cookie } = await authUser();
        const product = await createProduct();
        await request(app).post('/api/v1/cart/item').set('Cookie', cookie)
            .send({ productId: product._id, quantity: 1 });

        const res = await request(app).delete(`/api/v1/cart/item/${product._id}`).set('Cookie', cookie);
        expect(res.status).toBe(200);
        expect(res.body.cart.items).toHaveLength(0);
    });
});

describe('DELETE /api/v1/cart (clear)', () => {
    it('empties the cart', async () => {
        const { cookie } = await authUser();
        const p1 = await createProduct();
        const p2 = await createProduct();
        await request(app).post('/api/v1/cart/item').set('Cookie', cookie).send({ productId: p1._id });
        await request(app).post('/api/v1/cart/item').set('Cookie', cookie).send({ productId: p2._id });

        const res = await request(app).delete('/api/v1/cart').set('Cookie', cookie);
        expect(res.status).toBe(200);
        expect(res.body.cart.items).toHaveLength(0);
    });
});

describe('GET /api/v1/cart drift flags', () => {
    it('flags price changes and excludes out-of-stock lines from subtotal', async () => {
        const { cookie } = await authUser();
        const product = await createProduct({ price: 1000, stock: 5 });
        await request(app).post('/api/v1/cart/item').set('Cookie', cookie)
            .send({ productId: product._id, quantity: 2 });

        // Price rises after add.
        await Product.findByIdAndUpdate(product._id, { price: 1200 });
        let res = await request(app).get('/api/v1/cart').set('Cookie', cookie);
        expect(res.body.cart.hasPriceChange).toBe(true);
        expect(res.body.cart.items[0].priceChanged).toBe(true);
        expect(res.body.cart.items[0].price).toBe(1200);   // live price
        expect(res.body.cart.subtotal).toBe(2400);

        // Now goes out of stock.
        await Product.findByIdAndUpdate(product._id, { stock: 0 });
        res = await request(app).get('/api/v1/cart').set('Cookie', cookie);
        expect(res.body.cart.hasOutOfStock).toBe(true);
        expect(res.body.cart.items[0].outOfStock).toBe(true);
        expect(res.body.cart.subtotal).toBe(0); // excluded
    });
});

describe('POST /api/v1/cart/merge', () => {
    it('merges guest items, summing quantities and clamping to stock', async () => {
        const { cookie } = await authUser();
        const p1 = await createProduct({ stock: 50 });
        const p2 = await createProduct({ stock: 2 });

        // Seed server cart with 1 of p1.
        await request(app).post('/api/v1/cart/item').set('Cookie', cookie)
            .send({ productId: p1._id, quantity: 1 });

        const res = await request(app).post('/api/v1/cart/merge').set('Cookie', cookie).send({
            items: [
                { productId: p1._id, quantity: 3 }, // 1 + 3 = 4
                { productId: p2._id, quantity: 9 }, // clamp to stock 2
            ],
        });

        expect(res.status).toBe(200);
        const qtyById = Object.fromEntries(res.body.cart.items.map((i) => [i.product, i.quantity]));
        expect(qtyById[String(p1._id)]).toBe(4);
        expect(qtyById[String(p2._id)]).toBe(2);
    });

    it('silently skips deleted/unknown products instead of erroring', async () => {
        const { cookie } = await authUser();
        const p1 = await createProduct();

        const res = await request(app).post('/api/v1/cart/merge').set('Cookie', cookie).send({
            items: [
                { productId: p1._id, quantity: 1 },
                { productId: '64b000000000000000000000', quantity: 2 }, // unknown
                { productId: p1._id, quantity: 'oops' }, // malformed
            ],
        });

        expect(res.status).toBe(200);
        expect(res.body.cart.items).toHaveLength(1);
        expect(res.body.cart.items[0].quantity).toBe(1);
    });

    it('400s when items is not an array', async () => {
        const { cookie } = await authUser();
        const res = await request(app).post('/api/v1/cart/merge').set('Cookie', cookie).send({ items: 'nope' });
        expect(res.status).toBe(400);
    });
});
