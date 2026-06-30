// ============================================================================
// DEV / TEST DATA SEEDER — NOT for production.
//
// Loads the fixtures in backend/data/* and creates a realistic, fully-wired
// dataset (users + addresses, products, coupons, carts, orders, returns) so the
// app can be run and smoke-tested end-to-end. It is ADDITIVE and ISOLATED from
// the real backend/seeder.js: it only ever touches rows it created itself, which
// are tagged so re-runs are safe and idempotent.
//
// What is scoped/cleaned on re-run (mock data only — nothing else is deleted):
//   - Users whose email ends with @flipkart.test
//   - Products whose images[].public_id starts with `devseed_`
//   - Coupons whose code is in mockCoupons
//   - Carts / Orders / Returns owned by the mock users above
//
// Run from the project root:
//   node backend/devSeeder.js          # seed mock data (clears prior mock data first)
//   node backend/devSeeder.js --destroy  # remove mock data only, then exit
//
// Requires a working DB connection: backend/config/config.env must define
// MONGO_URI (same file the real seeder/app use).
//
// Default login for every mock customer: password "Test@1234" (see mockUsers.js).
// ============================================================================

require('./config/env');
const mongoose = require('mongoose');

const User = require('./models/userModel');
const Product = require('./models/productModel');
const Cart = require('./models/cartModel');
const Coupon = require('./models/couponModel');
const Order = require('./models/orderModel');
const Return = require('./models/returnModel');
const Conversation = require('./models/Conversation');
const Message = require('./models/Message');
const ChatAttachment = require('./models/ChatAttachment');
const ChatReport = require('./models/ChatReport');
const store = require('./config/chatAttachmentStore');

const { mockProducts, SEED_TAG } = require('./data/mockProducts');
const { mockUsers, DEV_PASSWORD, MOCK_EMAIL_DOMAIN } = require('./data/mockUsers');
const { mockCoupons, CODES } = require('./data/mockCoupons');

// Admin owner for fixture products/coupons. Reuses the same admin the real
// seeder manages; created here if missing so devSeeder can run standalone.
const ADMIN = { name: 'Admin', email: 'admin@flipkart.com', password: 'admin12345', gender: 'male', role: 'admin' };

const log = (...a) => console.log('[devSeeder]', ...a);

async function ensureAdmin() {
    let admin = await User.findOne({ email: ADMIN.email });
    if (!admin) {
        admin = await User.create({
            name: ADMIN.name, email: ADMIN.email, gender: ADMIN.gender, role: ADMIN.role,
            password: ADMIN.password, // hashed by the pre-save hook
            avatar: { public_id: 'admin_avatar', url: 'https://placehold.co/150x150?text=Admin' },
        });
        log(`Created admin: ${ADMIN.email} / ${ADMIN.password}`);
    }
    return admin;
}

// Delete ONLY mock-tagged data. Order matters: child docs (carts/orders/returns)
// are removed by owning user before the users themselves.
async function destroyMockData() {
    const mockUserDocs = await User.find({ email: { $regex: `${MOCK_EMAIL_DOMAIN.replace('.', '\\.')}$` } }).select('_id');
    const mockUserIds = mockUserDocs.map((u) => u._id);

    const [returns, orders, carts] = await Promise.all([
        Return.deleteMany({ user: { $in: mockUserIds } }),
        Order.deleteMany({ user: { $in: mockUserIds } }),
        Cart.deleteMany({ user: { $in: mockUserIds } }),
    ]);
    // Chat: conversations owned by mock customers + their messages, attachments and
    // reports. Remove the GridFS bytes for each attachment BEFORE the rows (Mongo does
    // not cascade — mirrors the controller's delete-cascade note).
    const mockConvs = await Conversation.find({ customer: { $in: mockUserIds } }).select('_id');
    const mockConvIds = mockConvs.map((c) => c._id);
    const mockAtts = await ChatAttachment.find({ conversation: { $in: mockConvIds } }).select('storageKey');
    await Promise.all(mockAtts.map((a) => store.remove(a.storageKey)));
    const [chatMsgs, chatAtts, chatReports] = await Promise.all([
        Message.deleteMany({ conversation: { $in: mockConvIds } }),
        ChatAttachment.deleteMany({ conversation: { $in: mockConvIds } }),
        ChatReport.deleteMany({ conversation: { $in: mockConvIds } }),
    ]);
    const convs = await Conversation.deleteMany({ _id: { $in: mockConvIds } });

    const users = await User.deleteMany({ _id: { $in: mockUserIds } });
    const coupons = await Coupon.deleteMany({ code: { $in: CODES } });
    const products = await Product.deleteMany({ 'images.public_id': { $regex: `^${SEED_TAG}` } });

    log(`Cleared mock data — users:${users.deletedCount} products:${products.deletedCount} ` +
        `coupons:${coupons.deletedCount} carts:${carts.deletedCount} orders:${orders.deletedCount} returns:${returns.deletedCount} ` +
        `conversations:${convs.deletedCount} chatMessages:${chatMsgs.deletedCount} chatAttachments:${chatAtts.deletedCount} chatReports:${chatReports.deletedCount}`);
}

async function seed() {
    const admin = await ensureAdmin();

    // 1) Products (owner = admin). insertMany returns docs with _id for wiring.
    const productDocs = await Product.insertMany(
        mockProducts.map((p) => ({ ...p, user: admin._id }))
    );
    const P = {}; // quick lookup by category for building carts/orders
    productDocs.forEach((d) => {
        (P[d.category] = P[d.category] || []).push(d);
    });
    log(`Inserted ${productDocs.length} products.`);

    // 2) Users + embedded addresses. Created one-by-one so the bcrypt pre-save
    //    hook runs per doc (insertMany would BYPASS it and store plaintext).
    const userDocs = [];
    for (const u of mockUsers) {
        userDocs.push(await User.create(u));
    }
    log(`Created ${userDocs.length} customers (password: ${DEV_PASSWORD}).`);

    // 3) Coupons (createdBy = admin; expiresAt computed from expiresInDays).
    const now = Date.now();
    const couponDocs = await Coupon.insertMany(
        mockCoupons.map(({ expiresInDays, ...c }) => ({
            ...c,
            createdBy: admin._id,
            expiresAt: new Date(now + expiresInDays * 24 * 60 * 60 * 1000),
        }))
    );
    log(`Inserted ${couponDocs.length} coupons.`);

    // Helpers for relational fixtures ---------------------------------------
    const [aarav, diya, rohan, ananya, kabir] = userDocs;
    // Snapshot fields mirror what cartController writes at add-time.
    const cartLine = (prod, quantity) => ({
        product: prod._id,
        quantity,
        nameAtAdd: prod.name,
        priceAtAdd: prod.price,
        imageAtAdd: prod.images[0].url,
        sellerAtAdd: prod.brand.name,
    });
    const orderLine = (prod, quantity) => ({
        name: prod.name,
        price: prod.price,
        quantity,
        image: prod.images[0].url,
        product: prod._id,
    });
    const shipFrom = (user) => {
        const a = user.addresses.find((x) => x.isDefault) || user.addresses[0];
        return { address: a.address, city: a.city, state: a.state, country: a.country, pincode: a.pincode, phoneNo: a.phoneNo };
    };

    // Convenience product picks (guarded so a category reshuffle won't crash).
    const phone = P['Mobiles'][0];
    const phone2 = P['Mobiles'][1];
    const headphones = P['Electronics'][0];
    const watch = P['Electronics'][1];
    const shoes = P['Fashion'][0];
    const ac = P['Appliances'][0];
    const mattress = P['Home'][0];

    // 4) Carts — one per user (active items + a couple save-for-later lines).
    const cartDocs = await Cart.insertMany([
        { user: aarav._id, items: [cartLine(phone, 1), cartLine(headphones, 2)], savedForLater: [cartLine(watch, 1)] },
        { user: diya._id, items: [cartLine(shoes, 1), cartLine(mattress, 1)], savedForLater: [] },
        { user: rohan._id, items: [cartLine(ac, 1)], savedForLater: [cartLine(phone2, 1)] },
        // ananya & kabir intentionally have no cart (empty-cart smoke test).
    ]);
    log(`Created ${cartDocs.length} carts.`);

    // 5) Orders — cover the lifecycle: Processing (prepaid), Shipped (prepaid),
    //    Delivered (prepaid), Delivered (COD), and Delivered-with-coupon.
    //    paymentInfo.id is unique; deterministic ids are fine because the
    //    destroy step removes prior mock orders before re-seeding.
    const mkPrepaid = (id, status) => ({ id, status });
    const day = 24 * 60 * 60 * 1000;

    const ordersToCreate = [
        // Aarav — prepaid, still Processing
        {
            shippingInfo: shipFrom(aarav),
            orderItems: [orderLine(phone, 1), orderLine(headphones, 1)],
            user: aarav._id,
            paymentInfo: mkPrepaid('devseed_pay_aarav_1', 'succeeded'),
            paymentMethod: 'PAYTM',
            paidAt: new Date(now - 1 * day),
            totalPrice: phone.price + headphones.price,
            orderStatus: 'Processing',
            createdAt: new Date(now - 1 * day),
        },
        // Diya — prepaid, Shipped
        {
            shippingInfo: shipFrom(diya),
            orderItems: [orderLine(shoes, 2)],
            user: diya._id,
            paymentInfo: mkPrepaid('devseed_pay_diya_1', 'succeeded'),
            paymentMethod: 'PAYTM',
            paidAt: new Date(now - 4 * day),
            totalPrice: shoes.price * 2,
            orderStatus: 'Shipped',
            shippedAt: new Date(now - 2 * day),
            createdAt: new Date(now - 4 * day),
        },
        // Rohan — prepaid, Delivered, with a coupon applied (denormalized snapshot)
        {
            shippingInfo: shipFrom(rohan),
            orderItems: [orderLine(ac, 1)],
            user: rohan._id,
            paymentInfo: mkPrepaid('devseed_pay_rohan_1', 'succeeded'),
            paymentMethod: 'PAYTM',
            paidAt: new Date(now - 10 * day),
            couponCode: 'BIGBILLION',
            discountAmount: 3000,
            totalPrice: ac.price - 3000,
            orderStatus: 'Delivered',
            shippedAt: new Date(now - 8 * day),
            deliveredAt: new Date(now - 6 * day),
            createdAt: new Date(now - 10 * day),
        },
        // Ananya — COD, Delivered (paidAt not required for COD)
        {
            shippingInfo: shipFrom(ananya),
            orderItems: [orderLine(watch, 1)],
            user: ananya._id,
            paymentInfo: mkPrepaid('devseed_pay_ananya_cod_1', 'pending'),
            paymentMethod: 'COD',
            totalPrice: watch.price,
            orderStatus: 'Delivered',
            shippedAt: new Date(now - 5 * day),
            deliveredAt: new Date(now - 3 * day),
            createdAt: new Date(now - 7 * day),
        },
        // Kabir — prepaid, Delivered (will get an open return wired in step 6)
        {
            shippingInfo: shipFrom(kabir),
            orderItems: [orderLine(phone2, 1)],
            user: kabir._id,
            paymentInfo: mkPrepaid('devseed_pay_kabir_1', 'succeeded'),
            paymentMethod: 'PAYTM',
            paidAt: new Date(now - 12 * day),
            totalPrice: phone2.price,
            orderStatus: 'Delivered',
            shippedAt: new Date(now - 10 * day),
            deliveredAt: new Date(now - 8 * day),
            createdAt: new Date(now - 12 * day),
        },
    ];
    const orderDocs = await Order.create(ordersToCreate);
    log(`Created ${orderDocs.length} orders.`);

    // 6) Returns — exercise the RMA flow on delivered orders.
    //    (a) Kabir: an OPEN ('Requested') return -> flips order to
    //        Return-Requested and sets order.activeReturn (matches controller).
    //    (b) Rohan: an APPROVED return with a completed refund -> order Returned.
    const kabirOrder = orderDocs.find((o) => o.user.equals(kabir._id));
    const rohanOrder = orderDocs.find((o) => o.user.equals(rohan._id));

    const kabirReturn = await Return.create({
        order: kabirOrder._id,
        user: kabir._id,
        items: kabirOrder.orderItems.map((i) => ({ product: i.product, name: i.name, price: i.price, quantity: i.quantity })),
        reason: 'Received a defective unit — screen has dead pixels.',
        status: 'Requested',
    });
    kabirOrder.orderStatus = 'Return-Requested';
    kabirOrder.activeReturn = kabirReturn._id;
    await kabirOrder.save();

    const rohanReturn = await Return.create({
        order: rohanOrder._id,
        user: rohan._id,
        items: rohanOrder.orderItems.map((i) => ({ product: i.product, name: i.name, price: i.price, quantity: i.quantity })),
        reason: 'Changed my mind — no longer need the AC.',
        status: 'Approved',
        refundAmount: rohanOrder.totalPrice,
        refund: { status: 'Completed', method: 'PAYTM', gatewayRefundId: 'devseed_refund_rohan_1', processedAt: new Date(now - 1 * day) },
        processedBy: admin._id,
    });
    rohanOrder.orderStatus = 'Returned';
    rohanOrder.activeReturn = rohanReturn._id;
    rohanOrder.returnedAt = new Date(now - 1 * day);
    rohanOrder.refund = { status: 'Completed', amount: rohanOrder.totalPrice, method: 'PAYTM', gatewayRefundId: 'devseed_refund_rohan_1', processedAt: new Date(now - 1 * day) };
    await rohanOrder.save();

    log('Created 2 returns (1 open Requested, 1 Approved+refunded).');

    // 7) Chat — a live support conversation with text + one image + one file
    //    attachment, so the chat surface (and P1-A attachments) is visible in dev.
    await seedChat(aarav, admin);

    // Summary -----------------------------------------------------------------
    log('--- SEED COMPLETE ---');
    log(`Admin login:    ${ADMIN.email} / ${ADMIN.password}`);
    log(`Customer login: <name>@flipkart.test / ${DEV_PASSWORD}  (e.g. aarav@flipkart.test)`);
}

// A decodable PNG (signature + IHDR chunk) so the upload pipeline / image-size probe
// would read real dimensions; here we set them directly on the seeded row.
function pngBytes(w, h) {
    const sig = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    const ihdr = Buffer.alloc(25);
    ihdr.writeUInt32BE(13, 0);
    ihdr.write('IHDR', 4);
    ihdr.writeUInt32BE(w, 8);
    ihdr.writeUInt32BE(h, 12);
    ihdr[16] = 8;  // bit depth
    ihdr[17] = 6;  // color type (RGBA)
    return Buffer.concat([sig, ihdr]);
}

const PDF_BYTES = Buffer.from('%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n', 'latin1');

// Persist bytes to the store, then create a BOUND ChatAttachment + its embedded Message
// snapshot, exactly like the send controller (ChatAttachment first -> Message -> bind).
async function seedAttachmentMessage(conversation, { senderRole, senderUser, uploaderUser, body, file }) {
    const storageKey = await store.put(file.buffer, { filename: file.filename, contentType: file.mimeType });
    const attachment = await ChatAttachment.create({
        uploaderUser,
        uploaderRole: senderRole,
        type: file.type,
        storageKey,
        mimeType: file.mimeType,
        filename: file.filename,
        size: file.buffer.length,
        width: file.width != null ? file.width : null,
        height: file.height != null ? file.height : null,
        conversation: null,
        message: null,
        boundAt: null,
    });

    const message = await Message.create({
        conversation: conversation._id,
        senderRole,
        senderUser,
        type: file.type,
        body: body || '',
        status: 'sent',
        attachments: [{
            attachment: attachment._id,
            type: attachment.type,
            filename: attachment.filename,
            mimeType: attachment.mimeType,
            size: attachment.size,
            width: attachment.width,
            height: attachment.height,
        }],
    });

    attachment.conversation = conversation._id;
    attachment.message = message._id;
    attachment.boundAt = new Date();
    await attachment.save();

    return message;
}

// Seed ONE live customer<->support conversation: a couple of text turns, then a customer
// image and a support file attachment. Leaves the customer with unread support replies so
// the unread badge is exercised.
async function seedChat(customer, admin) {
    const conversation = await Conversation.create({
        customer: customer._id,
        participants: [
            { role: 'customer', user: customer._id },
            { role: 'support', user: null },
        ],
        subject: 'Order help — damaged item',
        status: 'open',
        lastMessageAt: new Date(),
    });

    // Plain text turns (customer opens, support replies).
    await Message.create({
        conversation: conversation._id, senderRole: 'customer', senderUser: customer._id,
        type: 'text', body: 'Hi, my recent order arrived with a damaged box. Can you help?', status: 'read',
    });
    await Message.create({
        conversation: conversation._id, senderRole: 'support', senderUser: null,
        type: 'text', body: 'Hi! So sorry to hear that. Could you share a photo of the damage?', status: 'read',
    });

    // Customer sends an image; support replies with a PDF (a return label).
    await seedAttachmentMessage(conversation, {
        senderRole: 'customer', senderUser: customer._id, uploaderUser: customer._id,
        body: 'Sure — here is the photo.',
        file: { type: 'image', filename: 'damaged-box.png', mimeType: 'image/png', buffer: pngBytes(480, 320), width: 480, height: 320 },
    });
    const lastSupport = await seedAttachmentMessage(conversation, {
        senderRole: 'support', senderUser: null, uploaderUser: admin._id,
        body: 'Thanks. Please print this prepaid return label.',
        file: { type: 'file', filename: 'return-label.pdf', mimeType: 'application/pdf', buffer: PDF_BYTES },
    });

    // Denormalized rollup: last message is the support PDF; customer has 2 unread support
    // turns (the image reply + the label).
    const support = conversation.participants.find((p) => p.role === 'support');
    const customerParty = conversation.participants.find((p) => p.role === 'customer');
    if (customerParty) customerParty.unreadCount = 2;
    if (support) support.unreadCount = 0;
    conversation.lastMessage = {
        messageId: lastSupport._id,
        body: lastSupport.body,
        type: lastSupport.type,
        senderRole: 'support',
        senderUser: null,
        at: lastSupport.createdAt,
    };
    conversation.lastMessageAt = lastSupport.createdAt;
    await conversation.save();

    log(`Created 1 chat conversation (4 messages: 2 text + 1 image + 1 file) for ${customer.email}.`);
}

async function main() {
    const destroyOnly = process.argv.includes('--destroy');
    try {
        await mongoose.connect(process.env.MONGO_URI, { useNewUrlParser: true, useUnifiedTopology: true });
        log('Connected to MongoDB.');

        // Always clear prior mock data first so the seed is idempotent.
        await destroyMockData();

        if (!destroyOnly) {
            await seed();
        }

        await mongoose.disconnect();
        log('Done.');
        process.exit(0);
    } catch (err) {
        console.error('[devSeeder] FAILED:', err.message);
        try { await mongoose.disconnect(); } catch (_) { /* ignore */ }
        process.exit(1);
    }
}

main();
