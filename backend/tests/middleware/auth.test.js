const { isAuthenticatedUser, authorizeRoles } = require('../../middlewares/auth');
const db = require('../helpers/db');
const { createUser, tokenFor } = require('../helpers/factories');

beforeAll(() => db.connect());
afterEach(() => db.clear());
afterAll(() => db.close());

describe('isAuthenticatedUser', () => {
    it('forwards a 401 when no token cookie is present', async () => {
        const req = { cookies: {} };
        const next = jest.fn();

        await isAuthenticatedUser(req, {}, next);

        expect(next).toHaveBeenCalledTimes(1);
        const err = next.mock.calls[0][0];
        expect(err).toBeInstanceOf(Error);
        expect(err.statusCode).toBe(401);
        expect(req.user).toBeUndefined();
    });

    it('sets req.user and calls next() with no error for a valid token of an existing user', async () => {
        const user = await createUser();
        const req = { cookies: { token: tokenFor(user) } };
        const next = jest.fn();

        await isAuthenticatedUser(req, {}, next);

        expect(next).toHaveBeenCalledTimes(1);
        expect(next.mock.calls[0][0]).toBeUndefined(); // next() called clean
        expect(req.user).toBeDefined();
        expect(req.user._id.toString()).toBe(user._id.toString());
    });

    it('forwards a 401 when the token is valid but the user no longer exists', async () => {
        const user = await createUser();
        const token = tokenFor(user);
        await user.deleteOne(); // user gone, token still signed/valid

        const req = { cookies: { token } };
        const next = jest.fn();

        await isAuthenticatedUser(req, {}, next);

        expect(next).toHaveBeenCalledTimes(1);
        const err = next.mock.calls[0][0];
        expect(err).toBeInstanceOf(Error);
        expect(err.statusCode).toBe(401);
    });
});

describe('authorizeRoles', () => {
    it('forwards a 403 when the user role is not in the allowed list', () => {
        const req = { user: { role: 'user' } };
        const next = jest.fn();

        authorizeRoles('admin')(req, {}, next);

        expect(next).toHaveBeenCalledTimes(1);
        const err = next.mock.calls[0][0];
        expect(err).toBeInstanceOf(Error);
        expect(err.statusCode).toBe(403);
    });

    it('calls next() with no error when the user role is allowed', () => {
        const req = { user: { role: 'admin' } };
        const next = jest.fn();

        authorizeRoles('admin')(req, {}, next);

        expect(next).toHaveBeenCalledTimes(1);
        expect(next.mock.calls[0][0]).toBeUndefined();
    });
});
