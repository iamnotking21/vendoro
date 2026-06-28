const { EventEmitter } = require('events');

// Real-time transport. Every SSE subscriber in THIS process attaches to the
// local EventEmitter `local`. How a publish reaches those subscribers depends
// on whether a Redis backplane is configured:
//
//   - No REDIS_URL  -> single instance. publish() emits straight onto `local`.
//   - REDIS_URL set -> multi instance. publish() goes to Redis; a single Redis
//     subscriber on every instance re-emits onto its own `local`, so a publish
//     on instance B reaches SSE clients connected to instance A.
//
// All logical channels (`order:<id>`, `admin:orders`, ...) are multiplexed over
// ONE Redis channel so the number of Redis subscriptions stays constant no
// matter how many orders are being watched.
const local = new EventEmitter();
local.setMaxListeners(0); // bounds are enforced by the SSE handlers, not here

const REDIS_CHANNEL = 'flipkart:realtime';

let redisPub = null;
let redisSub = null;
let redisReady = false;

function initRedis() {
    const url = process.env.REDIS_URL;
    if (!url) return; // single-instance: nothing to wire

    let Redis;
    try {
        Redis = require('ioredis');
    } catch (_) {
        console.log('[realtime] REDIS_URL set but ioredis is not installed — falling back to in-process bus');
        return;
    }

    try {
        redisPub = new Redis(url, { lazyConnect: false, maxRetriesPerRequest: null });
        redisSub = new Redis(url, { lazyConnect: false, maxRetriesPerRequest: null });

        redisPub.on('ready', () => { redisReady = true; console.log('[realtime] Redis backplane connected'); });
        redisPub.on('end', () => { redisReady = false; });
        // ioredis auto-reconnects; log once per error without crashing the app.
        redisPub.on('error', (err) => console.log(`[realtime] Redis pub error: ${err.message}`));
        redisSub.on('error', (err) => console.log(`[realtime] Redis sub error: ${err.message}`));

        redisSub.subscribe(REDIS_CHANNEL, (err) => {
            if (err) console.log(`[realtime] Redis subscribe failed: ${err.message}`);
        });

        // Every instance (including the publisher) fans the message out locally.
        redisSub.on('message', (channel, message) => {
            if (channel !== REDIS_CHANNEL) return;
            try {
                const { logicalChannel, payload } = JSON.parse(message);
                local.emit(logicalChannel, payload);
            } catch (_) {
                /* ignore malformed backplane frame */
            }
        });
    } catch (err) {
        console.log(`[realtime] Redis init failed (${err.message}) — falling back to in-process bus`);
        redisPub = null;
        redisSub = null;
    }
}

initRedis();

// Publish a payload on a logical channel.
function publish(logicalChannel, payload) {
    if (redisPub && redisReady) {
        // Redis re-delivers to this instance's `local` via the subscriber above,
        // so do NOT also emit locally here or same-instance subscribers fire twice.
        redisPub.publish(REDIS_CHANNEL, JSON.stringify({ logicalChannel, payload }));
    } else {
        // No backplane (or not yet connected): in-process delivery.
        local.emit(logicalChannel, payload);
    }
}

// Subscribe to a logical channel. Returns an unsubscribe fn.
function subscribe(logicalChannel, handler) {
    local.on(logicalChannel, handler);
    return () => local.off(logicalChannel, handler);
}

module.exports = { publish, subscribe };
