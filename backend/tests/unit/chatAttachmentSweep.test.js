// F9 P1-A security F2 — orphan GC sweep unit test. Verifies sweepOnce SELECTS only
// expired UNBOUND attachments (never fresh-unbound, never bound) and removes the GridFS
// bytes only after atomically claiming the row. Uses the in-memory db harness and a
// store.remove spy; sweepOnce takes an injectable `now`, so there are NO real timers.

const mongoose = require('mongoose');
const db = require('../helpers/db');
const ChatAttachment = require('../../models/ChatAttachment');
const store = require('../../config/chatAttachmentStore');
const { sweepOnce, UNBOUND_TTL_MS } = require('../../jobs/chatAttachmentSweep');

beforeAll(async () => {
    await db.connect();
    await ChatAttachment.init();
});
afterEach(() => db.clear());
afterAll(() => db.close());

const oid = () => new mongoose.Types.ObjectId();

async function makeAttachment(overrides = {}) {
    return ChatAttachment.create({
        uploaderUser: oid(),
        uploaderRole: 'customer',
        type: 'image',
        storageKey: oid().toString(),
        mimeType: 'image/png',
        filename: 'x.png',
        size: 10,
        ...overrides,
    });
}

// createdAt is immutable under mongoose timestamps, so backdate via the native driver
// (bypasses mongoose) to simulate an aged row deterministically.
async function backdate(id, date) {
    await ChatAttachment.collection.updateOne({ _id: id }, { $set: { createdAt: date } });
}

describe('chatAttachmentSweep.sweepOnce', () => {
    it('reclaims ONLY expired unbound rows; keeps fresh-unbound and bound rows', async () => {
        const now = Date.now();
        const removeSpy = jest.spyOn(store, 'remove').mockResolvedValue(undefined);

        const expired = await makeAttachment();
        await backdate(expired._id, new Date(now - 2 * UNBOUND_TTL_MS)); // aged + unbound

        const fresh = await makeAttachment(); // createdAt ~ now, within TTL

        const bound = await makeAttachment({
            boundAt: new Date(now - 2 * UNBOUND_TTL_MS),
            conversation: oid(),
            message: oid(),
        });
        await backdate(bound._id, new Date(now - 2 * UNBOUND_TTL_MS)); // aged but BOUND -> excluded

        const reclaimed = await sweepOnce(now);

        expect(reclaimed).toBe(1);
        expect(removeSpy).toHaveBeenCalledTimes(1);
        expect(removeSpy).toHaveBeenCalledWith(expired.storageKey);

        expect(await ChatAttachment.findById(expired._id)).toBeNull();  // swept
        expect(await ChatAttachment.findById(fresh._id)).toBeTruthy();  // kept (within TTL)
        expect(await ChatAttachment.findById(bound._id)).toBeTruthy();  // kept (bound)

        removeSpy.mockRestore();
    });

    it('never strips bytes from a bound row even when it is older than the TTL', async () => {
        const now = Date.now();
        const removeSpy = jest.spyOn(store, 'remove').mockResolvedValue(undefined);

        const bound = await makeAttachment({
            boundAt: new Date(now),
            conversation: oid(),
            message: oid(),
        });
        await backdate(bound._id, new Date(now - 5 * UNBOUND_TTL_MS));

        const reclaimed = await sweepOnce(now);

        expect(reclaimed).toBe(0);
        expect(removeSpy).not.toHaveBeenCalled(); // bound row + its bytes untouched
        expect(await ChatAttachment.findById(bound._id)).toBeTruthy();

        removeSpy.mockRestore();
    });

    it('is a no-op (0 reclaimed) when there are no expired unbound rows', async () => {
        const now = Date.now();
        const removeSpy = jest.spyOn(store, 'remove').mockResolvedValue(undefined);
        await makeAttachment(); // fresh unbound only
        const reclaimed = await sweepOnce(now);
        expect(reclaimed).toBe(0);
        expect(removeSpy).not.toHaveBeenCalled();
        removeSpy.mockRestore();
    });
});
