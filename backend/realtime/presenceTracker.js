const { publish } = require('./bus');

// F9 real-time chat — PRESENCE (realtime contract §5). Online/away/offline is a
// DERIVED, EPHEMERAL signal: it is NOT a field on any document and is never
// persisted (schema contract: presence `state` is realtime-only). It is computed
// purely from the live SSE connection map this module owns.
//
// WHY ITS OWN REF-COUNT (not the shared `activeStreams` Map in streamController):
// `activeStreams` is a SHARED per-user budget across order / admin / notification
// streams — a user with an order-tracking stream open but no chat stream is NOT
// "reachable for chat". So presence is CHAT-STREAM-SCOPED: streamController calls
// onConnect/onDisconnect ONLY from streamNotifications (the stream the chat client
// actually opens), and this module keeps its own ref-count. "online" therefore means
// "has ≥1 open notifications/chat SSE stream" — the reachable-for-chat semantics we
// want (realtime R7: this is reachability, NOT per-conversation focus — that is P2).
//
// FRAME (realtime §2.4, FROZEN): { userId|null, senderRole, state, lastSeen|null }.
//   state ∈ {'online','away','offline'} — MVP emits 'online'/'offline' ('away' reserved).
//   lastSeen is an ISO string when state!=='online', else null.
//   userId:null + senderRole:'support' == the shared-Support aggregate (online iff
//   ≥1 agent connected). Frames are published on 0↔1 transitions ONLY (never per
//   keystroke), so the channel is bounded.
//
// CHANNELS (realtime §1):
//   a CUSTOMER's transition          -> 'support:inbox'    (agents see customer online / last seen)
//   the shared-SUPPORT aggregate     -> 'presence:support' (all customers see "Support online/away")
// Every publish rides the SAME bus.publish + {event,data} envelope as everything else.
//
// !!! MULTI-INSTANCE CAVEAT (realtime R6, FLAGGED — single-instance assumption) !!!
// With the Redis backplane enabled, the presence FRAMES fan out across instances for
// free (bus.publish -> Redis -> every instance's `local`). BUT the COUNTERS below
// (`streamCounts`, `supportAgents`) are PER-PROCESS. Across N instances:
//   - `supportAgents` is wrong: instance B thinks Support is offline while an agent
//     is connected to instance A, so a customer on B never sees "Support online" and
//     the 0->1 / 1->0 aggregate transitions misfire (double-online, premature-offline).
//   - `isSupportOnline()` (read into the connect snapshot) reflects only THIS process.
//   - `lastSeen` is local — a customer's last-seen recorded on A is invisible on B.
// MVP is single-instance and CORRECT as-is. To scale out, P-scale must move these
// counters to a SHARED store: Redis `INCR`/`DECR` keys per user + a `support:agents`
// counter on connect/disconnect, with `isSupportOnline()` / `getLastSeen()` reading
// Redis. This module is the single seam where that swap happens; the publish side and
// frame shapes do not change. Hand off to scalability-architect.

const SUPPORT_INBOX = 'support:inbox';
const PRESENCE_SUPPORT = 'presence:support';

// All state is in-memory, per process (see the R6 caveat above).
const streamCounts = new Map(); // userId -> open chat-stream ref-count (cap 5 already enforced upstream)
const lastSeen = new Map();     // userId -> Date, set the moment a user's count hits 0
let supportAgents = 0;          // how many support/admin chat streams are open right now (aggregate)

// A customer comes online (0->1 streams) -> tell support. An agent coming online
// bumps the shared-Support aggregate; only its 0->1 edge publishes (one frame for
// the whole "is any agent staffing support" signal, not one per agent).
function onConnect(userId, role) {
    const prev = streamCounts.get(userId) || 0;
    streamCounts.set(userId, prev + 1);

    if (role === 'admin') {
        supportAgents += 1;
        if (supportAgents === 1) {
            publish(PRESENCE_SUPPORT, {
                event: 'presence',
                data: { userId: null, senderRole: 'support', state: 'online', lastSeen: null },
            });
        }
        return;
    }

    // Customer: publish only on the 0->1 edge (first stream).
    if (prev === 0) {
        lastSeen.delete(userId); // online now; clear any stale last-seen
        publish(SUPPORT_INBOX, {
            event: 'presence',
            data: { userId: userId.toString(), senderRole: 'customer', state: 'online', lastSeen: null },
        });
    }
}

// A customer's LAST stream closing (->0) flips them offline with a last-seen. An
// agent's last stream closing flips the shared-Support aggregate offline (1->0 edge).
function onDisconnect(userId, role) {
    const prev = streamCounts.get(userId) || 0;
    const next = Math.max(0, prev - 1);
    if (next === 0) streamCounts.delete(userId);
    else streamCounts.set(userId, next);

    if (role === 'admin') {
        supportAgents = Math.max(0, supportAgents - 1);
        if (supportAgents === 0) {
            publish(PRESENCE_SUPPORT, {
                event: 'presence',
                data: { userId: null, senderRole: 'support', state: 'offline', lastSeen: new Date().toISOString() },
            });
        }
        return;
    }

    // Customer: publish only on the ->0 edge (last stream gone).
    if (prev > 0 && next === 0) {
        const seen = new Date();
        lastSeen.set(userId, seen);
        publish(SUPPORT_INBOX, {
            event: 'presence',
            data: { userId: userId.toString(), senderRole: 'customer', state: 'offline', lastSeen: seen.toISOString() },
        });
    }
}

// Read helpers — used by the connect snapshot ('ready'.supportOnline) and available
// for any send-time delivery inference (realtime §3.3-B, not wired in MVP).
function isOnline(userId) {
    return (streamCounts.get(userId) || 0) > 0;
}

function getLastSeen(userId) {
    const d = lastSeen.get(userId);
    return d ? d.toISOString() : null;
}

function isSupportOnline() {
    return supportAgents > 0;
}

module.exports = {
    onConnect,
    onDisconnect,
    isOnline,
    getLastSeen,
    isSupportOnline,
};
