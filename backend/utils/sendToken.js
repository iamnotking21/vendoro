const { issueSession } = require('./tokens');

// Issues a fresh access+refresh session (sets both httpOnly cookies) and responds.
// The JWT is intentionally NOT returned in the body — the cookie is the only
// transport, so a leaked response body can't seed a token in client storage.
const sendToken = async (user, statusCode, res) => {
    await issueSession(user, res);

    res.status(statusCode).json({
        success: true,
        user,
    });
}

module.exports = sendToken;
