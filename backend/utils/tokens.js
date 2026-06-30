const jwt = require('jsonwebtoken');
const crypto = require('crypto');
const User = require('../models/userModel');
const RefreshToken = require('../models/refreshTokenModel');

// --- Config (env with safe fallbacks) ---------------------------------------
// ACCESS_TOKEN_SECRET defaults to the legacy JWT_SECRET so already-issued cookies
// keep verifying. REFRESH_TOKEN_SECRET must DIFFER so an access token can never be
// replayed as a refresh token; if unset we derive a distinct value from JWT_SECRET.
const ACCESS_SECRET = process.env.ACCESS_TOKEN_SECRET || process.env.JWT_SECRET;
// Only derive the refresh secret when a base secret exists — otherwise the
// template literal would silently produce the string "undefined_refresh", a
// publicly-known key that signs forgeable refresh tokens (fail-open). Leave it
// undefined so the guard below fails loudly instead.
const REFRESH_SECRET =
    process.env.REFRESH_TOKEN_SECRET ||
    (process.env.JWT_SECRET ? `${process.env.JWT_SECRET}_refresh` : undefined);

// Fail fast at module load with a clear message rather than surfacing the opaque
// jsonwebtoken `secretOrPrivateKey must have a value` at the first sign() call.
if (!ACCESS_SECRET) {
    throw new Error('[tokens] ACCESS_TOKEN_SECRET / JWT_SECRET is not set — cannot sign access tokens');
}
if (!REFRESH_SECRET) {
    throw new Error('[tokens] REFRESH_TOKEN_SECRET is not set and could not be derived (JWT_SECRET missing)');
}
// An access token must never be replayable as a refresh token (see note above).
if (REFRESH_SECRET === ACCESS_SECRET) {
    throw new Error('[tokens] REFRESH secret must differ from ACCESS secret');
}
const ACCESS_EXPIRE = process.env.ACCESS_TOKEN_EXPIRE || '15m';
const REFRESH_EXPIRE = process.env.REFRESH_TOKEN_EXPIRE || '7d';

const ACCESS_PATH = '/';
const REFRESH_PATH = '/api/v1/refresh';

const isProd = () => process.env.NODE_ENV === 'production';

// Parse a jsonwebtoken-style duration ("15m", "7d", "30s", "2h") to milliseconds
// so the cookie maxAge tracks the token lifetime. Falls back to treating a bare
// number as milliseconds.
function parseDurationMs(str) {
    const m = /^(\d+)\s*([smhd])$/.exec(String(str).trim());
    if (!m) return Number(str) || 0;
    const n = Number(m[1]);
    return n * { s: 1000, m: 60000, h: 3600000, d: 86400000 }[m[2]];
}

const ACCESS_MS = parseDurationMs(ACCESS_EXPIRE);
const REFRESH_MS = parseDurationMs(REFRESH_EXPIRE);

// --- Signing / verifying ----------------------------------------------------
function signAccessToken(user) {
    return jwt.sign({ id: user._id, tv: user.tokenVersion || 0 }, ACCESS_SECRET, {
        expiresIn: ACCESS_EXPIRE,
    });
}

function signRefreshToken(user, jti) {
    return jwt.sign({ id: user._id, jti, tv: user.tokenVersion || 0 }, REFRESH_SECRET, {
        expiresIn: REFRESH_EXPIRE,
    });
}

const verifyAccessToken = (token) => jwt.verify(token, ACCESS_SECRET);
const verifyRefreshToken = (token) => jwt.verify(token, REFRESH_SECRET);

// --- Cookies ----------------------------------------------------------------
// Same-origin deployment (Express serves the React build), so SameSite=Lax is
// sufficient and is sent on the SPA's same-origin XHR. Secure only in prod so
// http test/dev still works.
function cookieOptions(maxAgeMs, path) {
    return {
        httpOnly: true,
        secure: isProd(),
        sameSite: 'lax',
        path,
        maxAge: maxAgeMs,
    };
}

function setAuthCookies(res, accessToken, refreshToken) {
    res.cookie('token', accessToken, cookieOptions(ACCESS_MS, ACCESS_PATH));
    res.cookie('refreshToken', refreshToken, cookieOptions(REFRESH_MS, REFRESH_PATH));
}

function clearAuthCookies(res) {
    res.cookie('token', null, { ...cookieOptions(0, ACCESS_PATH), expires: new Date(0) });
    res.cookie('refreshToken', null, { ...cookieOptions(0, REFRESH_PATH), expires: new Date(0) });
}

// --- Session lifecycle ------------------------------------------------------
// Mint a new access+refresh pair: persist the refresh jti, sign both, set cookies.
async function issueSession(user, res) {
    const jti = crypto.randomUUID();
    await RefreshToken.create({
        user: user._id,
        jti,
        expiresAt: new Date(Date.now() + REFRESH_MS),
    });
    const accessToken = signAccessToken(user);
    const refreshToken = signRefreshToken(user, jti);
    setAuthCookies(res, accessToken, refreshToken);
    return { accessToken, refreshToken };
}

// Global kill-switch: bump tokenVersion (invalidates every outstanding access
// token via the auth.js tv check) and delete all of this user's refresh tokens.
async function revokeAllSessions(userId) {
    await User.updateOne({ _id: userId }, { $inc: { tokenVersion: 1 } });
    await RefreshToken.deleteMany({ user: userId });
}

module.exports = {
    signAccessToken,
    signRefreshToken,
    verifyAccessToken,
    verifyRefreshToken,
    cookieOptions,
    setAuthCookies,
    clearAuthCookies,
    issueSession,
    revokeAllSessions,
    ACCESS_MS,
    REFRESH_MS,
};
