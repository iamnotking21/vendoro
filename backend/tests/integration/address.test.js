// Integration tests for the address book (backend/controllers/addressController.js).
const request = require('supertest');
const app = require('../../app');
const db = require('../helpers/db');
const { createUser, cookieFor } = require('../helpers/factories');

beforeAll(() => db.connect());
afterEach(() => db.clear());
afterAll(() => db.close());

const validAddress = (over = {}) => ({
    address: '123 Test St',
    city: 'Testville',
    state: 'TS',
    country: 'India',
    pincode: 123456,
    phoneNo: 9999999999,
    ...over,
});

async function authUser() {
    const user = await createUser();
    return { user, cookie: cookieFor(user) };
}

describe('POST /api/v1/address', () => {
    it('marks the first address as default automatically', async () => {
        const { cookie } = await authUser();
        const res = await request(app).post('/api/v1/address').set('Cookie', cookie).send(validAddress());

        expect(res.status).toBe(201);
        expect(res.body.address.isDefault).toBe(true);
        expect(res.body.address.id).toBeDefined();
    });

    it('keeps a second address non-default unless requested', async () => {
        const { cookie } = await authUser();
        await request(app).post('/api/v1/address').set('Cookie', cookie).send(validAddress());
        const res = await request(app).post('/api/v1/address').set('Cookie', cookie)
            .send(validAddress({ city: 'Second' }));

        expect(res.status).toBe(201);
        expect(res.body.address.isDefault).toBe(false);
        expect(res.body.addresses).toHaveLength(2);
        expect(res.body.addresses.filter((a) => a.isDefault)).toHaveLength(1);
    });

    it('moves the default when a new address requests it', async () => {
        const { cookie } = await authUser();
        await request(app).post('/api/v1/address').set('Cookie', cookie).send(validAddress());
        const res = await request(app).post('/api/v1/address').set('Cookie', cookie)
            .send(validAddress({ city: 'NewDefault', isDefault: true }));

        const defaults = res.body.addresses.filter((a) => a.isDefault);
        expect(defaults).toHaveLength(1);
        expect(defaults[0].city).toBe('NewDefault');
    });

    it('400s on invalid pincode/phone and missing fields', async () => {
        const { cookie } = await authUser();
        const badPin = await request(app).post('/api/v1/address').set('Cookie', cookie)
            .send(validAddress({ pincode: 123 }));
        expect(badPin.status).toBe(400);

        const badPhone = await request(app).post('/api/v1/address').set('Cookie', cookie)
            .send(validAddress({ phoneNo: 123 }));
        expect(badPhone.status).toBe(400);

        const missing = await request(app).post('/api/v1/address').set('Cookie', cookie)
            .send({ city: 'X' });
        expect(missing.status).toBe(400);
    });
});

describe('GET /api/v1/addresses', () => {
    it('returns the saved addresses with id (not _id)', async () => {
        const { cookie } = await authUser();
        await request(app).post('/api/v1/address').set('Cookie', cookie).send(validAddress());

        const res = await request(app).get('/api/v1/addresses').set('Cookie', cookie);
        expect(res.status).toBe(200);
        expect(res.body.addresses).toHaveLength(1);
        expect(res.body.addresses[0]).toHaveProperty('id');
        expect(res.body.addresses[0]).not.toHaveProperty('_id');
    });
});

describe('PUT /api/v1/address/:id', () => {
    it('updates fields but not isDefault', async () => {
        const { cookie } = await authUser();
        const created = await request(app).post('/api/v1/address').set('Cookie', cookie).send(validAddress());
        const id = created.body.address.id;

        const res = await request(app).put(`/api/v1/address/${id}`).set('Cookie', cookie)
            .send(validAddress({ city: 'Edited', isDefault: false }));

        expect(res.status).toBe(200);
        expect(res.body.address.city).toBe('Edited');
        expect(res.body.address.isDefault).toBe(true); // unchanged by PUT
    });

    it('404s for an unknown address id', async () => {
        const { cookie } = await authUser();
        const res = await request(app).put('/api/v1/address/64b000000000000000000000').set('Cookie', cookie)
            .send(validAddress());
        expect(res.status).toBe(404);
    });
});

describe('PUT /api/v1/address/:id/default', () => {
    it('switches the default to the chosen address', async () => {
        const { cookie } = await authUser();
        await request(app).post('/api/v1/address').set('Cookie', cookie).send(validAddress());
        const second = await request(app).post('/api/v1/address').set('Cookie', cookie)
            .send(validAddress({ city: 'Second' }));
        const id = second.body.address.id;

        const res = await request(app).put(`/api/v1/address/${id}/default`).set('Cookie', cookie);
        expect(res.status).toBe(200);
        const defaults = res.body.addresses.filter((a) => a.isDefault);
        expect(defaults).toHaveLength(1);
        expect(defaults[0].id).toBe(id);
    });
});

describe('DELETE /api/v1/address/:id', () => {
    it('deletes and promotes a new default when the default is removed', async () => {
        const { cookie } = await authUser();
        const first = await request(app).post('/api/v1/address').set('Cookie', cookie).send(validAddress());
        await request(app).post('/api/v1/address').set('Cookie', cookie).send(validAddress({ city: 'Second' }));

        const res = await request(app).delete(`/api/v1/address/${first.body.address.id}`).set('Cookie', cookie);
        expect(res.status).toBe(200);
        expect(res.body.addresses).toHaveLength(1);
        expect(res.body.addresses[0].isDefault).toBe(true); // promoted
    });
});
