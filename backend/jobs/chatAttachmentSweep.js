const ChatAttachment = require('../models/ChatAttachment');
const store = require('../config/chatAttachmentStore');

// F9 P1-A security F2 — orphan GC sweep for NEVER-BOUND attachment uploads.
//
// The two-phase upload->send flow (api §P1-A) leaves a window where bytes + a
// ChatAttachment row exist UNBOUND (boundAt:null). If the user never sends (closes the
// tab, navigates away, the send fails), those rows + their GridFS bytes are orphaned
// forever. Mongo does not TTL the GridFS bytes, and there is no delete endpoint, so this
// lightweight recurring sweep is the only reclamation path (schema §3C bind lifecycle GC
// + §6 delete-cascade note). Self-hosted, in-process — no external scheduler.
//
// Selection uses the { boundAt:1, createdAt:1 } GC index on ChatAttachment (schema §4):
//   deleteMany-equivalent over { boundAt:null, createdAt:{ $lt: cutoff } }.
// A BOUND attachment (sent on a message) is never touched; only expired unbound uploads.

// Unbound TTL: how long an unbound upload may live before it is swept. Short by design
// (a real send happens within seconds); env-overridable.
const UNBOUND_TTL_MS =
    (parseInt(process.env.CHAT_ATTACH_UNBOUND_TTL_MINUTES, 10) || 30) * 60 * 1000;

// How often the sweep runs.
const SWEEP_INTERVAL_MS =
    (parseInt(process.env.CHAT_ATTACH_SWEEP_INTERVAL_MINUTES, 10) || 15) * 60 * 1000;

// Run ONE sweep pass. `now` is injectable for deterministic unit tests. Returns the
// number of attachments reclaimed.
//
// Order is ROW-CLAIM-FIRST, then byte removal: deleteOne is re-guarded with
// `boundAt:null` (+ the same createdAt cutoff) so it atomically CLAIMS the row only if it
// is still unbound; only on a confirmed delete do we drop the GridFS bytes. This avoids
// the rare race where a >TTL unbound upload is bound by a concurrent send between the
// initial find and the delete — we must never strip bytes from an attachment that just
// became part of a live message. (For an unbound orphan the bytes are referenced solely
// by this row, so claim-first is safe and leak-free.)
async function sweepOnce(now = Date.now()) {
    const cutoff = new Date(now - UNBOUND_TTL_MS);

    const expired = await ChatAttachment
        .find({ boundAt: null, createdAt: { $lt: cutoff } })
        .select('_id storageKey')
        .lean();

    let reclaimed = 0;
    for (const att of expired) {
        const result = await ChatAttachment.deleteOne({
            _id: att._id,
            boundAt: null,
            createdAt: { $lt: cutoff },
        });
        if (result.deletedCount === 1) {
            await store.remove(att.storageKey); // best-effort; missing bytes are harmless
            reclaimed += 1;
        }
    }
    return reclaimed;
}

let timer = null;

// Start the recurring sweep from the server bootstrap (server.js). Guarded OFF under
// jest / NODE_ENV==='test' so importing app/models in tests never spins a real timer; the
// unit tests call sweepOnce() directly instead. setInterval is unref'd so the sweep alone
// never keeps the process alive.
function startChatAttachmentSweep() {
    if (process.env.NODE_ENV === 'test' || process.env.JEST_WORKER_ID !== undefined) {
        return null;
    }
    if (timer) return timer; // idempotent
    timer = setInterval(() => {
        sweepOnce().catch((err) => {
            // Best-effort housekeeping: log and move on, never crash the process.
            console.error('[chatAttachmentSweep]', err && err.message ? err.message : err);
        });
    }, SWEEP_INTERVAL_MS);
    if (typeof timer.unref === 'function') timer.unref();
    return timer;
}

function stopChatAttachmentSweep() {
    if (timer) {
        clearInterval(timer);
        timer = null;
    }
}

module.exports = {
    sweepOnce,
    startChatAttachmentSweep,
    stopChatAttachmentSweep,
    UNBOUND_TTL_MS,
    SWEEP_INTERVAL_MS,
};
