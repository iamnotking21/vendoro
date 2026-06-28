// Integration tests for the auth-hardening (F8) behaviour: server-side JWT revocation
// via the user's tokenVersion claim. These run against the REAL app/router/controllers
// with an in-memory Mongo replset; only the Cloudinary and SendEmail boundaries are
// mocked (the latter globally in tests/setup.js).
//
// Rate limiting is OFF in tests (env.js sets DISABLE_RATE_LIMIT='true'), so the login
// endpoint can be hit freely here without tripping the loginLimiter.
//
// Revocation contract (see middlewares/auth.js + controllers/userController.js):
//   - logout            -> $inc tokenVersion        (every prior token invalidated)
//   - password update   -> ++tokenVersion + re-issue (old sessions dead, new cookie live)
//   - password reset    -> ++tokenVersion + re-issue (old sessions dead)
//   - admin role change -> $inc target tokenVersion  (target re-authenticates)
// isAuthenticatedUser rejects any token whose `tv` claim != user.tokenVersion with
// 401 "Session expired. Please Login again". A token with NO tv claim is treated as
// tv=0, so it still authenticates a user whose tokenVersion is 0 (backward-compat).

// --- Cloudinary boundary mock (must be declared before app/controllers load) ---
jest.mock('cloudinary', () => ({
    v2: {
        uploader: {
            upload: jest
                .fn()
                .mockResolvedValue({ public_id: 'mock_avatar_id', secure_url: 'http://img/avatar.png' }),
            destroy: jest.fn().mockResolvedValue({}),
        },
    },
}));

const request = require('supertest');

const app = require('../../app');
const db = require('../helpers/db');
const { createUser, createAdmin, tokenFor } = require('../helpers/factories');

// Pull the `token` Set-Cookie entry off a response so it can be replayed via
// .set('Cookie', cookie). The full attribute string is fine — cookie-parser on the
// server only reads the leading token=<value> pair.
const tokenCookie = (res) =>
    (res.headers['set-cookie'] || []).find((c) => c.startsWith('token='));

// Log a user in with a known password and return the real, signed token cookie.
async function login(email, password) {
    const res = await request(app).post('/api/v1/login').send({ email, password });
    expect(res.status).toBe(201);
    const cookie = tokenCookie(res);
    expect(cookie).toBeDefined();
    return cookie;
}

beforeAll(() => db.connect());
afterEach(() => db.clear());
afterAll(() => db.close());

describe('tokenVersion revocation (auth hardening)', () => {
    it('logout revokes the token it was called with', async () => {
        const user = await createUser({ password: 'password123' });
        const cookie = await login(user.email, 'password123');

        // The session is valid right after login.
        const before = await request(app).get('/api/v1/me').set('Cookie', cookie);
        expect(before.status).toBe(200);

        // Logout bumps tokenVersion server-side.
        const logout = await request(app).get('/api/v1/logout').set('Cookie', cookie);
        expect(logout.status).toBe(200);

        // Replaying the SAME cookie now fails: its tv claim is stale.
        const after = await request(app).get('/api/v1/me').set('Cookie', cookie);
        expect(after.status).toBe(401);
        expect(after.body.message).toBe('Session expired. Please Login again');
    });

    it('password update revokes old sessions but the re-issued cookie stays valid', async () => {
        const user = await createUser({ password: 'password123' });
        const cookieA = await login(user.email, 'password123');

        const update = await request(app)
            .put('/api/v1/password/update')
            .set('Cookie', cookieA)
            .send({ oldPassword: 'password123', newPassword: 'brandnew123' });

        expect(update.status).toBe(201);
        const cookieB = tokenCookie(update); // fresh cookie carrying the bumped tv
        expect(cookieB).toBeDefined();
        expect(cookieB).not.toBe(cookieA);

        // The pre-update cookie is now dead.
        const withOld = await request(app).get('/api/v1/me').set('Cookie', cookieA);
        expect(withOld.status).toBe(401);
        expect(withOld.body.message).toBe('Session expired. Please Login again');

        // The re-issued cookie keeps the current device logged in.
        const withNew = await request(app).get('/api/v1/me').set('Cookie', cookieB);
        expect(withNew.status).toBe(200);
        expect(withNew.body.user._id).toBe(user._id.toString());
    });

    it('password reset revokes sessions that existed before the reset', async () => {
        const user = await createUser({ password: 'password123' });

        // Mint a real reset token the same way forgotPassword does: call the model
        // method on the loaded doc (it sets the hashed token + expiry) and persist.
        const rawToken = await user.getResetPasswordToken();
        await user.save({ validateBeforeSave: false });

        const oldCookie = await login(user.email, 'password123');

        const reset = await request(app)
            .put(`/api/v1/password/reset/${rawToken}`)
            .send({ password: 'newpassword123' });
        expect(reset.status).toBe(200);

        // The session created before the reset is invalidated.
        const after = await request(app).get('/api/v1/me').set('Cookie', oldCookie);
        expect(after.status).toBe(401);
        expect(after.body.message).toBe('Session expired. Please Login again');
    });

    it('backward-compat: a token with no tv claim authenticates a tokenVersion-0 user', async () => {
        // factories.tokenFor signs { id } only (no tv) — exactly the shape of tokens
        // minted before tokenVersion existed. A brand-new user has tokenVersion 0.
        const user = await createUser();
        const legacyCookie = [`token=${tokenFor(user)}`];

        const res = await request(app).get('/api/v1/me').set('Cookie', legacyCookie);

        expect(res.status).toBe(200);
        expect(res.body.user._id).toBe(user._id.toString());
    });

    it('admin role change revokes the target user\'s existing sessions', async () => {
        const target = await createUser({ password: 'password123' });
        const targetCookie = await login(target.email, 'password123');

        const admin = await createAdmin({ password: 'password123' });
        const adminCookie = await login(admin.email, 'password123');

        // Target is authenticated before the role change.
        const before = await request(app).get('/api/v1/me').set('Cookie', targetCookie);
        expect(before.status).toBe(200);

        const roleChange = await request(app)
            .put(`/api/v1/admin/user/${target._id}`)
            .set('Cookie', adminCookie)
            .send({
                name: target.name,
                email: target.email,
                gender: target.gender,
                role: 'admin',
            });
        expect(roleChange.status).toBe(200);

        // The target's pre-change session is revoked (tokenVersion bumped on the target).
        const after = await request(app).get('/api/v1/me').set('Cookie', targetCookie);
        expect(after.status).toBe(401);
        expect(after.body.message).toBe('Session expired. Please Login again');
    });
});
