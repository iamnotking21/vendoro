const { publish } = require('./bus');
const { getClient } = require('../utils/redisClient');

// F9 real-time chat — PRESENCE (realtime contract §5). Online/away/offline is a DERIVED,
// EPHEMERAL signal computed from live SSE connections (never a document field).
//
// HEARTBEAT-TTL model (the WAVE-1 R6 seam, hardened): every open chat stream is tracked as a
// distinct CONNECTION with a freshness timestamp, refreshed by the stream's heartbeat. A user
// is "online" iff they have ≥1 connection heartbeated within PRESENCE_TTL_MS. This is what
// makes presence CRASH-SAFE across instances: if an app instance dies without firing
// onDisconnect, its connections simply go STALE and are pruned on the next read/connect — they
// can never leak a permanently-"online" user (the failure mode of a raw INCR/DECR counter).
//
// MULTI-INSTANCE: connections live in a SHARED Redis sorted set per subject when REDIS_URL is
// set (member=connId, score=last-heartbeat ms): `presence:user:<id>`, `presence:support:agents`.
// "fresh count" = ZCARD after pruning members with score < now-TTL. With no Redis the same logic
// runs over in-memory maps (single-instance). The published online/offline transition frames are
// BEST-EFFORT (a rare double-online across instances is harmless — presence is a STATE, not a
// counter — and the authoritative read path is always TTL-pruned). Crash-driven offline has no
// disconnect event, so no offline FRAME fires, but isOnline() reads false after the TTL — and
// the realtime contract already self-heals presence on the client's reconnect/refetch.
//
// FRAME (realtime §2.4, FROZEN): { userId|null, senderRole, state, lastSeen|null }.

const SUPPORT_INBOX = 'support:inbox';
const PRESENCE_SUPPORT = 'presence:support';
// A connection is fresh for 60s; streamController refreshes well inside that (≈20s).
const PRESENCE_TTL_MS = parseInt(process.env.CHAT_PRESENCE_TTL_MS, 10) || 60000;

const KEY = {
    user: (id) => `presence:user:${id}`,
    lastSeen: (id) => `presence:lastseen:${id}`,
    agents: 'presence:support:agents',
};

// In-memory fallback (single-instance). userConns: userId -> Map<connId, tsMs>.
const userConns = new Map();
const agentConns = new Map();   // connId -> tsMs
const lastSeenMem = new Map();  // userId -> iso string

const nowMs = () => Date.now();
const getUserMap = (userId) => {
    let m = userConns.get(userId);
    if (!m) { m = new Map(); userConns.set(userId, m); }
    return m;
};
const pruneMem = (map, min) => { for (const [m, ts] of map) if (ts < min) map.delete(m); };

const redisKeyFor = (kind, userId) => (kind === 'agent' ? KEY.agents : KEY.user(userId));
const memMapFor = (kind, userId) => (kind === 'agent' ? agentConns : getUserMap(userId));
const kindFor = (role) => (role === 'admin' ? 'agent' : 'user');

// Add/refresh a connection; return the fresh count BEFORE adding (for 0->1 edge detection).
async function addConn(kind, userId, connId, t) {
    const client = getClient();
    if (client) {
        const key = redisKeyFor(kind, userId);
        await client.zremrangebyscore(key, '-inf', `(${t - PRESENCE_TTL_MS}`); // prune stale
        const before = await client.zcard(key);
        await client.zadd(key, t, connId);
        return before;
    }
    const map = memMapFor(kind, userId);
    pruneMem(map, t - PRESENCE_TTL_MS);
    const before = map.size;
    map.set(connId, t);
    return before;
}

// Remove a connection; return the fresh count AFTER removal (for 1->0 edge detection).
async function removeConn(kind, userId, connId, t) {
    const client = getClient();
    if (client) {
        const key = redisKeyFor(kind, userId);
        await client.zrem(key, connId);
        await client.zremrangebyscore(key, '-inf', `(${t - PRESENCE_TTL_MS}`);
        return client.zcard(key);
    }
    const map = memMapFor(kind, userId);
    map.delete(connId);
    pruneMem(map, t - PRESENCE_TTL_MS);
    const after = map.size;
    if (kind !== 'agent' && after === 0) userConns.delete(userId);
    return after;
}

async function freshCount(kind, userId, t) {
    const client = getClient();
    if (client) {
        const key = redisKeyFor(kind, userId);
        await client.zremrangebyscore(key, '-inf', `(${t - PRESENCE_TTL_MS}`);
        return client.zcard(key);
    }
    const map = kind === 'agent' ? agentConns : userConns.get(userId);
    if (!map) return 0;
    pruneMem(map, t - PRESENCE_TTL_MS);
    return map.size;
}

const onlineFrame = (kind, userId) => (kind === 'agent'
    ? { userId: null, senderRole: 'support', state: 'online', lastSeen: null }
    : { userId: userId.toString(), senderRole: 'customer', state: 'online', lastSeen: null });
const channelFor = (kind) => (kind === 'agent' ? PRESENCE_SUPPORT : SUPPORT_INBOX);

// A connection opens. Publishes the online frame only on the 0->1 fresh-count edge.
async function onConnect(userId, role, connId) {
    try {
        const kind = kindFor(role);
        const before = await addConn(kind, userId, connId, nowMs());
        if (before === 0) {
            if (kind === 'user') {
                const client = getClient();
                if (client) await client.del(KEY.lastSeen(userId)); else lastSeenMem.delete(userId);
            }
            publish(channelFor(kind), { event: 'presence', data: onlineFrame(kind, userId) });
        }
    } catch (_) { /* best-effort: a presence-store error never breaks the stream */ }
}

// Refresh a connection's freshness (called on the stream heartbeat). No publish.
async function heartbeat(userId, role, connId) {
    try {
        const kind = kindFor(role);
        const t = nowMs();
        const client = getClient();
        if (client) await client.zadd(redisKeyFor(kind, userId), t, connId);
        else memMapFor(kind, userId).set(connId, t);
    } catch (_) { /* best-effort */ }
}

// A connection closes cleanly. Publishes offline + last-seen on the 1->0 fresh-count edge.
async function onDisconnect(userId, role, connId) {
    try {
        const kind = kindFor(role);
        const after = await removeConn(kind, userId, connId, nowMs());
        if (after === 0) {
            const seen = new Date().toISOString();
            if (kind === 'user') {
                const client = getClient();
                if (client) await client.set(KEY.lastSeen(userId), seen); else lastSeenMem.set(userId, seen);
            }
            publish(channelFor(kind), {
                event: 'presence',
                data: kind === 'agent'
                    ? { userId: null, senderRole: 'support', state: 'offline', lastSeen: seen }
                    : { userId: userId.toString(), senderRole: 'customer', state: 'offline', lastSeen: seen },
            });
        }
    } catch (_) { /* best-effort */ }
}

// Reads (TTL-pruned, so a crashed instance's connections never read as online).
async function isOnline(userId) {
    try { return (await freshCount('user', userId, nowMs())) > 0; } catch (_) { return false; }
}
async function isSupportOnline() {
    try { return (await freshCount('agent', null, nowMs())) > 0; } catch (_) { return false; }
}
async function getLastSeen(userId) {
    try {
        const client = getClient();
        if (client) return (await client.get(KEY.lastSeen(userId))) || null;
        return lastSeenMem.get(userId) || null;
    } catch (_) { return null; }
}

module.exports = {
    onConnect,
    heartbeat,
    onDisconnect,
    isOnline,
    getLastSeen,
    isSupportOnline,
    PRESENCE_TTL_MS,
};
