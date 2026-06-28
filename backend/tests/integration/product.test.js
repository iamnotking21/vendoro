// Integration tests for the PRODUCT controller (backend/controllers/productController.js).
// Boundary mocked: Cloudinary (image upload/destroy). Everything else runs for real
// against an in-memory Mongo replica set provided by ../helpers/db.

// --- Cloudinary boundary mock (must be declared before app/controllers load) ---
jest.mock('cloudinary', () => ({
    v2: {
        uploader: {
            // Controller reads result.public_id and result.secure_url.
            upload: jest
                .fn()
                .mockResolvedValue({ public_id: 'mock_public_id', secure_url: 'http://img/mock.png' }),
            destroy: jest.fn().mockResolvedValue({}),
        },
    },
}));

const request = require('supertest');
const mongoose = require('mongoose');
const cloudinary = require('cloudinary');

const app = require('../../app');
const db = require('../helpers/db');
const Product = require('../../models/productModel');
const { createUser, createAdmin, createProduct, cookieFor } = require('../helpers/factories');

const base64Image = 'data:image/png;base64,AAAA';

beforeAll(async () => {
    await db.connect();
    // search() issues a $text query; the text index must be built first.
    await Product.init();
});
afterEach(() => db.clear());
afterAll(() => db.close());

describe('GET /api/v1/products (getAllProducts)', () => {
    it('paginates with resultPerPage=12 and reports counts', async () => {
        const admin = await createAdmin();
        for (let i = 0; i < 15; i++) {
            await createProduct({ user: admin._id });
        }

        const res = await request(app).get('/api/v1/products');

        expect(res.status).toBe(200);
        expect(res.body.success).toBe(true);
        expect(res.body.resultPerPage).toBe(12);
        expect(res.body.productsCount).toBe(15);
        expect(res.body.filteredProductsCount).toBe(15);
        expect(res.body.products).toHaveLength(12);
    });

    it('returns the remaining page on ?page=2', async () => {
        const admin = await createAdmin();
        for (let i = 0; i < 15; i++) {
            await createProduct({ user: admin._id });
        }

        const res = await request(app).get('/api/v1/products?page=2');

        expect(res.status).toBe(200);
        expect(res.body.products).toHaveLength(3);
        expect(res.body.productsCount).toBe(15);
    });

    it('keyword search returns only matching products', async () => {
        const admin = await createAdmin();
        await createProduct({ user: admin._id, name: 'Zephyr Special Phone' });
        await createProduct({ user: admin._id });
        await createProduct({ user: admin._id });

        const res = await request(app).get('/api/v1/products?keyword=Zephyr');

        expect(res.status).toBe(200);
        expect(res.body.filteredProductsCount).toBe(1);
        expect(res.body.products).toHaveLength(1);
        expect(res.body.products[0].name).toBe('Zephyr Special Phone');
    });
});

describe('GET /api/v1/products/all (getProducts)', () => {
    it('returns every product', async () => {
        const admin = await createAdmin();
        await createProduct({ user: admin._id });
        await createProduct({ user: admin._id });

        const res = await request(app).get('/api/v1/products/all');

        expect(res.status).toBe(200);
        expect(res.body.success).toBe(true);
        expect(res.body.products).toHaveLength(2);
    });
});

describe('GET /api/v1/admin/products (getAdminProducts)', () => {
    it('returns products for an admin', async () => {
        const admin = await createAdmin();
        await createProduct({ user: admin._id });

        const res = await request(app)
            .get('/api/v1/admin/products')
            .set('Cookie', cookieFor(admin));

        expect(res.status).toBe(200);
        expect(res.body.products).toHaveLength(1);
    });
});

describe('GET /api/v1/product/:id (getProductDetails)', () => {
    it('404s for a missing product', async () => {
        const res = await request(app).get(
            `/api/v1/product/${new mongoose.Types.ObjectId()}`
        );

        expect(res.status).toBe(404);
        expect(res.body.success).toBe(false);
        expect(res.body.message).toBe('Product Not Found');
    });

    it('200s with the product when found', async () => {
        const product = await createProduct();

        const res = await request(app).get(`/api/v1/product/${product._id}`);

        expect(res.status).toBe(200);
        expect(res.body.product._id).toBe(product._id.toString());
    });
});

describe('POST /api/v1/admin/product/new (createProduct)', () => {
    it('creates a product, parses brand + specifications, and uploads images', async () => {
        const admin = await createAdmin();

        const res = await request(app)
            .post('/api/v1/admin/product/new')
            .set('Cookie', cookieFor(admin))
            .send({
                name: 'New Gadget',
                description: 'A brand new gadget',
                highlights: ['durable', 'fast'],
                price: 1200,
                cuttedPrice: 1500,
                images: [base64Image],
                logo: 'data:image/png;base64,BBBB',
                brandname: 'Acme',
                category: 'Electronics',
                stock: 10,
                warranty: 1,
                specifications: [
                    JSON.stringify({ title: 'Color', description: 'Black' }),
                    JSON.stringify({ title: 'Weight', description: '200g' }),
                ],
            });

        expect(res.status).toBe(201);
        expect(res.body.success).toBe(true);
        expect(res.body.product.name).toBe('New Gadget');
        expect(res.body.product.brand.name).toBe('Acme');
        expect(res.body.product.specifications).toHaveLength(2);
        expect(res.body.product.specifications[0]).toMatchObject({
            title: 'Color',
            description: 'Black',
        });
        // one image upload + one brand-logo upload.
        expect(cloudinary.v2.uploader.upload).toHaveBeenCalledTimes(2);
        expect(res.body.product.images[0]).toMatchObject({
            public_id: 'mock_public_id',
            url: 'http://img/mock.png',
        });
    });
});

describe('PUT /api/v1/admin/product/:id (updateProduct)', () => {
    it('404s for a missing product', async () => {
        const admin = await createAdmin();

        const res = await request(app)
            .put(`/api/v1/admin/product/${new mongoose.Types.ObjectId()}`)
            .set('Cookie', cookieFor(admin))
            .send({});

        expect(res.status).toBe(404);
        expect(res.body.message).toBe('Product Not Found');
    });

    it('updates fields and, when new images are sent, destroys old + re-uploads', async () => {
        const admin = await createAdmin();
        const product = await createProduct({ user: admin._id });
        const oldImageId = product.images[0].public_id;

        const res = await request(app)
            .put(`/api/v1/admin/product/${product._id}`)
            .set('Cookie', cookieFor(admin))
            .send({
                name: 'Updated Name',
                price: 2000,
                images: [base64Image],
                logo: '', // length 0 -> brand re-upload branch skipped
                brandname: 'Acme',
                specifications: [JSON.stringify({ title: 'a', description: 'b' })],
            });

        expect(res.status).toBe(201);
        expect(res.body.product.name).toBe('Updated Name');
        expect(res.body.product.price).toBe(2000);
        expect(cloudinary.v2.uploader.destroy).toHaveBeenCalledWith(oldImageId);
        expect(cloudinary.v2.uploader.upload).toHaveBeenCalled();
        expect(res.body.product.images[0].public_id).toBe('mock_public_id');
    });
});

describe('DELETE /api/v1/admin/product/:id (deleteProduct)', () => {
    it('404s for a missing product', async () => {
        const admin = await createAdmin();

        const res = await request(app)
            .delete(`/api/v1/admin/product/${new mongoose.Types.ObjectId()}`)
            .set('Cookie', cookieFor(admin));

        expect(res.status).toBe(404);
        expect(res.body.message).toBe('Product Not Found');
    });

    it('removes the product and destroys each image', async () => {
        const admin = await createAdmin();
        const product = await createProduct({ user: admin._id });
        const imageId = product.images[0].public_id;

        const res = await request(app)
            .delete(`/api/v1/admin/product/${product._id}`)
            .set('Cookie', cookieFor(admin));

        expect(res.status).toBe(201);
        expect(res.body.success).toBe(true);
        expect(cloudinary.v2.uploader.destroy).toHaveBeenCalledWith(imageId);
        expect(await Product.findById(product._id)).toBeNull();
    });
});

describe('PUT /api/v1/review (createProductReview)', () => {
    it('adds a new review (numOfReviews + ratings recomputed)', async () => {
        const admin = await createAdmin();
        const reviewer = await createUser();
        const product = await createProduct({ user: admin._id });

        const res = await request(app)
            .put('/api/v1/review')
            .set('Cookie', cookieFor(reviewer))
            .send({ rating: 4, comment: 'solid', productId: product._id.toString() });

        expect(res.status).toBe(200);
        expect(res.body.success).toBe(true);

        const updated = await Product.findById(product._id);
        expect(updated.numOfReviews).toBe(1);
        expect(updated.reviews).toHaveLength(1);
        expect(updated.ratings).toBe(4);
    });

    it('updates the existing review of the same user (no new entry, averages change)', async () => {
        const admin = await createAdmin();
        const reviewer = await createUser();
        const product = await createProduct({ user: admin._id });

        await request(app)
            .put('/api/v1/review')
            .set('Cookie', cookieFor(reviewer))
            .send({ rating: 4, comment: 'solid', productId: product._id.toString() });

        // same user posts again -> overwrite, not append
        await request(app)
            .put('/api/v1/review')
            .set('Cookie', cookieFor(reviewer))
            .send({ rating: 2, comment: 'meh now', productId: product._id.toString() });

        const afterUpdate = await Product.findById(product._id);
        expect(afterUpdate.numOfReviews).toBe(1);
        expect(afterUpdate.reviews).toHaveLength(1);
        expect(afterUpdate.ratings).toBe(2);
        expect(afterUpdate.reviews[0].comment).toBe('meh now');

        // a second, different user appends a new review -> average of both
        const reviewer2 = await createUser();
        await request(app)
            .put('/api/v1/review')
            .set('Cookie', cookieFor(reviewer2))
            .send({ rating: 5, comment: 'great', productId: product._id.toString() });

        const afterSecond = await Product.findById(product._id);
        expect(afterSecond.numOfReviews).toBe(2);
        expect(afterSecond.reviews).toHaveLength(2);
        expect(afterSecond.ratings).toBe(3.5);
    });
});

describe('GET /api/v1/admin/reviews (getProductReviews)', () => {
    it('404s for a missing product', async () => {
        const admin = await createAdmin();

        const res = await request(app)
            .get(`/api/v1/admin/reviews?id=${new mongoose.Types.ObjectId()}`)
            .set('Cookie', cookieFor(admin));

        expect(res.status).toBe(404);
        expect(res.body.message).toBe('Product Not Found');
    });

    it('returns the reviews of a product', async () => {
        const admin = await createAdmin();
        const reviewer = await createUser();
        const product = await createProduct({
            user: admin._id,
            reviews: [
                { user: reviewer._id, name: reviewer.name, rating: 4, comment: 'good' },
            ],
            ratings: 4,
            numOfReviews: 1,
        });

        const res = await request(app)
            .get(`/api/v1/admin/reviews?id=${product._id}`)
            .set('Cookie', cookieFor(admin));

        expect(res.status).toBe(200);
        expect(res.body.reviews).toHaveLength(1);
        expect(res.body.reviews[0].comment).toBe('good');
    });
});

describe('DELETE /api/v1/admin/reviews (deleteReview)', () => {
    it('removes a review, recomputes ratings, and falls to 0 when none remain', async () => {
        const admin = await createAdmin();
        const reviewer1 = await createUser();
        const reviewer2 = await createUser();
        const product = await createProduct({
            user: admin._id,
            reviews: [
                { user: reviewer1._id, name: reviewer1.name, rating: 4, comment: 'good' },
                { user: reviewer2._id, name: reviewer2.name, rating: 2, comment: 'meh' },
            ],
            ratings: 3,
            numOfReviews: 2,
        });
        const [rev1, rev2] = product.reviews;

        // delete the first review -> only the rating-2 review remains
        const res1 = await request(app)
            .delete(`/api/v1/admin/reviews?productId=${product._id}&id=${rev1._id}`)
            .set('Cookie', cookieFor(admin));

        expect(res1.status).toBe(200);
        const afterFirst = await Product.findById(product._id);
        expect(afterFirst.numOfReviews).toBe(1);
        expect(afterFirst.reviews).toHaveLength(1);
        expect(afterFirst.ratings).toBe(2);

        // delete the last review -> empty-reviews branch sets ratings to 0
        const res2 = await request(app)
            .delete(`/api/v1/admin/reviews?productId=${product._id}&id=${rev2._id}`)
            .set('Cookie', cookieFor(admin));

        expect(res2.status).toBe(200);
        const afterSecond = await Product.findById(product._id);
        expect(afterSecond.numOfReviews).toBe(0);
        expect(afterSecond.reviews).toHaveLength(0);
        expect(afterSecond.ratings).toBe(0);
    });
});
