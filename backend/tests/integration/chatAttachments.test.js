// F9 P1-A — Chat attachments (upload + serve + send-with-attachment) integration.
//
// Binds to docs/F9-chat-api-contract.md §P1-A and docs/F9-chat-schema-contract.md
// §3B/§3C. Exercises the real router + controller + GridFS adapter + Mongoose models
// against the same in-memory replica-set harness every other suite uses
// (helpers/db, helpers/factories). GridFS rides the existing mongoose connection
// (mongoose.connection.db), so no extra setup is required.
//
// Rate limiting is DISABLED globally (helpers/env sets DISABLE_RATE_LIMIT='true'); the
// dedicated "upload rate limit" describe flips it to 'false' per the chat.test.js pattern
// and restores it after.

const request = require('supertest');
const mongoose = require('mongoose');
const app = require('../../app');
const db = require('../helpers/db');
const Conversation = require('../../models/Conversation');
const Message = require('../../models/Message');
const ChatAttachment = require('../../models/ChatAttachment');
const { FILE_MAX_BYTES } = require('../../utils/chatAttachmentValidation');
const { createUser, createAdmin, cookieFor } = require('../helpers/factories');

beforeAll(async () => {
    await db.connect();
    await Promise.all([Conversation.init(), Message.init(), ChatAttachment.init()]);
});
afterEach(() => db.clear());
afterAll(() => db.close());

// --- magic-byte fixtures -----------------------------------------------------
// Real allowlisted signatures so the sniffer accepts them; the trailing filler only
// pads the byte length. This is a valid PNG *signature* but not a decodable image, so
// `image-size` throws on it and probeDimensions falls back to null width/height — which
// is what we assert for the generic upload path.
const PNG_SIG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const pngBuffer = (extra = 64) => Buffer.concat([PNG_SIG, Buffer.alloc(extra, 0x20)]);
// A fully-decodable PNG (signature + IHDR chunk) so `image-size` reports real pixel
// dimensions — proves probeDimensions is wired once the dep is installed.
const realPngBuffer = (w, h) => {
    const ihdr = Buffer.alloc(25);
    ihdr.writeUInt32BE(13, 0);   // IHDR data length
    ihdr.write('IHDR', 4);
    ihdr.writeUInt32BE(w, 8);
    ihdr.writeUInt32BE(h, 12);
    ihdr[16] = 8;                // bit depth
    ihdr[17] = 6;                // color type (RGBA)
    return Buffer.concat([PNG_SIG, ihdr]);
};
const PDF_BUF = Buffer.from('%PDF-1.4\n1 0 obj<<>>endobj\n%%EOF\n', 'latin1');
// Video fixtures (P2-D): MP4 carries 'ftyp' at offset 4; WebM starts with the EBML header.
const MP4_BUF = Buffer.concat([Buffer.from([0x00, 0x00, 0x00, 0x18]), Buffer.from('ftypisom', 'latin1'), Buffer.alloc(16, 0)]);
const WEBM_BUF = Buffer.concat([Buffer.from([0x1a, 0x45, 0xdf, 0xa3]), Buffer.alloc(28, 0)]);
// Audio fixtures (P3): Ogg ('OggS'), MP3 ('ID3'), and a WebM container declared audio/webm.
const OGG_BUF = Buffer.concat([Buffer.from('OggS', 'latin1'), Buffer.alloc(28, 0)]);
const MP3_BUF = Buffer.concat([Buffer.from('ID3', 'latin1'), Buffer.alloc(29, 0)]);
const WEBM_AUDIO_BUF = Buffer.concat([Buffer.from([0x1a, 0x45, 0xdf, 0xa3]), Buffer.alloc(28, 0)]);
// A file declared image/png whose bytes are really SVG (with an inline <script>) — the
// stored-XSS spoof the magic-byte gate must reject with 415.
const SVG_SPOOF = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>', 'utf8');
const HTML_SPOOF = Buffer.from('<!DOCTYPE html><html><body>x</body></html>', 'utf8');

const base = '/api/v1/chat/conversations';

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

const uploadCustomer = (user, buf, opts) =>
    request(app).post('/api/v1/chat/attachments').set('Cookie', cookieFor(user))
        .attach('file', buf, opts);

const uploadAdmin = (admin, buf, opts) =>
    request(app).post('/api/v1/admin/chat/attachments').set('Cookie', cookieFor(admin))
        .attach('file', buf, opts);

// ============================================================================
// §P1-A.1 upload
// ============================================================================
describe('§P1-A.1 POST /chat/attachments — upload', () => {
    it('201 happy path: persists a ChatAttachment row and returns the public serialize shape', async () => {
        const user = await createUser();
        const res = await uploadCustomer(user, pngBuffer(), { filename: 'photo.png', contentType: 'image/png' });

        expect(res.status).toBe(201);
        expect(res.body.success).toBe(true);
        const a = res.body.attachment;
        // exactly the §P1-A.0 public shape — no storageKey / uploader / bind-state leak
        expect(Object.keys(a).sort()).toEqual(
            ['filename', 'height', 'id', 'mimeType', 'size', 'type', 'url', 'width'].sort(),
        );
        expect(a.type).toBe('image');
        expect(a.mimeType).toBe('image/png');
        expect(a.filename).toBe('photo.png');
        expect(a.url).toBe(`/api/v1/chat/attachments/${a.id}`);
        expect(a.width).toBeNull();   // non-decodable filler PNG -> probe yields null
        expect(a.height).toBeNull();

        const row = await ChatAttachment.findById(a.id);
        expect(row).toBeTruthy();
        expect(row.uploaderUser.toString()).toBe(user._id.toString());
        expect(row.uploaderRole).toBe('customer');
        expect(row.storageKey).toBeTruthy();         // GridFS file id (internal)
        expect(row.boundAt).toBeNull();              // UNBOUND until a send binds it
        expect(row.conversation).toBeNull();
    });

    it('probes and persists real pixel dimensions for a decodable image (image-size wired)', async () => {
        const user = await createUser();
        const res = await uploadCustomer(user, realPngBuffer(800, 600), { filename: 'photo.png', contentType: 'image/png' });

        expect(res.status).toBe(201);
        expect(res.body.attachment.width).toBe(800);
        expect(res.body.attachment.height).toBe(600);

        const row = await ChatAttachment.findById(res.body.attachment.id);
        expect(row.width).toBe(800);  // persisted so the client can reserve layout (no CLS)
        expect(row.height).toBe(600);
    });

    it('stamps uploaderRole:support for the admin upload endpoint', async () => {
        const admin = await createAdmin();
        const res = await uploadAdmin(admin, PDF_BUF, { filename: 'invoice.pdf', contentType: 'application/pdf' });
        expect(res.status).toBe(201);
        expect(res.body.attachment.type).toBe('file');
        expect(res.body.attachment.mimeType).toBe('application/pdf');
        const row = await ChatAttachment.findById(res.body.attachment.id);
        expect(row.uploaderRole).toBe('support');
    });

    it('415 for a spoofed .png that is really SVG/HTML (magic-byte sniff beats the header)', async () => {
        const user = await createUser();
        const svg = await uploadCustomer(user, SVG_SPOOF, { filename: 'evil.png', contentType: 'image/png' });
        const html = await uploadCustomer(user, HTML_SPOOF, { filename: 'evil.png', contentType: 'image/png' });
        expect(svg.status).toBe(415);
        expect(html.status).toBe(415);
        expect(await ChatAttachment.countDocuments()).toBe(0); // nothing persisted
    });

    it('413 when the file exceeds its per-class size cap (10MB image) — nothing persisted', async () => {
        const user = await createUser();
        // a valid PNG signature, > 10MB image cap but UNDER the 25MB parser ceiling, so it
        // arrives whole and is rejected by the post-parse per-class enforceSizeCap.
        const big = pngBuffer(10 * 1024 * 1024 + 1 - PNG_SIG.length);
        const res = await uploadCustomer(user, big, { filename: 'huge.png', contentType: 'image/png' });
        expect(res.status).toBe(413);
        expect(await ChatAttachment.countDocuments()).toBe(0); // no row
    });

    it('413 when the upload exceeds the route parser ceiling (truncated) — nothing persisted (security F1)', async () => {
        const user = await createUser();
        // > FILE_MAX_BYTES (25MB): the route-level fileUpload size limit truncates the
        // stream at the cap (busboy stops buffering -> RAM bounded), file.truncated=true,
        // and handleUpload 413s it before any GridFS write. Asserts the DoS-ceiling path.
        const over = pngBuffer(FILE_MAX_BYTES + 1 - PNG_SIG.length);
        const res = await uploadCustomer(user, over, { filename: 'toobig.png', contentType: 'image/png' });
        expect(res.status).toBe(413);
        expect(await ChatAttachment.countDocuments()).toBe(0); // no row, no bytes
    });

    it('400 when no file part is present', async () => {
        const user = await createUser();
        const res = await request(app).post('/api/v1/chat/attachments').set('Cookie', cookieFor(user)).send({});
        expect(res.status).toBe(400);
    });

    it('401 unauthenticated (token for a non-existent user)', async () => {
        const res = await uploadCustomer({ _id: new mongoose.Types.ObjectId() }, pngBuffer(), { filename: 'x.png', contentType: 'image/png' });
        expect(res.status).toBe(401);
    });

    it('403 when a normal user hits the admin upload endpoint', async () => {
        const user = await createUser();
        const res = await uploadAdmin(user, pngBuffer(), { filename: 'x.png', contentType: 'image/png' });
        expect(res.status).toBe(403);
    });
});

// ============================================================================
// §P1-A.3 send-with-attachment
// ============================================================================
describe('§P1-A.3 send with attachments — bind + embed + derive type', () => {
    it('binds the attachment, embeds the snapshot, derives type:image, allows an empty body', async () => {
        const user = await createUser();
        const conv = await makeConversation(user);
        const up = await uploadCustomer(user, pngBuffer(), { filename: 'pic.png', contentType: 'image/png' });
        const attId = up.body.attachment.id;

        const res = await request(app).post(`${base}/${conv._id}/messages`).set('Cookie', cookieFor(user))
            .send({ attachments: [attId] }); // NO body — attachment-only is allowed

        expect(res.status).toBe(201);
        expect(res.body.message.type).toBe('image');    // server-derived
        expect(res.body.message.body).toBe('');
        expect(res.body.message.attachments).toHaveLength(1);
        // the embedded snapshot is byte-identical to the upload 201 attachment (one shape)
        expect(res.body.message.attachments[0]).toEqual(up.body.attachment);

        // the ChatAttachment is now BOUND to this message + conversation
        const row = await ChatAttachment.findById(attId);
        expect(row.boundAt).not.toBeNull();
        expect(row.conversation.toString()).toBe(conv._id.toString());
        expect(row.message.toString()).toBe(res.body.message.id);

        // lastMessage carries the derived type and an empty body
        const fresh = await Conversation.findById(conv._id);
        expect(fresh.lastMessage.type).toBe('image');
        expect(fresh.lastMessage.body).toBe('');
    });

    it('derives type:file when any attachment is non-image', async () => {
        const user = await createUser();
        const conv = await makeConversation(user);
        const img = await uploadCustomer(user, pngBuffer(), { filename: 'a.png', contentType: 'image/png' });
        const pdf = await uploadCustomer(user, PDF_BUF, { filename: 'b.pdf', contentType: 'application/pdf' });

        const res = await request(app).post(`${base}/${conv._id}/messages`).set('Cookie', cookieFor(user))
            .send({ body: 'see attached', attachments: [img.body.attachment.id, pdf.body.attachment.id] });

        expect(res.status).toBe(201);
        expect(res.body.message.type).toBe('file');      // mixed -> file
        expect(res.body.message.body).toBe('see attached');
        expect(res.body.message.attachments).toHaveLength(2);
    });

    it('400 (generic, no-leak) when binding another user\'s attachment id', async () => {
        const owner = await createUser();
        const attacker = await createUser();
        const conv = await makeConversation(attacker);
        const up = await uploadCustomer(owner, pngBuffer(), { filename: 'p.png', contentType: 'image/png' });

        const res = await request(app).post(`${base}/${conv._id}/messages`).set('Cookie', cookieFor(attacker))
            .send({ attachments: [up.body.attachment.id] });
        expect(res.status).toBe(400);

        const row = await ChatAttachment.findById(up.body.attachment.id);
        expect(row.boundAt).toBeNull(); // never bound to the attacker's message
    });

    it('400 when replaying an already-bound attachment onto a second message', async () => {
        const user = await createUser();
        const conv = await makeConversation(user);
        const up = await uploadCustomer(user, pngBuffer(), { filename: 'p.png', contentType: 'image/png' });
        const attId = up.body.attachment.id;

        const first = await request(app).post(`${base}/${conv._id}/messages`).set('Cookie', cookieFor(user))
            .send({ attachments: [attId] });
        expect(first.status).toBe(201);

        const replay = await request(app).post(`${base}/${conv._id}/messages`).set('Cookie', cookieFor(user))
            .send({ attachments: [attId] });
        expect(replay.status).toBe(400); // boundAt !== null -> rejected
    });

    it('400 for an attachment-only send referencing a non-existent / malformed id', async () => {
        const user = await createUser();
        const conv = await makeConversation(user);
        const missing = await request(app).post(`${base}/${conv._id}/messages`).set('Cookie', cookieFor(user))
            .send({ attachments: [new mongoose.Types.ObjectId().toString()] });
        const malformed = await request(app).post(`${base}/${conv._id}/messages`).set('Cookie', cookieFor(user))
            .send({ attachments: ['not-an-objectid'] });
        expect(missing.status).toBe(400);
        expect(malformed.status).toBe(400);
    });

    it('400 still rejects empty body with NO attachments (frozen rule unchanged)', async () => {
        const user = await createUser();
        const conv = await makeConversation(user);
        const res = await request(app).post(`${base}/${conv._id}/messages`).set('Cookie', cookieFor(user)).send({ body: '   ' });
        expect(res.status).toBe(400);
    });

    it('admin reply binds a support-uploaded attachment (uploaderRole gate)', async () => {
        const user = await createUser();
        const admin = await createAdmin();
        const conv = await makeConversation(user);
        const up = await uploadAdmin(admin, PDF_BUF, { filename: 'doc.pdf', contentType: 'application/pdf' });

        const res = await request(app).post(`/api/v1/admin/chat/conversations/${conv._id}/messages`)
            .set('Cookie', cookieFor(admin))
            .send({ attachments: [up.body.attachment.id] });

        expect(res.status).toBe(201);
        expect(res.body.message.senderRole).toBe('support');
        expect(res.body.message.type).toBe('file');
        const row = await ChatAttachment.findById(up.body.attachment.id);
        expect(row.boundAt).not.toBeNull();
    });

    it('admin cannot bind a CUSTOMER-uploaded attachment (cross-role 400)', async () => {
        const user = await createUser();
        const admin = await createAdmin();
        const conv = await makeConversation(user);
        const up = await uploadCustomer(user, pngBuffer(), { filename: 'c.png', contentType: 'image/png' });

        const res = await request(app).post(`/api/v1/admin/chat/conversations/${conv._id}/messages`)
            .set('Cookie', cookieFor(admin))
            .send({ attachments: [up.body.attachment.id] });
        expect(res.status).toBe(400);
    });
});

// ============================================================================
// §P1-A.6 serve — IDOR gate (404 no-leak)
// ============================================================================
describe('§P1-A.6 GET /chat/attachments/:id — IDOR-gated stream', () => {
    const serveUrl = (id) => `/api/v1/chat/attachments/${id}`;

    it('rule 1: the uploader can stream their own UNBOUND attachment (inline image headers)', async () => {
        const user = await createUser();
        const up = await uploadCustomer(user, pngBuffer(), { filename: 'p.png', contentType: 'image/png' });
        const res = await request(app).get(serveUrl(up.body.attachment.id)).set('Cookie', cookieFor(user)).buffer(true);

        expect(res.status).toBe(200);
        expect(res.headers['content-type']).toBe('image/png');
        expect(res.headers['x-content-type-options']).toBe('nosniff');
        expect(res.headers['content-disposition']).toBe('inline');
        expect(Number(res.headers['content-length'])).toBe(up.body.attachment.size);
    });

    it('a foreign user cannot stream an UNBOUND attachment -> 404 (no-leak, never 403)', async () => {
        const owner = await createUser();
        const other = await createUser();
        const up = await uploadCustomer(owner, pngBuffer(), { filename: 'p.png', contentType: 'image/png' });
        const res = await request(app).get(serveUrl(up.body.attachment.id)).set('Cookie', cookieFor(other));
        expect(res.status).toBe(404);
    });

    it('an admin cannot stream an UNBOUND customer attachment -> 404 (visible only to uploader pre-send)', async () => {
        const user = await createUser();
        const admin = await createAdmin();
        const up = await uploadCustomer(user, pngBuffer(), { filename: 'p.png', contentType: 'image/png' });
        const res = await request(app).get(serveUrl(up.body.attachment.id)).set('Cookie', cookieFor(admin));
        expect(res.status).toBe(404);
    });

    it('rule 3 + rule 2: once BOUND, the owning customer AND any admin can stream it; a foreign customer still 404s', async () => {
        const user = await createUser();
        const other = await createUser();
        const admin = await createAdmin();
        const conv = await makeConversation(user);
        const up = await uploadCustomer(user, pngBuffer(), { filename: 'p.png', contentType: 'image/png' });
        await request(app).post(`${base}/${conv._id}/messages`).set('Cookie', cookieFor(user))
            .send({ attachments: [up.body.attachment.id] });
        const id = up.body.attachment.id;

        const owner = await request(app).get(serveUrl(id)).set('Cookie', cookieFor(user));
        const byAdmin = await request(app).get(serveUrl(id)).set('Cookie', cookieFor(admin));
        const foreign = await request(app).get(serveUrl(id)).set('Cookie', cookieFor(other));

        expect(owner.status).toBe(200);   // rule 3 (re-checked in-query)
        expect(byAdmin.status).toBe(200); // rule 2
        expect(foreign.status).toBe(404); // no-leak
    });

    it('forces Content-Disposition: attachment for a non-image file', async () => {
        const admin = await createAdmin();
        const up = await uploadAdmin(admin, PDF_BUF, { filename: 'doc.pdf', contentType: 'application/pdf' });
        const res = await request(app).get(serveUrl(up.body.attachment.id)).set('Cookie', cookieFor(admin)).buffer(true);
        expect(res.status).toBe(200);
        expect(res.headers['content-type']).toBe('application/pdf');
        expect(res.headers['content-disposition']).toBe('attachment; filename="doc.pdf"');
    });

    it('404 (no-leak) for an invalid id and for a missing id', async () => {
        const user = await createUser();
        const malformed = await request(app).get(serveUrl('not-an-objectid')).set('Cookie', cookieFor(user));
        const missing = await request(app).get(serveUrl(new mongoose.Types.ObjectId().toString())).set('Cookie', cookieFor(user));
        expect(malformed.status).toBe(404);
        expect(missing.status).toBe(404);
    });
});

// ============================================================================
// P2-D — video attachments (mp4 / webm)
// ============================================================================
describe('P2-D video attachments', () => {
    it('accepts an mp4 by magic bytes → type:video, mimeType video/mp4', async () => {
        const user = await createUser();
        const res = await uploadCustomer(user, MP4_BUF, { filename: 'clip.mp4', contentType: 'video/mp4' });
        expect(res.status).toBe(201);
        expect(res.body.attachment.type).toBe('video');
        expect(res.body.attachment.mimeType).toBe('video/mp4');
    });

    it('accepts a webm by EBML header → type:video, mimeType video/webm', async () => {
        const user = await createUser();
        const res = await uploadCustomer(user, WEBM_BUF, { filename: 'clip.webm', contentType: 'video/webm' });
        expect(res.status).toBe(201);
        expect(res.body.attachment.type).toBe('video');
        expect(res.body.attachment.mimeType).toBe('video/webm');
    });

    it('serves a bound video inline with the validated video content-type', async () => {
        const user = await createUser();
        const conv = await makeConversation(user);
        const up = await uploadCustomer(user, MP4_BUF, { filename: 'clip.mp4', contentType: 'video/mp4' });
        await request(app).post(`${base}/${conv._id}/messages`).set('Cookie', cookieFor(user)).send({ attachments: [up.body.attachment.id] });
        const res = await request(app).get(`/api/v1/chat/attachments/${up.body.attachment.id}`).set('Cookie', cookieFor(user)).buffer(true);
        expect(res.status).toBe(200);
        expect(res.headers['content-type']).toBe('video/mp4');
        expect(res.headers['content-disposition']).toBe('inline');
        expect(res.headers['x-content-type-options']).toBe('nosniff');
    });

    it('a message of all-video attachments derives type:video', async () => {
        const user = await createUser();
        const conv = await makeConversation(user);
        const up = await uploadCustomer(user, MP4_BUF, { filename: 'clip.mp4', contentType: 'video/mp4' });
        const send = await request(app).post(`${base}/${conv._id}/messages`).set('Cookie', cookieFor(user)).send({ attachments: [up.body.attachment.id] });
        expect(send.status).toBe(201);
        expect(send.body.message.type).toBe('video');
        expect(send.body.message.attachments[0].type).toBe('video');
    });
});

// ============================================================================
// P3 — voice / audio attachments (ogg / mp3 / webm-audio)
// ============================================================================
describe('P3 audio attachments', () => {
    it('accepts an Ogg → type:audio, audio/ogg', async () => {
        const user = await createUser();
        const res = await uploadCustomer(user, OGG_BUF, { filename: 'voice.ogg', contentType: 'audio/ogg' });
        expect(res.status).toBe(201);
        expect(res.body.attachment.type).toBe('audio');
        expect(res.body.attachment.mimeType).toBe('audio/ogg');
    });

    it('accepts an MP3 (ID3) → type:audio, audio/mpeg', async () => {
        const user = await createUser();
        const res = await uploadCustomer(user, MP3_BUF, { filename: 'clip.mp3', contentType: 'audio/mpeg' });
        expect(res.status).toBe(201);
        expect(res.body.attachment.type).toBe('audio');
        expect(res.body.attachment.mimeType).toBe('audio/mpeg');
    });

    it('a WebM declared audio/webm is stored as audio (MediaRecorder voice note); declared video stays video', async () => {
        const user = await createUser();
        const asAudio = await uploadCustomer(user, WEBM_AUDIO_BUF, { filename: 'voice.webm', contentType: 'audio/webm' });
        const asVideo = await uploadCustomer(user, WEBM_AUDIO_BUF, { filename: 'clip.webm', contentType: 'video/webm' });
        expect(asAudio.body.attachment.type).toBe('audio');
        expect(asAudio.body.attachment.mimeType).toBe('audio/webm');
        expect(asVideo.body.attachment.type).toBe('video');
    });

    it('serves a bound audio inline and a send of all-audio derives type:audio', async () => {
        const user = await createUser();
        const conv = await makeConversation(user);
        const up = await uploadCustomer(user, OGG_BUF, { filename: 'voice.ogg', contentType: 'audio/ogg' });
        const send = await request(app).post(`${base}/${conv._id}/messages`).set('Cookie', cookieFor(user)).send({ attachments: [up.body.attachment.id] });
        expect(send.body.message.type).toBe('audio');

        const res = await request(app).get(`/api/v1/chat/attachments/${up.body.attachment.id}`).set('Cookie', cookieFor(user)).buffer(true);
        expect(res.headers['content-type']).toBe('audio/ogg');
        expect(res.headers['content-disposition']).toBe('inline');
    });
});

// ============================================================================
// §P1-A.4 upload rate limit (429) — the ONE describe that turns the limiter ON.
// ============================================================================
describe('§P1-A.4 upload rate limit (429)', () => {
    let prevFlag;
    beforeEach(() => {
        prevFlag = process.env.DISABLE_RATE_LIMIT;
        process.env.DISABLE_RATE_LIMIT = 'false';
    });
    afterEach(() => {
        if (prevFlag === undefined) delete process.env.DISABLE_RATE_LIMIT;
        else process.env.DISABLE_RATE_LIMIT = prevFlag;
    });

    it('enforces chatUploadLimiter (20/min, 21st -> 429)', async () => {
        const user = await createUser();
        for (let i = 0; i < 20; i++) {
            const r = await uploadCustomer(user, pngBuffer(), { filename: `p${i}.png`, contentType: 'image/png' });
            expect(r.status).toBe(201);
        }
        const over = await uploadCustomer(user, pngBuffer(), { filename: 'over.png', contentType: 'image/png' });
        expect(over.status).toBe(429);
    });

    it('DISABLE_RATE_LIMIT escape hatch bypasses the cap', async () => {
        process.env.DISABLE_RATE_LIMIT = 'true'; // override the beforeEach for this test
        const user = await createUser();
        for (let i = 0; i < 22; i++) {
            const r = await uploadCustomer(user, pngBuffer(), { filename: `p${i}.png`, contentType: 'image/png' });
            expect(r.status).toBe(201);
        }
    });

    it('enforces chatAttachmentServeLimiter on the serve endpoint (120/min, 121st -> 429)', async () => {
        const user = await createUser();
        // The IP-keyed upload bucket is shared across this describe; create the target with
        // the limiter OFF so a prior test's uploads don't 429 it, then turn it back ON to
        // exercise the (separate-prefix) serve limiter.
        process.env.DISABLE_RATE_LIMIT = 'true';
        const up = await uploadCustomer(user, pngBuffer(), { filename: 'p.png', contentType: 'image/png' });
        expect(up.status).toBe(201);
        process.env.DISABLE_RATE_LIMIT = 'false';
        const url = `/api/v1/chat/attachments/${up.body.attachment.id}`;

        // Uploader streaming their own unbound attachment (rule 1) — 120 allowed.
        for (let i = 0; i < 120; i++) {
            const r = await request(app).get(url).set('Cookie', cookieFor(user)).buffer(true);
            expect(r.status).toBe(200);
        }
        const over = await request(app).get(url).set('Cookie', cookieFor(user));
        expect(over.status).toBe(429); // closes audit F3
    });
});
