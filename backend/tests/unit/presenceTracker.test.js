// Presence heartbeat-TTL logic (in-memory path: getClient() -> null). Verifies per-connection
// 0↔1 edge publishing AND crash-safety: a connection that stops heartbeating goes stale and is
// pruned (reads as offline) without ever firing onDisconnect. The Redis path uses the SAME
// freshness logic over a sorted set.

jest.mock('../../realtime/bus', () => ({ publish: jest.fn() }));
jest.mock('../../utils/redisClient', () => ({ getClient: jest.fn(() => null) }));

let presence;
let publish;
let nowSpy;
let clock;

beforeEach(() => {
    jest.resetModules();
    clock = 1_000_000;
    nowSpy = jest.spyOn(Date, 'now').mockImplementation(() => clock);
    // eslint-disable-next-line global-require
    publish = require('../../realtime/bus').publish;
    publish.mockClear();
    // eslint-disable-next-line global-require
    presence = require('../../realtime/presenceTracker');
});
afterEach(() => nowSpy.mockRestore());

const inbox = () => publish.mock.calls.filter(([ch]) => ch === 'support:inbox').map(([, f]) => f.data);
const supp = () => publish.mock.calls.filter(([ch]) => ch === 'presence:support').map(([, f]) => f.data);

describe('presenceTracker — per-connection edges', () => {
    it('publishes online on the first connection and offline when the last closes', async () => {
        await presence.onConnect('c1', 'user', 'conn1'); // 0 -> 1 online
        await presence.onConnect('c1', 'user', 'conn2'); // 1 -> 2 (no publish)
        expect(inbox().filter((d) => d.state === 'online')).toHaveLength(1);
        expect(await presence.isOnline('c1')).toBe(true);

        await presence.onDisconnect('c1', 'user', 'conn1'); // 2 -> 1 (no publish)
        expect(inbox().filter((d) => d.state === 'offline')).toHaveLength(0);

        await presence.onDisconnect('c1', 'user', 'conn2'); // 1 -> 0 offline
        expect(inbox().filter((d) => d.state === 'offline')).toHaveLength(1);
        expect(await presence.isOnline('c1')).toBe(false);
        expect(await presence.getLastSeen('c1')).toBeTruthy();
    });

    it('support aggregate: online on first agent, offline on last', async () => {
        await presence.onConnect('a1', 'admin', 'ca');
        await presence.onConnect('a2', 'admin', 'cb');
        expect(supp().filter((d) => d.state === 'online')).toHaveLength(1);
        expect(await presence.isSupportOnline()).toBe(true);
        await presence.onDisconnect('a1', 'admin', 'ca');
        await presence.onDisconnect('a2', 'admin', 'cb');
        expect(supp().filter((d) => d.state === 'offline')).toHaveLength(1);
        expect(await presence.isSupportOnline()).toBe(false);
    });
});

describe('presenceTracker — heartbeat-TTL crash safety', () => {
    it('a connection that stops heartbeating goes stale and reads offline (no disconnect)', async () => {
        await presence.onConnect('c1', 'user', 'conn1');
        expect(await presence.isOnline('c1')).toBe(true);

        // simulate the owning instance dying: no heartbeat, no onDisconnect. Advance past TTL.
        clock += presence.PRESENCE_TTL_MS + 1;
        expect(await presence.isOnline('c1')).toBe(false); // pruned — never leaks "online"
    });

    it('a heartbeat within the TTL keeps the connection fresh', async () => {
        await presence.onConnect('c1', 'user', 'conn1');
        clock += presence.PRESENCE_TTL_MS - 5000;
        await presence.heartbeat('c1', 'user', 'conn1'); // refresh
        clock += presence.PRESENCE_TTL_MS - 5000;        // total > TTL since connect, but < TTL since heartbeat
        expect(await presence.isOnline('c1')).toBe(true);
    });
});

describe('presenceTracker — Redis path freshness', () => {
    it('prunes stale members from the sorted set on read', async () => {
        const z = new Map(); // key -> Map<member, score>
        const zget = (k) => { if (!z.has(k)) z.set(k, new Map()); return z.get(k); };
        const client = {
            zadd: async (k, score, m) => { zget(k).set(m, Number(score)); },
            zrem: async (k, m) => { zget(k).delete(m); },
            zcard: async (k) => zget(k).size,
            zremrangebyscore: async (k, min, max) => {
                const hi = String(max).startsWith('(') ? Number(String(max).slice(1)) : Number(max);
                for (const [m, s] of zget(k)) if (s < hi) zget(k).delete(m);
            },
            get: async () => null,
            set: async () => {},
            del: async () => {},
        };
        // eslint-disable-next-line global-require
        require('../../utils/redisClient').getClient.mockReturnValue(client);

        await presence.onConnect('c1', 'user', 'conn1');
        expect(await presence.isOnline('c1')).toBe(true);
        clock += presence.PRESENCE_TTL_MS + 1;
        expect(await presence.isOnline('c1')).toBe(false);

        // eslint-disable-next-line global-require
        require('../../utils/redisClient').getClient.mockReturnValue(null);
    });
});
