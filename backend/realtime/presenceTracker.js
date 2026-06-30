const { publish } = require('./bus');
const { getClient } = require('../utils/redisClient');

// F9 real-time chat — PRESENCE (realtime contract §5). Online/away/offline is a DERIVED,
// EPHEMERAL signal: never a field on any document, computed purely from live SSE
// connections. streamController calls onConnect/onDisconnect ONLY from the chat/notif
// stream (the stream the chat client actually opens), so "online" == "has ≥1 open chat SSE
// stream" — reachable-for-chat (realtime R7).
//
// MULTI-INSTANCE (realtime R6 — the seam the WAVE-1 note flagged is now wired): the
// connection COUNTERS live in a SHARED store when REDIS_URL is configured, so they are
// correct across N app instances:
//   - per-user open-stream count → `presence:user:<id>`        (INCR / DECR)
//   - shared-Support agent count → `presence:support:agents`   (INCR / DECR)
//   - per-user last-seen         → `presence:lastseen:<id>`    (SET / GET / DEL)
// Transition publishes (0↔1 edges) key off the ATOMIC INCR/DECR RETURN VALUE, so exactly
// ONE instance publishes the online/offline frame no matter which instance the socket lands
// on (the bus already fans the published frame to every instance via Redis pub/sub). With NO
// Redis, the same logic runs against the in-memory maps below — correct for single-instance.
//
// CAVEAT (documented): a process that crashes without firing onDisconnect leaks its Redis
// counters (a user stays "online"). The production hardening is per-connection keys with a
// heartbeat TTL; that is a follow-up. All ops here are BEST-EFFORT — a store error never
// throws into the stream (presence is a courtesy, never load-bearing).
//
// FRAME (realtime §2.4, FROZEN): { userId|null, senderRole, state, lastSeen|null }.
// CHANNELS: a customer's transition → 'support:inbox'; the support aggregate → 'presence:support'.

const SUPPORT_INBOX = 'support:inbox';
const PRESENCE_SUPPORT = 'presence:support';

const KEY = {
    user: (id) => `presence:user:${id}`,
    lastSeen: (id) => `presence:lastseen:${id}`,
    agents: 'presence:support:agents',
};

// In-memory fallback state (single-instance / no Redis). Per process.
const streamCounts = new Map(); // userId -> open chat-stream ref-count
const lastSeenMem = new Map();  // userId -> Date
let supportAgentsMem = 0;       // open support/admin streams (aggregate)

// --- counter primitives, abstracted over Redis-or-memory (all async, all best-effort) ---
async function incr(key, memBump) {
    const client = getClient();
    if (client) return client.incr(key);
    return memBump(1);
}
async function decr(key, memBump) {
    const client = getClient();
    if (client) {
        const next = await client.decr(key);
        if (next <= 0) await client.del(key); // floor at 0 + tidy the key
        return Math.max(0, next);
    }
    return memBump(-1);
}

const bumpUser = (userId) => (delta) => {
    const next = Math.max(0, (streamCounts.get(userId) || 0) + delta);
    if (next === 0) streamCounts.delete(userId);
    else streamCounts.set(userId, next);
    return next;
};
const bumpAgents = (delta) => {
    supportAgentsMem = Math.max(0, supportAgentsMem + delta);
    return supportAgentsMem;
};

async function readCount(key, memGet) {
    const client = getClient();
    if (client) {
        const v = await client.get(key);
        return parseInt(v || '0', 10) || 0;
    }
    return memGet();
}

// A customer comes online (0->1) -> tell support. An agent coming online bumps the shared
// aggregate; only its 0->1 edge publishes one frame for the whole "is support staffed" signal.
async function onConnect(userId, role) {
    try {
        if (role === 'admin') {
            const agents = await incr(KEY.agents, bumpAgents);
            if (agents === 1) {
                publish(PRESENCE_SUPPORT, {
                    event: 'presence',
                    data: { userId: null, senderRole: 'support', state: 'online', lastSeen: null },
                });
            }
            return;
        }
        const count = await incr(KEY.user(userId), bumpUser(userId));
        if (count === 1) {
            const client = getClient();
            if (client) await client.del(KEY.lastSeen(userId)); else lastSeenMem.delete(userId);
            publish(SUPPORT_INBOX, {
                event: 'presence',
                data: { userId: userId.toString(), senderRole: 'customer', state: 'online', lastSeen: null },
            });
        }
    } catch (_) { /* best-effort: a presence-store error never breaks the stream */ }
}

// A customer's LAST stream closing (->0) flips them offline with a last-seen. An agent's last
// stream closing flips the shared aggregate offline (1->0 edge).
async function onDisconnect(userId, role) {
    try {
        if (role === 'admin') {
            const agents = await decr(KEY.agents, bumpAgents);
            if (agents === 0) {
                publish(PRESENCE_SUPPORT, {
                    event: 'presence',
                    data: { userId: null, senderRole: 'support', state: 'offline', lastSeen: new Date().toISOString() },
                });
            }
            return;
        }
        const count = await decr(KEY.user(userId), bumpUser(userId));
        if (count === 0) {
            const seen = new Date().toISOString();
            const client = getClient();
            if (client) await client.set(KEY.lastSeen(userId), seen); else lastSeenMem.set(userId, new Date(seen));
            publish(SUPPORT_INBOX, {
                event: 'presence',
                data: { userId: userId.toString(), senderRole: 'customer', state: 'offline', lastSeen: seen },
            });
        }
    } catch (_) { /* best-effort */ }
}

// Read helpers — used by the connect snapshot ('ready'.supportOnline) and the offline-notify
// gate (chatNotify). Async (they may hit Redis); defensive (false/null on store error).
async function isOnline(userId) {
    try {
        return (await readCount(KEY.user(userId), () => (streamCounts.get(userId) || 0))) > 0;
    } catch (_) { return false; }
}

async function getLastSeen(userId) {
    try {
        const client = getClient();
        if (client) return (await client.get(KEY.lastSeen(userId))) || null;
        const d = lastSeenMem.get(userId);
        return d ? d.toISOString() : null;
    } catch (_) { return null; }
}

async function isSupportOnline() {
    try {
        return (await readCount(KEY.agents, () => supportAgentsMem)) > 0;
    } catch (_) { return false; }
}

module.exports = {
    onConnect,
    onDisconnect,
    isOnline,
    getLastSeen,
    isSupportOnline,
};
