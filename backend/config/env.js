// Centralized environment loader. Require this FIRST in every entry point
// (server.js, seeder.js) before any module that reads process.env at load time
// (e.g. utils/tokens.js, middlewares/rateLimit.js).
//
// Why this file exists: dotenv was previously loaded in app.js with a RELATIVE
// path ('backend/config/config.env'), which resolves against process.cwd().
// Started from any directory other than the repo root, dotenv silently hit
// ENOENT and JWT_SECRET stayed undefined — surfacing later as the cryptic
// `secretOrPrivateKey must have a value` from deep inside jsonwebtoken.
//
// Fixes applied here:
//   1. Absolute path (path.join(__dirname, ...)) — independent of cwd.
//   2. Unconditional load — no NODE_ENV gate. dotenv does NOT override vars
//      already set by the platform (prod) or the test harness, so injected
//      values still win; this only fills in what the platform didn't provide.
//   3. Fail-fast validation that NAMES the missing variable instead of letting
//      a request-time 500 surface the opaque jsonwebtoken error.
const path = require('path');

// config.env lives alongside this file, so __dirname resolves it regardless of cwd.
require('dotenv').config({ path: path.join(__dirname, 'config.env') });

// The test harness (tests/helpers/env.js, loaded via jest setupFiles) injects all
// required vars before any module loads, so skip the guard there.
if (process.env.NODE_ENV !== 'test') {
    const missing = ['JWT_SECRET', 'MONGO_URI'].filter((k) => !process.env[k]);

    // REFRESH_TOKEN_SECRET is OPTIONAL by design — when unset, tokens.js derives
    // a distinct value from JWT_SECRET. But the placeholder shipped in
    // config.env.example is a publicly-known key; reject it if it ever reaches a
    // running process.
    if (process.env.REFRESH_TOKEN_SECRET === 'change-me-to-a-distinct-secret') {
        missing.push('REFRESH_TOKEN_SECRET (still set to the example placeholder — change it to a distinct value)');
    }

    if (missing.length) {
        throw new Error(
            `[startup] Missing/invalid required environment variable(s): ${missing.join(', ')}. ` +
            `Set them in backend/config/config.env (copy from config.env.example) ` +
            `or in your deployment platform's environment configuration.`
        );
    }
}

module.exports = {};
