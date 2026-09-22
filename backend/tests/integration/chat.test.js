// F9 — Live chat REST contract (integration).
//
// Binds to the FROZEN contract docs/F9-chat-api-contract.md and the WAVE-4 hardening
// (customer typing returns 403 when blocked / 409 when closed; report endpoints carry a
// 429 backstop). Exercises the real 16 endpoints through the real router + controller +
// Mongoose models against an in-memory replica set — the same harness every other
// integration suite uses (helpers/db, helpers/factories).
//
// Rate limiting is DISABLED globally (helpers/env sets DISABLE_RATE_LIMIT='true') so the
// behavioural suites can't trip 429s; the dedicated "report rate limit" describe flips it
// to 'false' per the rateLimit.test.js pattern and restores it after.

const request = require('supertest');
const mongoose = require('mongoose');
const app = require('../../app');
const db = require('../helpers/db');
const Conversation = require('../../models/Conversation');
const Message = require('../../models/Message');
const ChatReport = require('../../models/ChatReport');
const { createUser, createAdmin, cookieFor } = require('../helpers/factories');

beforeAll(async () => {
    await db.connect();
    // The find-or-create idempotency + reopen-conflict tests depend on the
    // { customer } partial-unique index actually existing (it produces the 11000 the
    // controller catches). autoIndex builds it asynchronously, so wait for it up front.
    // The text index backs the §3.2 search test.
    await Promise.all([Conversation.init(), Message.init(), ChatReport.init()]);
});
afterEach(() => db.clear());
afterAll(() => db.close());

// --- local factories ---------------------------------------------------------
async function makeConversation(customer, overrides = {}) {
    return Conversation.create({
        customer: customer._id,
        participants: [
            { role: 'customer', user: customer._id },
            { role: 'support', user: null },
        ],
        status: 'open',
        ...overrides,
    });
}

// Insert a support-sent message in 'sent' state (the thing a customer mark-read flips).
async function supportMessage(conversation, body = 'support reply') {
    return Message.create({
        conversation: conversation._id,
        senderRole: 'support',
        senderUser: null,
        type: 'text',
        body,
        status: 'sent',
    });
}

const newId = () => new mongoose.Types.ObjectId().toString();
const base = '/api/v1/chat/conversations';
const adminBase = '/api/v1/admin/chat/conversations';

// ============================================================================
// M2 — denormalized counter writes are ATOMIC (lost-update fix). These assert the
// $inc/positional-$set behaviour of applySendToConversation / markConversationRead,
// which replaced the read-modify-write conversation.save().
// ============================================================================
describe('M2 atomic unread/lastMessage counter writes', () => {
    it('N concurrent customer sends produce exactly N support-unread increments (no lost updates)', async () => {
        const user = await createUser();
        const conv = await makeConversation(user);
        const N = 6;

        const results = await Promise.all(
            Array.from({ length: N }, (_, i) =>
                request(app).post(`${base}/${conv._id}/messages`).set('Cookie', cookieFor(user)).send({ body: `m${i}` })),
        );
        results.forEach((r) => expect(r.status).toBe(201));

        const fresh = await Conversation.findById(conv._id);
        const support = fresh.participants.find((p) => p.role === 'support');
        expect(support.unreadCount).toBe(N);                 // every increment landed
        expect(await Message.countDocuments({ conversation: conv._id })).toBe(N);
        expect(fresh.lastMessageAt).not.toBeNull();          // snapshot was set
        expect(fresh.lastMessage.messageId).not.toBeNull();
    });

    it('a concurrent admin reply and customer mark-read do not clobber each other', async () => {
        const user = await createUser();
        const admin = await createAdmin();
        const conv = await makeConversation(user);
        // Seed one unread support message so the customer has something to read.
        await supportMessage(conv);
        await Conversation.updateOne(
            { _id: conv._id, 'participants.role': 'customer' },
            { $set: { 'participants.$.unreadCount': 1 } },
        );

        // Fire the admin reply (bumps CUSTOMER unread) and the customer mark-read (resets
        // CUSTOMER unread) concurrently. Whatever the interleaving, the final customer
        // unread must be a CONSISTENT value (0 or 1), never a clobbered/negative number,
        // and the admin's message must have persisted.
        const [reply, read] = await Promise.all([
            request(app).post(`${adminBase}/${conv._id}/messages`).set('Cookie', cookieFor(admin)).send({ body: 'on it' }),
            request(app).post(`${base}/${conv._id}/read`).set('Cookie', cookieFor(user)).send({}),
        ]);
        expect(reply.status).toBe(201);
        expect(read.status).toBe(200);

        const fresh = await Conversation.findById(conv._id);
        const customer = fresh.participants.find((p) => p.role === 'customer');
        expect(customer.unreadCount).toBeGreaterThanOrEqual(0);
        expect(customer.unreadCount).toBeLessThanOrEqual(1);
        expect(await Message.countDocuments({ conversation: conv._id, senderRole: 'support' })).toBe(2);
    });
});

// ============================================================================
// P3 — link preview (SSRF-guarded)
// ============================================================================
describe('P3 link preview', () => {
    const url = '/api/v1/chat/link-preview';

    it('400 for a missing or non-http(s) url', async () => {
        const user = await createUser();
        const missing = await request(app).get(url).set('Cookie', cookieFor(user));
        const ftp = await request(app).get(`${url}?url=${encodeURIComponent('ftp://example.com')}`).set('Cookie', cookieFor(user));
        const js = await request(app).get(`${url}?url=${encodeURIComponent('javascript:alert(1)')}`).set('Cookie', cookieFor(user));
        expect(missing.status).toBe(400);
        expect(ftp.status).toBe(400);
        expect(js.status).toBe(400);
    });

    it('returns 200 { preview: null } for an SSRF-blocked target (no oracle)', async () => {
        const user = await createUser();
        // a loopback literal is rejected by the guard BEFORE any network call → null, not an error
        const res = await request(app).get(`${url}?url=${encodeURIComponent('http://127.0.0.1:9/')}`).set('Cookie', cookieFor(user));
        expect(res.status).toBe(200);
        expect(res.body.preview).toBeNull();

        const meta = await request(app).get(`${url}?url=${encodeURIComponent('http://169.254.169.254/latest/meta-data/')}`).set('Cookie', cookieFor(user));
        expect(meta.status).toBe(200);
        expect(meta.body.preview).toBeNull();
    });

    it('401 when unauthenticated', async () => {
        const res = await request(app).get(`${url}?url=${encodeURIComponent('https://example.com')}`);
        expect(res.status).toBe(401);
    });
});

// ============================================================================
// P2-C — forward messages (same-customer guard)
// ============================================================================
describe('P2-C forward message', () => {
    const fwdUrl = (c, m) => `${base}/${c}/messages/${m}/forward`;

    it('a customer forwards a message from a closed thread into their open thread', async () => {
        const user = await createUser();
        const oldConv = await makeConversation(user, { status: 'closed' });
        const newConv = await makeConversation(user); // open
        const src = await supportMessage(oldConv, 'your coupon code is SAVE10');

        const res = await request(app).post(fwdUrl(oldConv._id, src._id)).set('Cookie', cookieFor(user))
            .send({ toConversationId: newConv._id.toString() });

        expect(res.status).toBe(201);
        expect(res.body.message.forwarded).toBe(true);
        expect(res.body.message.body).toBe('your coupon code is SAVE10');
        expect(res.body.message.conversation).toBe(newConv._id.toString());
        // it landed as a real message in the target thread
        expect(await Message.countDocuments({ conversation: newConv._id, forwarded: true })).toBe(1);
    });

    it('404 (no-leak) when forwarding into ANOTHER customer’s conversation', async () => {
        const user = await createUser();
        const stranger = await createUser();
        const mine = await makeConversation(user);
        const theirs = await makeConversation(stranger);
        const src = await supportMessage(mine, 'hello');

        const res = await request(app).post(fwdUrl(mine._id, src._id)).set('Cookie', cookieFor(user))
            .send({ toConversationId: theirs._id.toString() });
        expect(res.status).toBe(404);
    });

    it('admin forwards within ONE customer’s threads but 404s across customers', async () => {
        const admin = await createAdmin();
        const custA = await createUser();
        const custB = await createUser();
        const a1 = await makeConversation(custA, { status: 'closed' });
        const a2 = await makeConversation(custA); // open
        const b1 = await makeConversation(custB);
        const src = await supportMessage(a1, 'note for A');

        const ok = await request(app).post(`${adminBase}/${a1._id}/messages/${src._id}/forward`).set('Cookie', cookieFor(admin))
            .send({ toConversationId: a2._id.toString() });
        const leak = await request(app).post(`${adminBase}/${a1._id}/messages/${src._id}/forward`).set('Cookie', cookieFor(admin))
            .send({ toConversationId: b1._id.toString() });
        expect(ok.status).toBe(201);
        expect(leak.status).toBe(404); // same-customer guard blocks cross-customer leak
    });

    it('400 when forwarding a deleted message; 409 when the target is closed', async () => {
        const user = await createUser();
        const src1 = await makeConversation(user, { status: 'closed' });
        const open = await makeConversation(user);
        const deleted = await Message.create({ conversation: src1._id, senderRole: 'support', senderUser: null, type: 'text', body: 'gone', status: 'sent', deletedForEveryone: true, deletedAt: new Date() });
        const live = await supportMessage(src1, 'live');

        const delRes = await request(app).post(fwdUrl(src1._id, deleted._id)).set('Cookie', cookieFor(user)).send({ toConversationId: open._id.toString() });
        expect(delRes.status).toBe(400);

        // forwarding into a closed target → 409 (forward is a send)
        const closedTarget = await makeConversation(await createUser()); // different customer's, but we test our own closed
        const myClosed = src1; // src1 is closed
        const into = await request(app).post(fwdUrl(open._id, (await supportMessage(open, 'x'))._id)).set('Cookie', cookieFor(user)).send({ toConversationId: myClosed._id.toString() });
        expect(into.status).toBe(409);
        expect(closedTarget).toBeTruthy();
        expect(live).toBeTruthy();
    });
});

// ============================================================================
// P2 — edit, delete-for-everyone, search
// ============================================================================
describe('P2 edit message', () => {
    const editUrl = (c, m) => `${base}/${c}/messages/${m}`;
    const customerMessage = (conv, user, body = 'original') => Message.create({
        conversation: conv._id, senderRole: 'customer', senderUser: user._id, type: 'text', body, status: 'sent',
    });

    it('a customer edits their own message: body changes and editedAt is stamped', async () => {
        const user = await createUser();
        const conv = await makeConversation(user);
        const m = await customerMessage(conv, user, 'helo');
        const res = await request(app).patch(editUrl(conv._id, m._id)).set('Cookie', cookieFor(user)).send({ body: 'hello there' });
        expect(res.status).toBe(200);
        expect(res.body.message.body).toBe('hello there');
        expect(res.body.message.editedAt).not.toBeNull();
    });

    it('a customer cannot edit a support message (403)', async () => {
        const user = await createUser();
        const conv = await makeConversation(user);
        const m = await supportMessage(conv, 'support says hi');
        const res = await request(app).patch(editUrl(conv._id, m._id)).set('Cookie', cookieFor(user)).send({ body: 'hax' });
        expect(res.status).toBe(403);
    });

    it('409 once the edit window has passed', async () => {
        const user = await createUser();
        const conv = await makeConversation(user);
        const m = await customerMessage(conv, user, 'old');
        // bypass mongoose's immutable createdAt via the raw driver to age the message 1h
        await Message.collection.updateOne({ _id: m._id }, { $set: { createdAt: new Date(Date.now() - 60 * 60 * 1000) } });
        const res = await request(app).patch(editUrl(conv._id, m._id)).set('Cookie', cookieFor(user)).send({ body: 'too late' });
        expect(res.status).toBe(409);
    });

    it('400 for an empty edit on a text message', async () => {
        const user = await createUser();
        const conv = await makeConversation(user);
        const m = await customerMessage(conv, user, 'x');
        const res = await request(app).patch(editUrl(conv._id, m._id)).set('Cookie', cookieFor(user)).send({ body: '   ' });
        expect(res.status).toBe(400);
    });

    it('admin can edit a support message', async () => {
        const admin = await createAdmin();
        const conv = await makeConversation(await createUser());
        const m = await supportMessage(conv, 'draft');
        const res = await request(app).patch(`${adminBase}/${conv._id}/messages/${m._id}`).set('Cookie', cookieFor(admin)).send({ body: 'final' });
        expect(res.status).toBe(200);
        expect(res.body.message.body).toBe('final');
    });
});

describe('P2 delete-for-everyone (tombstone)', () => {
    const delUrl = (c, m) => `${base}/${c}/messages/${m}`;

    it('retracts a customer message: serialize is masked but the row + content are retained', async () => {
        const user = await createUser();
        const conv = await makeConversation(user);
        const send = await request(app).post(`${base}/${conv._id}/messages`).set('Cookie', cookieFor(user)).send({ body: 'secret text' });
        const id = send.body.message.id;

        const del = await request(app).delete(delUrl(conv._id, id)).set('Cookie', cookieFor(user));
        expect(del.status).toBe(200);
        expect(del.body.message.deletedForEveryone).toBe(true);
        expect(del.body.message.body).toBe('');         // masked in serialize

        const raw = await Message.findById(id);
        expect(raw.deletedForEveryone).toBe(true);
        expect(raw.body).toBe('secret text');           // RETAINED in the DB for audit

        // the conversation's denormalized last-message preview is tombstoned
        const conv2 = await request(app).get(`${base}/${conv._id}`).set('Cookie', cookieFor(user));
        expect(conv2.body.conversation.lastMessage.deleted).toBe(true);
        expect(conv2.body.conversation.lastMessage.body).toBe('');
    });

    it('a customer cannot delete a support message, but an admin can moderate any', async () => {
        const user = await createUser();
        const admin = await createAdmin();
        const conv = await makeConversation(user);
        const m = await supportMessage(conv, 'support msg');

        const denied = await request(app).delete(delUrl(conv._id, m._id)).set('Cookie', cookieFor(user));
        expect(denied.status).toBe(403);

        const moderated = await request(app).delete(`${adminBase}/${conv._id}/messages/${m._id}`).set('Cookie', cookieFor(admin));
        expect(moderated.status).toBe(200);
        expect(moderated.body.message.deletedForEveryone).toBe(true);
    });

    it('is idempotent (second delete still 200)', async () => {
        const user = await createUser();
        const conv = await makeConversation(user);
        const m = await Message.create({ conversation: conv._id, senderRole: 'customer', senderUser: user._id, type: 'text', body: 'x', status: 'sent' });
        await request(app).delete(delUrl(conv._id, m._id)).set('Cookie', cookieFor(user));
        const again = await request(app).delete(delUrl(conv._id, m._id)).set('Cookie', cookieFor(user));
        expect(again.status).toBe(200);
    });

    it('cannot edit a deleted message (409)', async () => {
        const user = await createUser();
        const conv = await makeConversation(user);
        const m = await Message.create({ conversation: conv._id, senderRole: 'customer', senderUser: user._id, type: 'text', body: 'x', status: 'sent' });
        await request(app).delete(delUrl(conv._id, m._id)).set('Cookie', cookieFor(user));
        const edit = await request(app).patch(delUrl(conv._id, m._id)).set('Cookie', cookieFor(user)).send({ body: 'resurrect' });
        expect(edit.status).toBe(409);
    });
});

describe('P2-A message search', () => {
    const searchUrl = (c, q) => `${base}/${c}/messages/search?q=${encodeURIComponent(q)}`;

    it('finds messages by body text, excluding retracted ones', async () => {
        const user = await createUser();
        const conv = await makeConversation(user);
        await Message.create({ conversation: conv._id, senderRole: 'customer', senderUser: user._id, type: 'text', body: 'where is my refund', status: 'sent' });
        await Message.create({ conversation: conv._id, senderRole: 'support', senderUser: null, type: 'text', body: 'your refund is processed', status: 'sent' });
        const deleted = await Message.create({ conversation: conv._id, senderRole: 'support', senderUser: null, type: 'text', body: 'refund secret', status: 'sent', deletedForEveryone: true, deletedAt: new Date() });

        const res = await request(app).get(searchUrl(conv._id, 'refund')).set('Cookie', cookieFor(user));
        expect(res.status).toBe(200);
        const ids = res.body.messages.map((m) => m.id);
        expect(res.body.count).toBe(2);                      // both live "refund" messages
        expect(ids).not.toContain(deleted._id.toString());   // retracted excluded
    });

    it('400 when q is missing and 404 (no-leak) for a foreign conversation', async () => {
        const owner = await createUser();
        const other = await createUser();
        const conv = await makeConversation(owner);
        await Message.create({ conversation: conv._id, senderRole: 'customer', senderUser: owner._id, type: 'text', body: 'hello', status: 'sent' });

        const noQ = await request(app).get(`${base}/${conv._id}/messages/search`).set('Cookie', cookieFor(owner));
        const foreign = await request(app).get(searchUrl(conv._id, 'hello')).set('Cookie', cookieFor(other));
        expect(noQ.status).toBe(400);
        expect(foreign.status).toBe(404);
    });
});

// ============================================================================
// P2 — message reactions (toggle, one per party)
// ============================================================================
describe('P2 message reactions', () => {
    const reactUrl = (convId, msgId) => `${base}/${convId}/messages/${msgId}/reactions`;
    const adminReactUrl = (convId, msgId) => `${adminBase}/${convId}/messages/${msgId}/reactions`;

    it('a customer can react, re-react (replace), and toggle off', async () => {
        const user = await createUser();
        const conv = await makeConversation(user);
        const m = await supportMessage(conv, 'reply');

        const add = await request(app).post(reactUrl(conv._id, m._id)).set('Cookie', cookieFor(user)).send({ emoji: '👍' });
        expect(add.status).toBe(200);
        expect(add.body.message.reactions).toEqual([
            expect.objectContaining({ role: 'customer', emoji: '👍' }),
        ]);

        // different emoji REPLACES (still one reaction for this party)
        const replace = await request(app).post(reactUrl(conv._id, m._id)).set('Cookie', cookieFor(user)).send({ emoji: '❤️' });
        expect(replace.body.message.reactions.length).toBe(1);
        expect(replace.body.message.reactions[0].emoji).toBe('❤️');

        // same emoji again TOGGLES OFF
        const off = await request(app).post(reactUrl(conv._id, m._id)).set('Cookie', cookieFor(user)).send({ emoji: '❤️' });
        expect(off.body.message.reactions).toEqual([]);
    });

    it('customer and support reactions are independent (one per party)', async () => {
        const user = await createUser();
        const admin = await createAdmin();
        const conv = await makeConversation(user);
        const m = await supportMessage(conv, 'reply');

        await request(app).post(reactUrl(conv._id, m._id)).set('Cookie', cookieFor(user)).send({ emoji: '👍' });
        const res = await request(app).post(adminReactUrl(conv._id, m._id)).set('Cookie', cookieFor(admin)).send({ emoji: '😂' });

        const roles = res.body.message.reactions.map((r) => r.role).sort();
        expect(roles).toEqual(['customer', 'support']);
        const support = res.body.message.reactions.find((r) => r.role === 'support');
        expect(support.user).toBeNull(); // shared support identity
    });

    it('400 for an emoji outside the allowlist', async () => {
        const user = await createUser();
        const conv = await makeConversation(user);
        const m = await supportMessage(conv, 'reply');
        const res = await request(app).post(reactUrl(conv._id, m._id)).set('Cookie', cookieFor(user)).send({ emoji: '💩' });
        expect(res.status).toBe(400);
    });

    it('404 (no-leak) for another customer’s conversation and for a missing message', async () => {
        const owner = await createUser();
        const other = await createUser();
        const conv = await makeConversation(owner);
        const m = await supportMessage(conv, 'reply');

        const foreign = await request(app).post(reactUrl(conv._id, m._id)).set('Cookie', cookieFor(other)).send({ emoji: '👍' });
        const missing = await request(app).post(reactUrl(conv._id, newId())).set('Cookie', cookieFor(owner)).send({ emoji: '👍' });
        expect(foreign.status).toBe(404);
        expect(missing.status).toBe(404);
    });
});

// ============================================================================
// P1-D — conversation management (pin / archive / mute / delete-for-me)
// ============================================================================
describe('P1-D conversation management', () => {
    const stateUrl = (id) => `${base}/${id}/state`;

    it('pins and unpins per-user (idempotent), surfaced via serialize', async () => {
        const user = await createUser();
        const conv = await makeConversation(user);

        const pin = await request(app).patch(stateUrl(conv._id)).set('Cookie', cookieFor(user)).send({ pinned: true });
        expect(pin.status).toBe(200);
        expect(pin.body.conversation.pinned).toBe(true);

        // idempotent: pinning again keeps a single entry (no duplicate)
        await request(app).patch(stateUrl(conv._id)).set('Cookie', cookieFor(user)).send({ pinned: true });
        const fresh = await Conversation.findById(conv._id);
        expect(fresh.pinnedFor.length).toBe(1);

        const unpin = await request(app).patch(stateUrl(conv._id)).set('Cookie', cookieFor(user)).send({ pinned: false });
        expect(unpin.body.conversation.pinned).toBe(false);
    });

    it('mutes the customer participant', async () => {
        const user = await createUser();
        const conv = await makeConversation(user);
        const res = await request(app).patch(stateUrl(conv._id)).set('Cookie', cookieFor(user)).send({ muted: true });
        expect(res.status).toBe(200);
        expect(res.body.conversation.muted).toBe(true);
        const fresh = await Conversation.findById(conv._id);
        expect(fresh.participants.find((p) => p.role === 'customer').notificationsMuted).toBe(true);
    });

    it('archiving hides the thread from the default list; ?archived=true shows only archived', async () => {
        const user = await createUser();
        const a = await makeConversation(user, { lastMessageAt: new Date(Date.now() - 1000) });
        const b = await makeConversation(user, { status: 'closed', lastMessageAt: new Date() });

        await request(app).patch(stateUrl(a._id)).set('Cookie', cookieFor(user)).send({ archived: true });

        const def = await request(app).get(`${base}`).set('Cookie', cookieFor(user));
        const defIds = def.body.conversations.map((c) => c.id);
        expect(defIds).toContain(b._id.toString());
        expect(defIds).not.toContain(a._id.toString()); // archived hidden by default

        const arch = await request(app).get(`${base}?archived=true`).set('Cookie', cookieFor(user));
        const archIds = arch.body.conversations.map((c) => c.id);
        expect(archIds).toEqual([a._id.toString()]); // only the archived one
        expect(arch.body.conversations[0].archived).toBe(true);
    });

    it('accepts a subset of flags in one call', async () => {
        const user = await createUser();
        const conv = await makeConversation(user);
        const res = await request(app).patch(stateUrl(conv._id)).set('Cookie', cookieFor(user))
            .send({ pinned: true, muted: true });
        expect(res.status).toBe(200);
        expect(res.body.conversation.pinned).toBe(true);
        expect(res.body.conversation.muted).toBe(true);
    });

    it('400 when no flags are provided and 400 for a non-boolean flag', async () => {
        const user = await createUser();
        const conv = await makeConversation(user);
        const none = await request(app).patch(stateUrl(conv._id)).set('Cookie', cookieFor(user)).send({});
        const bad = await request(app).patch(stateUrl(conv._id)).set('Cookie', cookieFor(user)).send({ pinned: 'yes' });
        expect(none.status).toBe(400);
        expect(bad.status).toBe(400);
    });

    it('404 (no-leak) when managing another customer’s conversation', async () => {
        const owner = await createUser();
        const other = await createUser();
        const conv = await makeConversation(owner);
        const res = await request(app).patch(stateUrl(conv._id)).set('Cookie', cookieFor(other)).send({ pinned: true });
        expect(res.status).toBe(404);
    });

    it('delete-for-me removes the thread from the list (soft) and is idempotent; foreign id 404s', async () => {
        const user = await createUser();
        const other = await createUser();
        const conv = await makeConversation(user);

        const del = await request(app).delete(`${base}/${conv._id}`).set('Cookie', cookieFor(user));
        expect(del.status).toBe(200);
        // soft: the row still exists (audit), just hidden from the owner's list
        expect(await Conversation.findById(conv._id)).toBeTruthy();
        const list = await request(app).get(`${base}`).set('Cookie', cookieFor(user));
        expect(list.body.conversations.map((c) => c.id)).not.toContain(conv._id.toString());

        const again = await request(app).delete(`${base}/${conv._id}`).set('Cookie', cookieFor(user));
        expect(again.status).toBe(200); // idempotent
        const foreign = await request(app).delete(`${base}/${conv._id}`).set('Cookie', cookieFor(other));
        expect(foreign.status).toBe(404); // no-leak
    });
});

// ============================================================================
// P2 admin — agent inbox pin / archive (per-admin-user)
// ============================================================================
describe('P2 admin conversation management', () => {
    const stateUrl = (id) => `${adminBase}/${id}/state`;

    it('an admin pins a conversation; the flag is surfaced per-admin in the inbox', async () => {
        const admin = await createAdmin();
        const conv = await makeConversation(await createUser());
        const res = await request(app).patch(stateUrl(conv._id)).set('Cookie', cookieFor(admin)).send({ pinned: true });
        expect(res.status).toBe(200);
        expect(res.body.conversation.pinned).toBe(true);

        const list = await request(app).get(adminBase).set('Cookie', cookieFor(admin));
        const row = list.body.conversations.find((c) => c.id === conv._id.toString());
        expect(row.pinned).toBe(true);
    });

    it('pin/archive is PER-ADMIN — a second admin does not see the first admin’s flags', async () => {
        const a1 = await createAdmin();
        const a2 = await createAdmin();
        const conv = await makeConversation(await createUser());
        await request(app).patch(stateUrl(conv._id)).set('Cookie', cookieFor(a1)).send({ pinned: true });

        const list2 = await request(app).get(adminBase).set('Cookie', cookieFor(a2));
        const row = list2.body.conversations.find((c) => c.id === conv._id.toString());
        expect(row.pinned).toBe(false);
    });

    it('archiving hides the thread from the default inbox; ?archived=true shows only it', async () => {
        const admin = await createAdmin();
        const a = await makeConversation(await createUser(), { lastMessageAt: new Date(Date.now() - 1000) });
        const b = await makeConversation(await createUser(), { lastMessageAt: new Date() });
        await request(app).patch(stateUrl(a._id)).set('Cookie', cookieFor(admin)).send({ archived: true });

        const def = await request(app).get(adminBase).set('Cookie', cookieFor(admin));
        const defIds = def.body.conversations.map((c) => c.id);
        expect(defIds).toContain(b._id.toString());
        expect(defIds).not.toContain(a._id.toString());

        const arch = await request(app).get(`${adminBase}?archived=true`).set('Cookie', cookieFor(admin));
        expect(arch.body.conversations.map((c) => c.id)).toEqual([a._id.toString()]);
    });

    it('rejects mute (admin is not a participant) and an empty body; 404 for a missing conversation', async () => {
        const admin = await createAdmin();
        const conv = await makeConversation(await createUser());
        const muted = await request(app).patch(stateUrl(conv._id)).set('Cookie', cookieFor(admin)).send({ muted: true });
        const none = await request(app).patch(stateUrl(conv._id)).set('Cookie', cookieFor(admin)).send({});
        const missing = await request(app).patch(stateUrl(newId())).set('Cookie', cookieFor(admin)).send({ pinned: true });
        expect(muted.status).toBe(400);
        expect(none.status).toBe(400);
        expect(missing.status).toBe(404);
    });

    it('a non-admin cannot reach the admin state endpoint (403)', async () => {
        const user = await createUser();
        const conv = await makeConversation(user);
        const res = await request(app).patch(stateUrl(conv._id)).set('Cookie', cookieFor(user)).send({ pinned: true });
        expect(res.status).toBe(403);
    });
});

// ============================================================================
// P1-C — quote-reply (replyTo + denormalized replyPreview)
// ============================================================================
describe('P1-C quote-reply', () => {
    it('customer can reply to a support message: stores replyTo + a denormalized preview', async () => {
        const user = await createUser();
        const conv = await makeConversation(user);
        const target = await supportMessage(conv, 'Did you receive the refund?');

        const res = await request(app).post(`${base}/${conv._id}/messages`).set('Cookie', cookieFor(user))
            .send({ body: 'Yes, thanks!', replyTo: target._id.toString() });

        expect(res.status).toBe(201);
        expect(res.body.message.replyTo).toBe(target._id.toString());
        expect(res.body.message.replyPreview).toEqual({
            senderRole: 'support',
            type: 'text',
            body: 'Did you receive the refund?',
        });
    });

    it('admin can quote-reply to a customer message', async () => {
        const user = await createUser();
        const admin = await createAdmin();
        const conv = await makeConversation(user);
        const target = await Message.create({
            conversation: conv._id, senderRole: 'customer', senderUser: user._id,
            type: 'text', body: 'Where is my order?', status: 'sent',
        });

        const res = await request(app).post(`${adminBase}/${conv._id}/messages`).set('Cookie', cookieFor(admin))
            .send({ body: 'Checking now', replyTo: target._id.toString() });

        expect(res.status).toBe(201);
        expect(res.body.message.replyTo).toBe(target._id.toString());
        expect(res.body.message.replyPreview.senderRole).toBe('customer');
    });

    it('400 for a malformed replyTo id', async () => {
        const user = await createUser();
        const conv = await makeConversation(user);
        const res = await request(app).post(`${base}/${conv._id}/messages`).set('Cookie', cookieFor(user))
            .send({ body: 'hi', replyTo: 'not-an-id' });
        expect(res.status).toBe(400);
    });

    it('400 when replyTo references a message in ANOTHER conversation (no cross-thread quoting)', async () => {
        const user = await createUser();
        const conv = await makeConversation(user);
        const otherConv = await makeConversation(await createUser());
        const foreign = await supportMessage(otherConv, 'foreign');

        const res = await request(app).post(`${base}/${conv._id}/messages`).set('Cookie', cookieFor(user))
            .send({ body: 'hi', replyTo: foreign._id.toString() });
        expect(res.status).toBe(400);
        expect(await Message.countDocuments({ conversation: conv._id })).toBe(0); // nothing persisted
    });

    it('a non-reply message serializes replyTo:null and replyPreview:null', async () => {
        const user = await createUser();
        const conv = await makeConversation(user);
        const res = await request(app).post(`${base}/${conv._id}/messages`).set('Cookie', cookieFor(user))
            .send({ body: 'plain' });
        expect(res.status).toBe(201);
        expect(res.body.message.replyTo).toBeNull();
        expect(res.body.message.replyPreview).toBeNull();
    });
});

// ============================================================================
// §3.1 find-or-create
// ============================================================================
describe('§3.1 POST /chat/conversations — find-or-create', () => {
    it('201 on first create, with an open customer<->support conversation', async () => {
        const user = await createUser();
        const res = await request(app).post(base).set('Cookie', cookieFor(user)).send({ subject: 'Hi' });

        expect(res.status).toBe(201);
        expect(res.body.conversation.status).toBe('open');
        expect(res.body.conversation.customer).toBe(user._id.toString());
        expect(res.body.conversation.subject).toBe('Hi');
        const roles = res.body.conversation.participants.map((p) => p.role).sort();
        expect(roles).toEqual(['customer', 'support']);
    });

    it('200 (not 201) when an open conversation already exists — idempotent', async () => {
        const user = await createUser();
        const first = await request(app).post(base).set('Cookie', cookieFor(user)).send({});
        const second = await request(app).post(base).set('Cookie', cookieFor(user)).send({});

        expect(first.status).toBe(201);
        expect(second.status).toBe(200);
        expect(second.body.conversation.id).toBe(first.body.conversation.id);
        expect(await Conversation.countDocuments({ customer: user._id })).toBe(1);
    });

    it('a create race (concurrent calls) resolves to a single conversation (11000 -> 200 re-fetch)', async () => {
        const user = await createUser();
        const [a, b] = await Promise.all([
            request(app).post(base).set('Cookie', cookieFor(user)).send({}),
            request(app).post(base).set('Cookie', cookieFor(user)).send({}),
        ]);

        // Exactly one row persisted; both callers see the same id; neither errored.
        expect(await Conversation.countDocuments({ customer: user._id })).toBe(1);
        expect(a.body.conversation.id).toBe(b.body.conversation.id);
        expect([a.status, b.status].sort()).toEqual([200, 201]);
    });

    it('400 on an invalid relatedTicket ObjectId', async () => {
        const user = await createUser();
        const res = await request(app).post(base).set('Cookie', cookieFor(user)).send({ relatedTicket: 'nope' });
        expect(res.status).toBe(400);
    });

    it('400 on an oversized subject', async () => {
        const user = await createUser();
        const res = await request(app).post(base).set('Cookie', cookieFor(user)).send({ subject: 'x'.repeat(151) });
        expect(res.status).toBe(400);
    });
});

// ============================================================================
// §3.2 list + search
// ============================================================================
describe('§3.2 GET /chat/conversations — list, search, cursor', () => {
    it('returns the customer scope sorted by lastMessageAt desc', async () => {
        const user = await createUser();
        const old = await makeConversation(user, { status: 'closed', lastMessageAt: new Date('2026-01-01') });
        const mid = await makeConversation(user, { status: 'closed', lastMessageAt: new Date('2026-03-01') });
        const recent = await makeConversation(user, { status: 'open', lastMessageAt: new Date('2026-06-01') });

        const res = await request(app).get(base).set('Cookie', cookieFor(user));
        expect(res.status).toBe(200);
        expect(res.body.conversations.map((c) => c.id)).toEqual([
            recent._id.toString(), mid._id.toString(), old._id.toString(),
        ]);
        expect(res.body.count).toBe(3);
    });

    it('only lists the calling customer (no cross-customer leak)', async () => {
        const a = await createUser();
        const b = await createUser();
        await makeConversation(a);
        await makeConversation(b);

        const res = await request(app).get(base).set('Cookie', cookieFor(a));
        expect(res.body.conversations).toHaveLength(1);
        expect(res.body.conversations[0].customer).toBe(a._id.toString());
    });

    it('filters by text search over subject', async () => {
        const user = await createUser();
        await makeConversation(user, { status: 'closed', subject: 'refund for my order', lastMessageAt: new Date('2026-01-01') });
        await makeConversation(user, { status: 'open', subject: 'delivery question', lastMessageAt: new Date('2026-02-01') });

        const res = await request(app).get(`${base}?search=refund`).set('Cookie', cookieFor(user));
        expect(res.status).toBe(200);
        expect(res.body.conversations).toHaveLength(1);
        expect(res.body.conversations[0].subject).toMatch(/refund/);
    });

    it('rejects an invalid status filter with 400', async () => {
        const user = await createUser();
        const res = await request(app).get(`${base}?status=banana`).set('Cookie', cookieFor(user));
        expect(res.status).toBe(400);
    });

    it('paginates with an opaque cursor (no overlap across pages)', async () => {
        const user = await createUser();
        // one open + two closed (only one open allowed by the partial-unique index)
        await makeConversation(user, { status: 'open', lastMessageAt: new Date('2026-06-03') });
        await makeConversation(user, { status: 'closed', lastMessageAt: new Date('2026-06-02') });
        await makeConversation(user, { status: 'closed', lastMessageAt: new Date('2026-06-01') });

        const p1 = await request(app).get(`${base}?limit=2`).set('Cookie', cookieFor(user));
        expect(p1.body.conversations).toHaveLength(2);
        expect(p1.body.hasMore).toBe(true);
        expect(p1.body.nextCursor).toBeTruthy();

        const p2 = await request(app)
            .get(`${base}?limit=2&cursor=${encodeURIComponent(p1.body.nextCursor)}`)
            .set('Cookie', cookieFor(user));
        expect(p2.body.conversations).toHaveLength(1);
        expect(p2.body.hasMore).toBe(false);

        const ids = new Set([...p1.body.conversations, ...p2.body.conversations].map((c) => c.id));
        expect(ids.size).toBe(3); // disjoint pages
    });
});

// ============================================================================
// §3.3 get one — 404 no-leak
// ============================================================================
describe('§3.3 GET /chat/conversations/:id — owner-scoped 404 no-leak', () => {
    it('200 for the owner', async () => {
        const user = await createUser();
        const conv = await makeConversation(user);
        const res = await request(app).get(`${base}/${conv._id}`).set('Cookie', cookieFor(user));
        expect(res.status).toBe(200);
        expect(res.body.conversation.id).toBe(conv._id.toString());
    });

    it('404 (not 403) for a foreign conversation — no existence leak', async () => {
        const owner = await createUser();
        const other = await createUser();
        const conv = await makeConversation(owner);
        const res = await request(app).get(`${base}/${conv._id}`).set('Cookie', cookieFor(other));
        expect(res.status).toBe(404);
    });

    it('404 for a missing id and 404 (not 400) for a malformed id', async () => {
        const user = await createUser();
        const missing = await request(app).get(`${base}/${newId()}`).set('Cookie', cookieFor(user));
        const malformed = await request(app).get(`${base}/not-an-objectid`).set('Cookie', cookieFor(user));
        expect(missing.status).toBe(404);
        expect(malformed.status).toBe(404);
    });
});

// ============================================================================
// §3.4 message history
// ============================================================================
describe('§3.4 GET /chat/conversations/:id/messages — history', () => {
    it('returns messages newest-first', async () => {
        const user = await createUser();
        const conv = await makeConversation(user);
        const m1 = await supportMessage(conv, 'first');
        const m2 = await supportMessage(conv, 'second');
        const m3 = await supportMessage(conv, 'third');

        const res = await request(app).get(`${base}/${conv._id}/messages`).set('Cookie', cookieFor(user));
        expect(res.status).toBe(200);
        expect(res.body.messages.map((m) => m.id)).toEqual([
            m3._id.toString(), m2._id.toString(), m1._id.toString(),
        ]);
    });

    it('paginates older with the _id cursor (nextCursor = oldest row of the page)', async () => {
        const user = await createUser();
        const conv = await makeConversation(user);
        const msgs = [];
        for (let i = 0; i < 3; i++) msgs.push(await supportMessage(conv, `m${i}`)); // oldest..newest

        const p1 = await request(app).get(`${base}/${conv._id}/messages?limit=2`).set('Cookie', cookieFor(user));
        expect(p1.body.messages.map((m) => m.id)).toEqual([msgs[2]._id.toString(), msgs[1]._id.toString()]);
        expect(p1.body.hasMore).toBe(true);
        expect(p1.body.nextCursor).toBe(msgs[1]._id.toString());

        const p2 = await request(app)
            .get(`${base}/${conv._id}/messages?limit=2&cursor=${p1.body.nextCursor}`)
            .set('Cookie', cookieFor(user));
        expect(p2.body.messages.map((m) => m.id)).toEqual([msgs[0]._id.toString()]);
        expect(p2.body.hasMore).toBe(false);
        expect(p2.body.nextCursor).toBeNull();
    });

    it('clamps an over-cap limit to 50 (no silent 100-cap)', async () => {
        const user = await createUser();
        const conv = await makeConversation(user);
        const docs = Array.from({ length: 51 }, (_, i) => ({
            conversation: conv._id, senderRole: 'support', senderUser: null, type: 'text', body: `b${i}`, status: 'sent',
        }));
        await Message.insertMany(docs);

        const res = await request(app).get(`${base}/${conv._id}/messages?limit=999`).set('Cookie', cookieFor(user));
        expect(res.status).toBe(200);
        expect(res.body.messages).toHaveLength(50); // clamped, not rejected, not 100
        expect(res.body.hasMore).toBe(true);
    });

    it('400 (not 404) for a malformed cursor in the query', async () => {
        const user = await createUser();
        const conv = await makeConversation(user);
        const res = await request(app).get(`${base}/${conv._id}/messages?cursor=not-an-id`).set('Cookie', cookieFor(user));
        expect(res.status).toBe(400);
    });

    it('404 for a foreign conversation before any message query', async () => {
        const owner = await createUser();
        const other = await createUser();
        const conv = await makeConversation(owner);
        const res = await request(app).get(`${base}/${conv._id}/messages`).set('Cookie', cookieFor(other));
        expect(res.status).toBe(404);
    });
});

// ============================================================================
// §3.5 send — precedence 400 -> 404 -> 403 -> 409 -> 201
// ============================================================================
describe('§3.5 POST /chat/conversations/:id/messages — send precedence', () => {
    it('400 for an empty body — even before the ownership lookup (body validated first)', async () => {
        const user = await createUser();
        // Body invalid AND conversation missing: 400 wins over 404 (precedence proof).
        const res = await request(app).post(`${base}/${newId()}/messages`).set('Cookie', cookieFor(user)).send({ body: '   ' });
        expect(res.status).toBe(400);
    });

    it('400 for a non-text type', async () => {
        const user = await createUser();
        const conv = await makeConversation(user);
        const res = await request(app).post(`${base}/${conv._id}/messages`).set('Cookie', cookieFor(user))
            .send({ body: 'hi', type: 'image' });
        expect(res.status).toBe(400);
    });

    it('400 for an oversized body (>5000)', async () => {
        const user = await createUser();
        const conv = await makeConversation(user);
        const res = await request(app).post(`${base}/${conv._id}/messages`).set('Cookie', cookieFor(user))
            .send({ body: 'x'.repeat(5001) });
        expect(res.status).toBe(400);
    });

    it('404 (no-leak) when a different customer sends to a foreign conversation', async () => {
        const owner = await createUser();
        const other = await createUser();
        const conv = await makeConversation(owner);
        const res = await request(app).post(`${base}/${conv._id}/messages`).set('Cookie', cookieFor(other))
            .send({ body: 'sneaky' });
        expect(res.status).toBe(404);
    });

    it('403 when the conversation is blocked (owner-blocked is not a leak)', async () => {
        const user = await createUser();
        const conv = await makeConversation(user, { blocked: true });
        const res = await request(app).post(`${base}/${conv._id}/messages`).set('Cookie', cookieFor(user))
            .send({ body: 'hi' });
        expect(res.status).toBe(403);
    });

    it('409 when the conversation is closed', async () => {
        const user = await createUser();
        const conv = await makeConversation(user, { status: 'closed' });
        const res = await request(app).post(`${base}/${conv._id}/messages`).set('Cookie', cookieFor(user))
            .send({ body: 'hi' });
        expect(res.status).toBe(409);
    });

    it('403 wins over 409 when blocked AND closed (blocked checked first)', async () => {
        const user = await createUser();
        const conv = await makeConversation(user, { blocked: true, status: 'closed' });
        const res = await request(app).post(`${base}/${conv._id}/messages`).set('Cookie', cookieFor(user))
            .send({ body: 'hi' });
        expect(res.status).toBe(403);
    });

    it('201 happy path: persists status:sent, bumps lastMessage/lastMessageAt + support unread', async () => {
        const user = await createUser();
        const conv = await makeConversation(user);
        const res = await request(app).post(`${base}/${conv._id}/messages`).set('Cookie', cookieFor(user))
            .send({ body: 'hello support' });

        expect(res.status).toBe(201);
        expect(res.body.message.status).toBe('sent');
        expect(res.body.message.senderRole).toBe('customer');
        expect(res.body.message.senderUser).toBe(user._id.toString());

        const fresh = await Conversation.findById(conv._id);
        const support = fresh.participants.find((p) => p.role === 'support');
        const customer = fresh.participants.find((p) => p.role === 'customer');
        expect(support.unreadCount).toBe(1);   // non-sender bumped
        expect(customer.unreadCount).toBe(0);  // sender untouched
        expect(fresh.lastMessage.body).toBe('hello support');
        expect(fresh.lastMessage.messageId.toString()).toBe(res.body.message.id);
        expect(fresh.lastMessageAt).toBeTruthy();
    });
});

// ============================================================================
// §3.6 mark read
// ============================================================================
describe('§3.6 POST /chat/conversations/:id/read — read watermark', () => {
    it('flips the OTHER party (support) sent->read, returns the watermark, zeroes unread', async () => {
        const user = await createUser();
        const conv = await makeConversation(user);
        // simulate an unread support message + the customer's unread counter
        const msg = await supportMessage(conv, 'are you there?');
        const c = conv.participants.find((p) => p.role === 'customer');
        c.unreadCount = 1;
        await conv.save();

        const res = await request(app).post(`${base}/${conv._id}/read`).set('Cookie', cookieFor(user)).send({});
        expect(res.status).toBe(200);
        expect(res.body.unreadCount).toBe(0);
        expect(res.body.lastReadMessageId).toBe(msg._id.toString()); // == receipt watermark

        const flipped = await Message.findById(msg._id);
        expect(flipped.status).toBe('read');
        expect(flipped.readAt).toBeTruthy();
        expect(flipped.receipts.map((r) => r.role)).toContain('customer');

        const fresh = await Conversation.findById(conv._id);
        expect(fresh.participants.find((p) => p.role === 'customer').unreadCount).toBe(0);
    });

    it('is idempotent — a second call is a no-op returning the same watermark', async () => {
        const user = await createUser();
        const conv = await makeConversation(user);
        const msg = await supportMessage(conv);

        const first = await request(app).post(`${base}/${conv._id}/read`).set('Cookie', cookieFor(user)).send({});
        const second = await request(app).post(`${base}/${conv._id}/read`).set('Cookie', cookieFor(user)).send({});

        expect(second.status).toBe(200);
        expect(second.body.unreadCount).toBe(0);
        expect(second.body.lastReadMessageId).toBe(first.body.lastReadMessageId);
        expect(second.body.lastReadMessageId).toBe(msg._id.toString());
    });

    it('400 for a malformed upToMessageId in the body', async () => {
        const user = await createUser();
        const conv = await makeConversation(user);
        const res = await request(app).post(`${base}/${conv._id}/read`).set('Cookie', cookieFor(user))
            .send({ upToMessageId: 'nope' });
        expect(res.status).toBe(400);
    });
});

// ============================================================================
// §3.7 typing — WAVE-4 gating (403 blocked / 409 closed)
// ============================================================================
describe('§3.7 POST /chat/conversations/:id/typing — customer typing gates', () => {
    it('202 on an open, unblocked conversation', async () => {
        const user = await createUser();
        const conv = await makeConversation(user);
        const res = await request(app).post(`${base}/${conv._id}/typing`).set('Cookie', cookieFor(user))
            .send({ isTyping: true });
        expect(res.status).toBe(202);
    });

    it('403 when the conversation is blocked (WAVE-4: typing gated like send)', async () => {
        const user = await createUser();
        const conv = await makeConversation(user, { blocked: true });
        const res = await request(app).post(`${base}/${conv._id}/typing`).set('Cookie', cookieFor(user))
            .send({ isTyping: true });
        expect(res.status).toBe(403);
    });

    it('409 when the conversation is closed (WAVE-4)', async () => {
        const user = await createUser();
        const conv = await makeConversation(user, { status: 'closed' });
        const res = await request(app).post(`${base}/${conv._id}/typing`).set('Cookie', cookieFor(user))
            .send({ isTyping: true });
        expect(res.status).toBe(409);
    });

    it('400 when isTyping is missing or not a strict boolean', async () => {
        const user = await createUser();
        const conv = await makeConversation(user);
        const missing = await request(app).post(`${base}/${conv._id}/typing`).set('Cookie', cookieFor(user)).send({});
        const wrong = await request(app).post(`${base}/${conv._id}/typing`).set('Cookie', cookieFor(user))
            .send({ isTyping: 'true' });
        expect(missing.status).toBe(400);
        expect(wrong.status).toBe(400);
    });

    it('404 (no-leak) for a foreign conversation', async () => {
        const owner = await createUser();
        const other = await createUser();
        const conv = await makeConversation(owner);
        const res = await request(app).post(`${base}/${conv._id}/typing`).set('Cookie', cookieFor(other))
            .send({ isTyping: true });
        expect(res.status).toBe(404);
    });
});

// ============================================================================
// §3.8 report -> ChatReport
// ============================================================================
describe('§3.8 POST /chat/conversations/:id/report — customer report', () => {
    it('201 and creates a ChatReport with reportedRole:support, reporter=caller', async () => {
        const user = await createUser();
        const conv = await makeConversation(user);
        const res = await request(app).post(`${base}/${conv._id}/report`).set('Cookie', cookieFor(user))
            .send({ reason: 'spam', details: 'unsolicited' });
        expect(res.status).toBe(201);

        const reports = await ChatReport.find({ conversation: conv._id });
        expect(reports).toHaveLength(1);
        expect(reports[0].reportedRole).toBe('support');
        expect(reports[0].reportedUser).toBeNull();
        expect(reports[0].reporter.toString()).toBe(user._id.toString());
        expect(reports[0].reason).toBe('spam');
        expect(reports[0].status).toBe('open');
    });

    it('can report a CLOSED conversation (no status precondition)', async () => {
        const user = await createUser();
        const conv = await makeConversation(user, { status: 'closed' });
        const res = await request(app).post(`${base}/${conv._id}/report`).set('Cookie', cookieFor(user))
            .send({ reason: 'abuse' });
        expect(res.status).toBe(201);
    });

    it('400 for a reason outside the locked enum', async () => {
        const user = await createUser();
        const conv = await makeConversation(user);
        const res = await request(app).post(`${base}/${conv._id}/report`).set('Cookie', cookieFor(user))
            .send({ reason: 'because' });
        expect(res.status).toBe(400);
    });

    it('404 (no-leak) when reporting a foreign conversation', async () => {
        const owner = await createUser();
        const other = await createUser();
        const conv = await makeConversation(owner);
        const res = await request(app).post(`${base}/${conv._id}/report`).set('Cookie', cookieFor(other))
            .send({ reason: 'spam' });
        expect(res.status).toBe(404);
    });
});

// ============================================================================
// §4 admin (shared Support identity)
// ============================================================================
describe('§4 admin endpoints — shared Support identity', () => {
    it('§4.1 inbox lists any conversation with the SUPPORT-side unreadCount at top level', async () => {
        const user = await createUser();
        const admin = await createAdmin();
        const conv = await makeConversation(user);
        // customer sent one -> support unread = 1
        await request(app).post(`${base}/${conv._id}/messages`).set('Cookie', cookieFor(user)).send({ body: 'hi' });

        const res = await request(app).get(adminBase).set('Cookie', cookieFor(admin));
        expect(res.status).toBe(200);
        const row = res.body.conversations.find((c) => c.id === conv._id.toString());
        expect(row.unreadCount).toBe(1); // support party's unread, via serializeForSupport
    });

    it('§4.2 admin can read any conversation (no per-row ownership)', async () => {
        const user = await createUser();
        const admin = await createAdmin();
        const conv = await makeConversation(user);
        const res = await request(app).get(`${adminBase}/${conv._id}`).set('Cookie', cookieFor(admin));
        expect(res.status).toBe(200);
        expect(res.body.conversation.id).toBe(conv._id.toString());
    });

    it('§4.4 admin reply persists senderRole:support, senderUser:null, bumps customer unread', async () => {
        const user = await createUser();
        const admin = await createAdmin();
        const conv = await makeConversation(user);
        const res = await request(app).post(`${adminBase}/${conv._id}/messages`).set('Cookie', cookieFor(admin))
            .send({ body: 'how can I help?' });

        expect(res.status).toBe(201);
        expect(res.body.message.senderRole).toBe('support');
        expect(res.body.message.senderUser).toBeNull();

        const fresh = await Conversation.findById(conv._id);
        expect(fresh.participants.find((p) => p.role === 'customer').unreadCount).toBe(1);
    });

    it('§4.4 admin reply is NOT blocked-gated (may respond to a blocked thread)', async () => {
        const user = await createUser();
        const admin = await createAdmin();
        const conv = await makeConversation(user, { blocked: true });
        const res = await request(app).post(`${adminBase}/${conv._id}/messages`).set('Cookie', cookieFor(admin))
            .send({ body: 'winding this down' });
        expect(res.status).toBe(201);
    });

    it('§4.4 admin reply 409 when the conversation is closed', async () => {
        const user = await createUser();
        const admin = await createAdmin();
        const conv = await makeConversation(user, { status: 'closed' });
        const res = await request(app).post(`${adminBase}/${conv._id}/messages`).set('Cookie', cookieFor(admin))
            .send({ body: 'hi' });
        expect(res.status).toBe(409);
    });

    it('§4.5 admin mark-read flips the customer messages -> read and zeroes support unread', async () => {
        const user = await createUser();
        const admin = await createAdmin();
        const conv = await makeConversation(user);
        const sent = await request(app).post(`${base}/${conv._id}/messages`).set('Cookie', cookieFor(user)).send({ body: 'hello' });

        const res = await request(app).post(`${adminBase}/${conv._id}/read`).set('Cookie', cookieFor(admin)).send({});
        expect(res.status).toBe(200);
        expect(res.body.unreadCount).toBe(0);
        expect(res.body.lastReadMessageId).toBe(sent.body.message.id);

        const msg = await Message.findById(sent.body.message.id);
        expect(msg.status).toBe('read');
        expect(msg.receipts.map((r) => r.role)).toContain('support');
        const fresh = await Conversation.findById(conv._id);
        expect(fresh.participants.find((p) => p.role === 'support').unreadCount).toBe(0);
    });

    it('§4.6 admin typing is NOT gated — 202 even on a blocked + closed thread', async () => {
        const user = await createUser();
        const admin = await createAdmin();
        const conv = await makeConversation(user, { blocked: true, status: 'closed' });
        const res = await request(app).post(`${adminBase}/${conv._id}/typing`).set('Cookie', cookieFor(admin))
            .send({ isTyping: true });
        expect(res.status).toBe(202);
    });

    it('§4.7 block -> customer send 403; unblock -> send allowed; serialize carries blocked', async () => {
        const user = await createUser();
        const admin = await createAdmin();
        const conv = await makeConversation(user);

        const block = await request(app).patch(`${adminBase}/${conv._id}`).set('Cookie', cookieFor(admin)).send({ blocked: true });
        expect(block.status).toBe(200);
        expect(block.body.conversation.blocked).toBe(true);

        const blocked = await request(app).post(`${base}/${conv._id}/messages`).set('Cookie', cookieFor(user)).send({ body: 'hi' });
        expect(blocked.status).toBe(403);

        await request(app).patch(`${adminBase}/${conv._id}`).set('Cookie', cookieFor(admin)).send({ blocked: false });
        const ok = await request(app).post(`${base}/${conv._id}/messages`).set('Cookie', cookieFor(user)).send({ body: 'hi again' });
        expect(ok.status).toBe(201);
    });

    it('§4.7 close -> customer send 409', async () => {
        const user = await createUser();
        const admin = await createAdmin();
        const conv = await makeConversation(user);
        await request(app).patch(`${adminBase}/${conv._id}`).set('Cookie', cookieFor(admin)).send({ status: 'closed' });
        const res = await request(app).post(`${base}/${conv._id}/messages`).set('Cookie', cookieFor(user)).send({ body: 'hi' });
        expect(res.status).toBe(409);
    });

    it('§4.7 reopen collides with an existing open thread -> 409', async () => {
        const user = await createUser();
        const admin = await createAdmin();
        const closed = await makeConversation(user, { status: 'closed' });
        await makeConversation(user, { status: 'open' }); // the customer's one allowed open thread

        const res = await request(app).patch(`${adminBase}/${closed._id}`).set('Cookie', cookieFor(admin)).send({ status: 'open' });
        expect(res.status).toBe(409);
    });

    it('§4.7 validation: empty body 400, bad status 400, non-boolean blocked 400', async () => {
        const user = await createUser();
        const admin = await createAdmin();
        const conv = await makeConversation(user);
        const empty = await request(app).patch(`${adminBase}/${conv._id}`).set('Cookie', cookieFor(admin)).send({});
        const badStatus = await request(app).patch(`${adminBase}/${conv._id}`).set('Cookie', cookieFor(admin)).send({ status: 'paused' });
        const badBlocked = await request(app).patch(`${adminBase}/${conv._id}`).set('Cookie', cookieFor(admin)).send({ blocked: 'yes' });
        expect(empty.status).toBe(400);
        expect(badStatus.status).toBe(400);
        expect(badBlocked.status).toBe(400);
    });

    it('§4.8 admin report creates a ChatReport with reportedRole:customer, reportedUser=customer', async () => {
        const user = await createUser();
        const admin = await createAdmin();
        const conv = await makeConversation(user);
        const res = await request(app).post(`${adminBase}/${conv._id}/report`).set('Cookie', cookieFor(admin))
            .send({ reason: 'harassment' });
        expect(res.status).toBe(201);

        const report = await ChatReport.findOne({ conversation: conv._id });
        expect(report.reportedRole).toBe('customer');
        expect(report.reportedUser.toString()).toBe(user._id.toString());
        expect(report.reporter.toString()).toBe(admin._id.toString());
    });
});

// ============================================================================
// AuthZ / IDOR
// ============================================================================
describe('authorization & IDOR', () => {
    it('a normal user hitting /admin/chat/* is 403', async () => {
        const user = await createUser();
        const res = await request(app).get(adminBase).set('Cookie', cookieFor(user));
        expect(res.status).toBe(403);
    });

    it('unauthenticated requests are 401', async () => {
        const res = await request(app).get(base);
        expect(res.status).toBe(401);
    });

    it('customer B cannot read / send / mark-read / report / type on customer A’s conversation (404 IDOR)', async () => {
        const a = await createUser();
        const b = await createUser();
        const conv = await makeConversation(a);
        const c = cookieFor(b);

        const get = await request(app).get(`${base}/${conv._id}`).set('Cookie', c);
        const msgs = await request(app).get(`${base}/${conv._id}/messages`).set('Cookie', c);
        const send = await request(app).post(`${base}/${conv._id}/messages`).set('Cookie', c).send({ body: 'x' });
        const read = await request(app).post(`${base}/${conv._id}/read`).set('Cookie', c).send({});
        const report = await request(app).post(`${base}/${conv._id}/report`).set('Cookie', c).send({ reason: 'spam' });
        const type = await request(app).post(`${base}/${conv._id}/typing`).set('Cookie', c).send({ isTyping: true });

        for (const r of [get, msgs, send, read, report, type]) expect(r.status).toBe(404);
    });
});

// ============================================================================
// Report rate limit (429) — the ONE describe that turns the limiter ON.
// ============================================================================
describe('report rate limit (429)', () => {
    let prevFlag;
    beforeEach(() => {
        prevFlag = process.env.DISABLE_RATE_LIMIT;
        process.env.DISABLE_RATE_LIMIT = 'false';
    });
    afterEach(() => {
        if (prevFlag === undefined) delete process.env.DISABLE_RATE_LIMIT;
        else process.env.DISABLE_RATE_LIMIT = prevFlag;
    });

    it('enforces the shared chat-report limiter on BOTH report endpoints (10/window, 11th -> 429)', async () => {
        const user = await createUser();
        const admin = await createAdmin();
        const conv = await makeConversation(user);

        // chatReportLimiter default max = 10 per 15 min (rl:chatreport:, per IP).
        for (let i = 0; i < 10; i++) {
            const r = await request(app).post(`${base}/${conv._id}/report`).set('Cookie', cookieFor(user)).send({ reason: 'spam' });
            expect(r.status).toBe(201);
        }
        const over = await request(app).post(`${base}/${conv._id}/report`).set('Cookie', cookieFor(user)).send({ reason: 'spam' });
        expect(over.status).toBe(429);

        // The admin report endpoint shares the same limiter -> already saturated.
        const adminOver = await request(app).post(`${adminBase}/${conv._id}/report`).set('Cookie', cookieFor(admin)).send({ reason: 'spam' });
        expect(adminOver.status).toBe(429);
    });

    it('DISABLE_RATE_LIMIT escape hatch lets reports through past the cap', async () => {
        process.env.DISABLE_RATE_LIMIT = 'true'; // override the beforeEach for this test
        const user = await createUser();
        const conv = await makeConversation(user);
        for (let i = 0; i < 13; i++) {
            const r = await request(app).post(`${base}/${conv._id}/report`).set('Cookie', cookieFor(user)).send({ reason: 'spam' });
            expect(r.status).toBe(201);
        }
    });
});
