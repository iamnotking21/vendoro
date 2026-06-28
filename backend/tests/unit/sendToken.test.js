const { verifyAccessToken, verifyRefreshToken } = require('../../utils/tokens');
const sendToken = require('../../utils/sendToken');
const RefreshToken = require('../../models/refreshTokenModel');
const db = require('../helpers/db');
const { createUser } = require('../helpers/factories');

// sendToken now issues an access+refresh session: it persists a RefreshToken
// document and sets two httpOnly cookies. It no longer returns the JWT in the body.
beforeAll(() => db.connect());
afterEach(() => db.clear());
afterAll(() => db.close());

function makeRes() {
    return {
        status: jest.fn().mockReturnThis(),
        cookie: jest.fn().mockReturnThis(),
        json: jest.fn().mockReturnThis(),
    };
}

const cookieCall = (res, name) => res.cookie.mock.calls.find((c) => c[0] === name);

describe('sendToken', () => {
    it('sets httpOnly access + refresh cookies, persists the refresh token, and omits the token from the body', async () => {
        const user = await createUser();
        const res = makeRes();

        await sendToken(user, 201, res);

        expect(res.status).toHaveBeenCalledWith(201);

        // Two cookies: 'token' (access, path '/') and 'refreshToken' (path '/api/v1/refresh').
        const access = cookieCall(res, 'token');
        const refresh = cookieCall(res, 'refreshToken');
        expect(access).toBeDefined();
        expect(refresh).toBeDefined();
        expect(access[2]).toEqual(expect.objectContaining({ httpOnly: true, path: '/' }));
        expect(refresh[2]).toEqual(
            expect.objectContaining({ httpOnly: true, path: '/api/v1/refresh' })
        );

        // Access cookie is a valid access JWT for this user; refresh carries a jti.
        const decodedAccess = verifyAccessToken(access[1]);
        expect(decodedAccess.id).toBe(user._id.toString());
        const decodedRefresh = verifyRefreshToken(refresh[1]);
        expect(decodedRefresh.id).toBe(user._id.toString());
        expect(typeof decodedRefresh.jti).toBe('string');

        // The refresh jti is persisted (one live session).
        const stored = await RefreshToken.findOne({ jti: decodedRefresh.jti });
        expect(stored).not.toBeNull();
        expect(stored.user.toString()).toBe(user._id.toString());

        // Body carries the user but NOT the raw token.
        const body = res.json.mock.calls[0][0];
        expect(body.success).toBe(true);
        expect(body.user).toBe(user);
        expect(body.token).toBeUndefined();
    });
});
