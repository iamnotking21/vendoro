const mongoose = require('mongoose');

// One document per LIVE refresh token. Presence of a jti == that refresh token
// is still valid; its absence after a successful jwt.verify means the token was
// already rotated or revoked => reuse, which triggers a full session wipe.
const refreshTokenSchema = new mongoose.Schema({
    user: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'User',
        required: true,
        index: true,
    },
    jti: {
        type: String,
        required: true,
        unique: true,
    },
    // TTL index: MongoDB removes the document once `expiresAt` is in the past,
    // so expired refresh tokens self-purge without a cron.
    expiresAt: {
        type: Date,
        required: true,
        index: { expires: 0 },
    },
    createdAt: {
        type: Date,
        default: Date.now,
    },
});

module.exports = mongoose.model('RefreshToken', refreshTokenSchema);
