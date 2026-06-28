// Integration tests for the USER controller (backend/controllers/userController.js).
// Boundaries mocked: Cloudinary (avatar upload/destroy) and SendEmail (mocked globally
// in tests/setup.js). Everything else runs for real against an in-memory Mongo replset.

// --- Cloudinary boundary mock (must be declared before app/controllers load) ---
jest.mock('cloudinary', () => ({
    v2: {
        uploader: {
            // Controller reads myCloud.public_id and myCloud.secure_url.
            upload: jest
                .fn()
                .mockResolvedValue({ public_id: 'mock_avatar_id', secure_url: 'http://img/avatar.png' }),
            destroy: jest.fn().mockResolvedValue({}),
        },
    },
}));

const request = require('supertest');
const mongoose = require('mongoose');
const cloudinary = require('cloudinary');

const app = require('../../app');
const db = require('../helpers/db');
const User = require('../../models/userModel');
const sendEmail = require('../../utils/sendEmail');
const { createUser, createAdmin, cookieFor } = require('../helpers/factories');

const base64Avatar = 'data:image/png;base64,AAAA';

const tokenCookie = (res) =>
    (res.headers['set-cookie'] || []).find((c) => c.startsWith('token='));

beforeAll(() => db.connect());
afterEach(() => db.clear());
afterAll(() => db.close());

describe('POST /api/v1/register (registerUser)', () => {
    it('400s when required fields are missing', async () => {
        const res = await request(app)
            .post('/api/v1/register')
            .send({ email: 'a@test.com', password: 'password123', avatar: base64Avatar });

        expect(res.status).toBe(400);
        expect(res.body.message).toBe('Please enter name, email, gender and password');
    });

    it('400s when avatar is missing', async () => {
        const res = await request(app)
            .post('/api/v1/register')
            .send({ name: 'A', email: 'a@test.com', gender: 'male', password: 'password123' });

        expect(res.status).toBe(400);
        expect(res.body.message).toBe('Please provide an avatar');
    });

    it('creates the user, uploads the avatar, and sets a token cookie', async () => {
        const res = await request(app).post('/api/v1/register').send({
            name: 'Alice',
            email: 'alice@test.com',
            gender: 'female',
            password: 'password123',
            avatar: base64Avatar,
        });

        expect(res.status).toBe(201);
        expect(res.body.success).toBe(true);
        expect(res.body.user.email).toBe('alice@test.com');
        expect(cloudinary.v2.uploader.upload).toHaveBeenCalledTimes(1);
        expect(tokenCookie(res)).toBeDefined();
        expect(await User.findOne({ email: 'alice@test.com' })).not.toBeNull();
    });
});

describe('POST /api/v1/login (loginUser)', () => {
    it('400s when credentials are missing', async () => {
        const res = await request(app).post('/api/v1/login').send({ email: 'a@test.com' });

        expect(res.status).toBe(400);
        expect(res.body.message).toBe('Please Enter Email And Password');
    });

    it('401s for an unknown email', async () => {
        const res = await request(app)
            .post('/api/v1/login')
            .send({ email: 'nobody@test.com', password: 'password123' });

        expect(res.status).toBe(401);
        expect(res.body.message).toBe('Invalid Email or Password');
    });

    it('401s for a wrong password', async () => {
        const user = await createUser({ password: 'password123' });

        const res = await request(app)
            .post('/api/v1/login')
            .send({ email: user.email, password: 'wrongpass1' });

        expect(res.status).toBe(401);
        expect(res.body.message).toBe('Invalid Email or Password');
    });

    it('201s with a token cookie on success', async () => {
        const user = await createUser({ password: 'password123' });

        const res = await request(app)
            .post('/api/v1/login')
            .send({ email: user.email, password: 'password123' });

        expect(res.status).toBe(201);
        expect(res.body.success).toBe(true);
        // Token is cookie-only now (not leaked in the body).
        expect(res.body.token).toBeUndefined();
        expect(tokenCookie(res)).toBeDefined();
    });
});

describe('GET /api/v1/logout (logoutUser)', () => {
    it('clears the token cookie', async () => {
        const res = await request(app).get('/api/v1/logout');

        expect(res.status).toBe(200);
        expect(res.body.message).toBe('Logged Out');
        const cookie = tokenCookie(res);
        expect(cookie).toBeDefined();
        // Expired cookie -> browser drops it.
        expect(cookie).toMatch(/Expires=/i);
    });
});

describe('GET /api/v1/me (getUserDetails)', () => {
    it('returns the logged-in user', async () => {
        const user = await createUser();

        const res = await request(app).get('/api/v1/me').set('Cookie', cookieFor(user));

        expect(res.status).toBe(200);
        expect(res.body.user._id).toBe(user._id.toString());
        expect(res.body.user.email).toBe(user.email);
    });

    it('401s without authentication', async () => {
        const res = await request(app).get('/api/v1/me');

        expect(res.status).toBe(401);
        expect(res.body.message).toBe('Please Login to Access');
    });
});

describe('POST /api/v1/password/forgot (forgotPassword)', () => {
    it('returns a generic 200 (no enumeration) for an unknown email and sends no email', async () => {
        const res = await request(app)
            .post('/api/v1/password/forgot')
            .send({ email: 'nobody@test.com' });

        expect(res.status).toBe(200);
        expect(res.body.success).toBe(true);
        expect(res.body.message).toBe('If an account with that email exists, a password reset link has been sent.');
        expect(sendEmail).not.toHaveBeenCalled();
    });

    it('generates a reset token and sends the email (generic message)', async () => {
        const user = await createUser();

        const res = await request(app)
            .post('/api/v1/password/forgot')
            .send({ email: user.email });

        expect(res.status).toBe(200);
        expect(res.body.message).toBe('If an account with that email exists, a password reset link has been sent.');
        expect(sendEmail).toHaveBeenCalledTimes(1);

        const saved = await User.findById(user._id).select(
            '+resetPasswordToken +resetPasswordExpire'
        );
        expect(saved.resetPasswordToken).toBeTruthy();
        expect(saved.resetPasswordExpire).toBeTruthy();
    });

    it('500s and rolls back the reset fields when sending the email fails', async () => {
        const user = await createUser();
        sendEmail.mockRejectedValueOnce(new Error('smtp'));

        const res = await request(app)
            .post('/api/v1/password/forgot')
            .send({ email: user.email });

        expect(res.status).toBe(500);
        expect(res.body.message).toBe('smtp');

        const saved = await User.findById(user._id).select(
            '+resetPasswordToken +resetPasswordExpire'
        );
        expect(saved.resetPasswordToken).toBeUndefined();
        expect(saved.resetPasswordExpire).toBeUndefined();
    });
});

describe('PUT /api/v1/password/reset/:token (resetPassword)', () => {
    it('404s for an invalid token', async () => {
        const res = await request(app)
            .put('/api/v1/password/reset/not-a-real-token')
            .send({ password: 'newpass123' });

        expect(res.status).toBe(404);
        expect(res.body.message).toBe('Invalid reset password token');
    });

    it('404s for an expired token', async () => {
        const user = await createUser();
        const rawToken = await user.getResetPasswordToken();
        user.resetPasswordExpire = Date.now() - 1000; // already expired
        await user.save({ validateBeforeSave: false });

        const res = await request(app)
            .put(`/api/v1/password/reset/${rawToken}`)
            .send({ password: 'newpass123' });

        expect(res.status).toBe(404);
        expect(res.body.message).toBe('Invalid reset password token');
    });

    it('sets the new password and clears reset fields on success', async () => {
        const user = await createUser();
        const rawToken = await user.getResetPasswordToken();
        await user.save({ validateBeforeSave: false });

        const res = await request(app)
            .put(`/api/v1/password/reset/${rawToken}`)
            .send({ password: 'brandnew123' });

        expect(res.status).toBe(200);
        expect(tokenCookie(res)).toBeDefined();

        const saved = await User.findById(user._id).select(
            '+resetPasswordToken +resetPasswordExpire'
        );
        expect(saved.resetPasswordToken).toBeUndefined();
        expect(saved.resetPasswordExpire).toBeUndefined();

        // the new password actually works
        const login = await request(app)
            .post('/api/v1/login')
            .send({ email: user.email, password: 'brandnew123' });
        expect(login.status).toBe(201);
    });
});

describe('PUT /api/v1/password/update (updatePassword)', () => {
    it('400s for a wrong old password', async () => {
        const user = await createUser({ password: 'password123' });

        const res = await request(app)
            .put('/api/v1/password/update')
            .set('Cookie', cookieFor(user))
            .send({ oldPassword: 'wrongpass1', newPassword: 'brandnew123' });

        expect(res.status).toBe(400);
        expect(res.body.message).toBe('Old Password is Invalid');
    });

    it('updates the password (login with the new one works)', async () => {
        const user = await createUser({ password: 'password123' });

        const res = await request(app)
            .put('/api/v1/password/update')
            .set('Cookie', cookieFor(user))
            .send({ oldPassword: 'password123', newPassword: 'brandnew123' });

        expect(res.status).toBe(201);

        const login = await request(app)
            .post('/api/v1/login')
            .send({ email: user.email, password: 'brandnew123' });
        expect(login.status).toBe(201);
    });
});

describe('PUT /api/v1/me/update (updateProfile)', () => {
    it('updates name and email without touching the avatar', async () => {
        const user = await createUser();

        const res = await request(app)
            .put('/api/v1/me/update')
            .set('Cookie', cookieFor(user))
            .send({ name: 'Renamed', email: 'renamed@test.com', avatar: '' });

        expect(res.status).toBe(200);
        expect(cloudinary.v2.uploader.upload).not.toHaveBeenCalled();

        const saved = await User.findById(user._id);
        expect(saved.name).toBe('Renamed');
        expect(saved.email).toBe('renamed@test.com');
    });

    it('replaces the avatar (destroy old + upload new) when a new avatar is sent', async () => {
        const user = await createUser();
        const oldAvatarId = user.avatar.public_id;

        const res = await request(app)
            .put('/api/v1/me/update')
            .set('Cookie', cookieFor(user))
            .send({ name: 'Renamed', email: 'renamed2@test.com', avatar: base64Avatar });

        expect(res.status).toBe(200);
        expect(cloudinary.v2.uploader.destroy).toHaveBeenCalledWith(oldAvatarId);
        expect(cloudinary.v2.uploader.upload).toHaveBeenCalledTimes(1);

        const saved = await User.findById(user._id);
        expect(saved.avatar.public_id).toBe('mock_avatar_id');
    });
});

describe('admin user management', () => {
    it('GET /api/v1/admin/users returns all users', async () => {
        const admin = await createAdmin();
        await createUser();

        const res = await request(app)
            .get('/api/v1/admin/users')
            .set('Cookie', cookieFor(admin));

        expect(res.status).toBe(200);
        expect(res.body.users.length).toBe(2);
    });

    it('GET /api/v1/admin/user/:id 404s for a missing user', async () => {
        const admin = await createAdmin();
        const id = new mongoose.Types.ObjectId();

        const res = await request(app)
            .get(`/api/v1/admin/user/${id}`)
            .set('Cookie', cookieFor(admin));

        expect(res.status).toBe(404);
        expect(res.body.message).toBe(`User doesn't exist with id: ${id}`);
    });

    it('GET /api/v1/admin/user/:id returns the user when found', async () => {
        const admin = await createAdmin();
        const target = await createUser();

        const res = await request(app)
            .get(`/api/v1/admin/user/${target._id}`)
            .set('Cookie', cookieFor(admin));

        expect(res.status).toBe(200);
        expect(res.body.user._id).toBe(target._id.toString());
    });

    it('PUT /api/v1/admin/user/:id updates the user role', async () => {
        const admin = await createAdmin();
        const target = await createUser();

        const res = await request(app)
            .put(`/api/v1/admin/user/${target._id}`)
            .set('Cookie', cookieFor(admin))
            .send({ name: target.name, email: target.email, gender: 'male', role: 'admin' });

        expect(res.status).toBe(200);
        const saved = await User.findById(target._id);
        expect(saved.role).toBe('admin');
    });

    it('DELETE /api/v1/admin/user/:id 404s for a missing user', async () => {
        const admin = await createAdmin();
        const id = new mongoose.Types.ObjectId();

        const res = await request(app)
            .delete(`/api/v1/admin/user/${id}`)
            .set('Cookie', cookieFor(admin));

        expect(res.status).toBe(404);
        expect(res.body.message).toBe(`User doesn't exist with id: ${id}`);
    });

    it('DELETE /api/v1/admin/user/:id removes the user', async () => {
        const admin = await createAdmin();
        const target = await createUser();

        const res = await request(app)
            .delete(`/api/v1/admin/user/${target._id}`)
            .set('Cookie', cookieFor(admin));

        expect(res.status).toBe(200);
        expect(res.body.success).toBe(true);
        expect(await User.findById(target._id)).toBeNull();
    });
});
