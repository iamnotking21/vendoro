// Shared ioredis COMMAND connection for feature code that needs Redis for
// plain key/value work (rate limiting, future caches). This is intentionally
// separate from the realtime backplane in realtime/bus.js:
//
//   - bus.js owns a pub client and a SUBSCRIBE client. A subscriber socket
//     cannot issue normal commands, and borrowing the pub socket would couple
//     realtime traffic to rate-limit traffic (shared backoff/error state).
//   - rate-limit-redis needs a `sendCommand`-capable client, which is exactly
//     this dedicated command socket.
//
// Conventions mirror bus.js exactly: lazy require of ioredis inside try/catch,
// returns null when REDIS_URL is unset, logs once on error, and NEVER throws —
// callers fall back to in-memory behaviour when this returns null.
let client = null;
let initialized = false;

function getClient() {
    if (initialized) return client;
    initialized = true;

    const url = process.env.REDIS_URL;
    if (!url) return null; // single-instance: no shared store, callers fall back

    let Redis;
    try {
        Redis = require('ioredis');
    } catch (_) {
        console.log('[redis] REDIS_URL set but ioredis is not installed — falling back to in-memory store');
        return null;
    }

    try {
        // ioredis buffers commands until the socket is ready, so consumers can
        // be wired at startup without waiting for the connection.
        client = new Redis(url, { maxRetriesPerRequest: null });
        client.on('ready', () => console.log('[redis] command client connected'));
        client.on('error', (err) => console.log(`[redis] command client error: ${err.message}`));
    } catch (err) {
        console.log(`[redis] command client init failed (${err.message}) — falling back to in-memory store`);
        client = null;
    }

    return client;
}

module.exports = { getClient };
