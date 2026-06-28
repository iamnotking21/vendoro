const crypto = require('crypto');
const jwt = require('jsonwebtoken');
const bcrypt = require('bcryptjs');
const User = require('../../models/userModel');
const db = require('../helpers/db');
const { createUser } = require('../helpers/factories');

beforeAll(() => db.connect());
afterEach(() => db.clear());
afterAll(() => db.close());

describe('userModel pre-save password hashing', () => {
    it('hashes the password on create (stored value is not the plaintext)', async () => {
        await createUser({ password: 'password123' });

        // password is select:false — must opt back in to read it
        const stored = await User.findOne().select('+password');
        expect(stored.password).not.toBe('password123');
        expect(await bcrypt.compare('password123', stored.password)).toBe(true);
    });

    it('does NOT re-hash the password when an unrelated field changes', async () => {
        await createUser({ password: 'password123' });

        const before = await User.findOne().select('+password');
        const originalHash = before.password;

        before.name = 'Renamed User';
        await before.save();

        const after = await User.findOne().select('+password');
        expect(after.name).toBe('Renamed User');
        // unchanged password must keep the exact same hash (no double-hash)
        expect(after.password).toBe(originalHash);
    });
});

describe('userModel.getJWTToken', () => {
    it('returns a JWT verifiable with JWT_SECRET whose id is the user id', async () => {
        const user = await createUser();

        const token = user.getJWTToken();
        const decoded = jwt.verify(token, process.env.JWT_SECRET);

        expect(decoded.id).toBe(user._id.toString());
    });
});

describe('userModel.comparePassword', () => {
    it('returns true for the correct password and false for a wrong one', async () => {
        await createUser({ password: 'password123' });
        const user = await User.findOne().select('+password');

        expect(await user.comparePassword('password123')).toBe(true);
        expect(await user.comparePassword('wrong-password')).toBe(false);
    });
});

describe('userModel.getResetPasswordToken', () => {
    it('returns a raw token and stores its sha256 hash with a ~15min expiry', async () => {
        const user = await createUser();

        const before = Date.now();
        const rawToken = await user.getResetPasswordToken();
        const after = Date.now();

        expect(typeof rawToken).toBe('string');
        expect(rawToken).toMatch(/^[0-9a-f]{40}$/); // 20 random bytes as hex

        const expectedHash = crypto
            .createHash('sha256')
            .update(rawToken)
            .digest('hex');
        expect(user.resetPasswordToken).toBe(expectedHash);

        const expireMs = new Date(user.resetPasswordExpire).getTime();
        const FIFTEEN_MIN = 15 * 60 * 1000;
        expect(expireMs).toBeGreaterThanOrEqual(before + FIFTEEN_MIN - 1000);
        expect(expireMs).toBeLessThanOrEqual(after + FIFTEEN_MIN + 1000);
    });
});
