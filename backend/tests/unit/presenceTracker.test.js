// Presence transition logic (in-memory path: getClient() -> null). Verifies the 0↔1 edge
// publishing and the read helpers. The Redis path uses the SAME branch logic keyed off the
// atomic INCR/DECR return value, so this exercises the transition contract directly.

jest.mock('../../realtime/bus', () => ({ publish: jest.fn() }));
jest.mock('../../utils/redisClient', () => ({ getClient: jest.fn(() => null) }));

let presence;
let publish;

beforeEach(() => {
    jest.resetModules();
    // eslint-disable-next-line global-require
    publish = require('../../realtime/bus').publish;
    publish.mockClear();
    // eslint-disable-next-line global-require
    presence = require('../../realtime/presenceTracker');
});

const supportFrames = () => publish.mock.calls.filter(([ch]) => ch === 'presence:support').map(([, f]) => f.data);
const inboxFrames = () => publish.mock.calls.filter(([ch]) => ch === 'support:inbox').map(([, f]) => f.data);

describe('presenceTracker — customer', () => {
    it('publishes online only on the 0->1 edge and offline + last-seen on ->0', async () => {
        await presence.onConnect('cust1', 'user');   // 0 -> 1
        await presence.onConnect('cust1', 'user');   // 1 -> 2 (no publish)
        expect(inboxFrames().filter((d) => d.state === 'online')).toHaveLength(1);
        expect(await presence.isOnline('cust1')).toBe(true);

        await presence.onDisconnect('cust1', 'user'); // 2 -> 1 (no publish)
        expect(inboxFrames().filter((d) => d.state === 'offline')).toHaveLength(0);

        await presence.onDisconnect('cust1', 'user'); // 1 -> 0 (offline + last-seen)
        const offline = inboxFrames().filter((d) => d.state === 'offline');
        expect(offline).toHaveLength(1);
        expect(offline[0].senderRole).toBe('customer');
        expect(offline[0].lastSeen).toBeTruthy();
        expect(await presence.isOnline('cust1')).toBe(false);
        expect(await presence.getLastSeen('cust1')).toBeTruthy();
    });
});

describe('presenceTracker — shared support aggregate', () => {
    it('publishes support online on the first agent and offline on the last', async () => {
        await presence.onConnect('agentA', 'admin'); // 0 -> 1 online
        await presence.onConnect('agentB', 'admin'); // 1 -> 2 (no publish)
        expect(supportFrames().filter((d) => d.state === 'online')).toHaveLength(1);
        expect(await presence.isSupportOnline()).toBe(true);

        await presence.onDisconnect('agentA', 'admin'); // 2 -> 1 (no publish)
        await presence.onDisconnect('agentB', 'admin'); // 1 -> 0 offline
        expect(supportFrames().filter((d) => d.state === 'offline')).toHaveLength(1);
        expect(await presence.isSupportOnline()).toBe(false);
    });

    it('support aggregate frame carries the null-user shape', async () => {
        await presence.onConnect('agentA', 'admin');
        const f = supportFrames()[0];
        expect(f).toMatchObject({ userId: null, senderRole: 'support', state: 'online' });
    });
});

describe('presenceTracker — Redis path keys off the atomic counter', () => {
    it('publishes online once when INCR returns 1, not on subsequent increments', async () => {
        const store = new Map();
        const client = {
            incr: async (k) => { const n = (store.get(k) || 0) + 1; store.set(k, n); return n; },
            decr: async (k) => { const n = (store.get(k) || 0) - 1; store.set(k, n); return n; },
            get: async (k) => (store.has(k) ? String(store.get(k)) : null),
            set: async (k, v) => { store.set(k, v); },
            del: async (k) => { store.delete(k); },
        };
        // eslint-disable-next-line global-require
        require('../../utils/redisClient').getClient.mockReturnValue(client);

        await presence.onConnect('c1', 'user'); // incr -> 1 -> online
        await presence.onConnect('c1', 'user'); // incr -> 2 -> no publish
        expect(inboxFrames().filter((d) => d.state === 'online')).toHaveLength(1);
        expect(await presence.isOnline('c1')).toBe(true);

        // restore default null for other suites
        // eslint-disable-next-line global-require
        require('../../utils/redisClient').getClient.mockReturnValue(null);
    });
});
