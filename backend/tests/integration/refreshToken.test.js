// Integration tests for the refresh-token rotation endpoint (POST /api/v1/refresh)
// and its reuse-detection theft response. Real in-memory Mongo; rate limiting is
// disabled globally in tests.
const request = require('supertest');
const app = require('../../app');
const db = require('../helpers/db');
const RefreshToken = require('../../models/refreshTokenModel');
const { createUser } = require('../helpers/factories');

beforeAll(() => db.connect());
afterEach(() => db.clear());
afterAll(() => db.close());

// Pull a specific cookie (by name) out of a set-cookie header array as a
// "name=value" string suitable for replay via .set('Cookie', ...).
const getCookie = (res, name) =>
    (res.headers['set-cookie'] || [])
        .map((c) => c.split(';')[0])
        .find((c) => c.startsWith(`${name}=`));

async function login() {
    const user = await createUser({ password: 'password123' });
    const res = await request(app)
        .post('/api/v1/login')
        .send({ email: user.email, password: 'password123' });
    return {
        user,
        access: getCookie(res, 'token'),
        refresh: getCookie(res, 'refreshToken'),
    };
}

describe('POST /api/v1/refresh', () => {
    it('401s when no refresh cookie is present', async () => {
        const res = await request(app).post('/api/v1/refresh');
        expect(res.status).toBe(401);
    });

    it('rotates the refresh token and issues a new access cookie', async () => {
        const { refresh } = await login();

        const res = await request(app).post('/api/v1/refresh').set('Cookie', refresh);

        expect(res.status).toBe(200);
        expect(res.body.success).toBe(true);

        // New pair issued.
        const newAccess = getCookie(res, 'token');
        const newRefresh = getCookie(res, 'refreshToken');
        expect(newAccess).toBeDefined();
        expect(newRefresh).toBeDefined();
        expect(newRefresh).not.toBe(refresh); // rotated

        // Exactly one live refresh token remains (old jti deleted, new persisted).
        expect(await RefreshToken.countDocuments()).toBe(1);

        // The freshly minted access cookie authenticates.
        const me = await request(app).get('/api/v1/me').set('Cookie', newAccess);
        expect(me.status).toBe(200);
    });

    it('detects reuse of an already-rotated refresh token and burns all sessions', async () => {
        const { user, access, refresh } = await login();

        // First rotation consumes the original refresh token.
        const first = await request(app).post('/api/v1/refresh').set('Cookie', refresh);
        expect(first.status).toBe(200);

        // Replaying the ORIGINAL (now-rotated) refresh token = theft signal.
        const replay = await request(app).post('/api/v1/refresh').set('Cookie', refresh);
        expect(replay.status).toBe(401);

        // Theft response wipes every session: no refresh tokens remain, and the
        // rotated-in token from `first` is dead too (tokenVersion bumped).
        expect(await RefreshToken.countDocuments()).toBe(0);

        const rotatedAccess = getCookie(first, 'token');
        const me = await request(app).get('/api/v1/me').set('Cookie', rotatedAccess);
        expect(me.status).toBe(401);

        // The original access cookie is dead as well.
        const meOld = await request(app).get('/api/v1/me').set('Cookie', access);
        expect(meOld.status).toBe(401);

        // sanity: user still exists, just fully logged out
        expect(user).toBeDefined();
    });

    it('rejects a refresh token after logout (records cleared)', async () => {
        const { access, refresh } = await login();

        await request(app).get('/api/v1/logout').set('Cookie', access);

        const res = await request(app).post('/api/v1/refresh').set('Cookie', refresh);
        expect(res.status).toBe(401);
    });
});
