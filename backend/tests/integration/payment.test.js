const { EventEmitter } = require('events');
const request = require('supertest');

// --- Boundary mocks -------------------------------------------------------
// paytmchecksum: the controller calls paytm.generateSignature (returns a Promise)
// and paytm.verifySignature (returns a boolean, used synchronously).
jest.mock('paytmchecksum', () => ({
    generateSignature: jest.fn(),
    verifySignature: jest.fn(),
}));
// node https: paytmResponse fetches Paytm order status via https.request. Stub
// ONLY request() and keep the rest of the module real — mongodb-memory-server
// (the in-memory Mongo behind the test DB) also pulls in https, and a full
// automock would break its binary provisioning.
jest.mock('https', () => {
    const actual = jest.requireActual('https');
    return { ...actual, request: jest.fn() };
});

const app = require('../../app');
const db = require('../helpers/db');
const { createUser, cookieFor } = require('../helpers/factories');

const paytm = require('paytmchecksum');
const https = require('https');
const Payment = require('../../models/paymentModel');

beforeAll(() => db.connect());
afterEach(() => db.clear());
afterAll(() => db.close());

beforeEach(() => {
    // Reset implementation + calls so tests never depend on run order. Sensible
    // defaults below; individual tests override as needed.
    https.request.mockReset();
    paytm.generateSignature.mockResolvedValue('fakehash');
    paytm.verifySignature.mockReturnValue(true);
});

describe('Payment routes', () => {
    // ------------------------------------------------------------------
    // processPayment — POST /api/v1/payment/process  (auth)
    // ------------------------------------------------------------------
    describe('processPayment (POST /api/v1/payment/process)', () => {
        it('400 when amount is missing', async () => {
            const user = await createUser();

            const res = await request(app)
                .post('/api/v1/payment/process')
                .set('Cookie', cookieFor(user))
                .send({ email: 'a@b.com', phoneNo: '9999999999' });

            expect(res.status).toBe(400);
            expect(res.body.message).toBe('Invalid payment amount');
        });

        it('400 when amount is not a number (NaN)', async () => {
            const user = await createUser();

            const res = await request(app)
                .post('/api/v1/payment/process')
                .set('Cookie', cookieFor(user))
                .send({ amount: 'abc' });

            expect(res.status).toBe(400);
            expect(res.body.message).toBe('Invalid payment amount');
        });

        it('400 when amount is <= 0', async () => {
            const user = await createUser();

            const res = await request(app)
                .post('/api/v1/payment/process')
                .set('Cookie', cookieFor(user))
                .send({ amount: -50 });

            expect(res.status).toBe(400);
            expect(res.body.message).toBe('Invalid payment amount');
        });

        it('200 on a valid amount: returns paytmParams including the CHECKSUMHASH', async () => {
            const user = await createUser();
            paytm.generateSignature.mockResolvedValue('signed-checksum-123');

            const res = await request(app)
                .post('/api/v1/payment/process')
                .set('Cookie', cookieFor(user))
                .send({ amount: 1000, email: 'a@b.com', phoneNo: '9999999999' });

            expect(res.status).toBe(200);
            expect(res.body.paytmParams).toBeDefined();
            expect(res.body.paytmParams.CHECKSUMHASH).toBe('signed-checksum-123');
            // Server-side amount is stringified and echoed back; ORDER_ID is generated.
            expect(res.body.paytmParams.TXN_AMOUNT).toBe('1000');
            expect(res.body.paytmParams.ORDER_ID).toMatch(/^oid/);
            expect(res.body.paytmParams.MID).toBe(process.env.PAYTM_MID);
            expect(paytm.generateSignature).toHaveBeenCalledTimes(1);
        });
    });

    // ------------------------------------------------------------------
    // paytmResponse — POST /api/v1/callback  (no auth, gateway callback)
    // ------------------------------------------------------------------
    describe('paytmResponse (POST /api/v1/callback)', () => {
        it('redirects to /payment/failure when the signature does NOT verify', async () => {
            paytm.verifySignature.mockReturnValue(false);

            const res = await request(app)
                .post('/api/v1/callback')
                .send({ CHECKSUMHASH: 'bad', ORDERID: 'oid_x', MID: 'TEST_MID' });

            expect(res.status).toBe(302);
            expect(res.headers.location).toMatch(/\/payment\/failure$/);
            // No gateway status call is made on a mismatch.
            expect(https.request).not.toHaveBeenCalled();
        });

        it('verifies the signature, fetches order status over https, persists, and redirects to /order/:orderId', async () => {
            paytm.verifySignature.mockReturnValue(true);
            paytm.generateSignature.mockResolvedValue('status-checksum');

            // Drive node https.request: invoke the response handler with an
            // EventEmitter, then emit a JSON body + 'end' once the request is sent.
            https.request.mockImplementation((options, handler) => {
                const postRes = new EventEmitter();
                handler(postRes);
                return {
                    write: jest.fn(),
                    end: jest.fn(() => {
                        process.nextTick(() => {
                            postRes.emit(
                                'data',
                                JSON.stringify({
                                    body: {
                                        orderId: 'oid_success_123',
                                        resultInfo: { resultStatus: 'TXN_SUCCESS' },
                                    },
                                })
                            );
                            postRes.emit('end');
                        });
                    }),
                };
            });

            const res = await request(app)
                .post('/api/v1/callback')
                .send({ CHECKSUMHASH: 'good', ORDERID: 'oid_success_123', MID: 'TEST_MID' });

            expect(res.status).toBe(302);
            expect(res.headers.location).toMatch(/\/order\/oid_success_123$/);
            expect(https.request).toHaveBeenCalledTimes(1);
        });
    });

    // ------------------------------------------------------------------
    // getPaymentStatus — GET /api/v1/payment/status/:id  (auth)
    // ------------------------------------------------------------------
    describe('getPaymentStatus (GET /api/v1/payment/status/:id)', () => {
        const paymentFixture = (overrides = {}) => ({
            resultInfo: { resultStatus: 'TXN_SUCCESS', resultCode: '01', resultMsg: 'Txn Success' },
            txnId: 'TXN123',
            bankTxnId: 'BANK123',
            orderId: 'oid_lookup',
            txnAmount: '1000',
            txnType: 'SALE',
            gatewayName: 'HDFC',
            bankName: 'HDFC',
            mid: 'TEST_MID',
            paymentMode: 'UPI',
            refundAmt: '0',
            txnDate: '2026-06-27',
            ...overrides,
        });

        it('404 when no payment exists for the order id', async () => {
            const user = await createUser();

            const res = await request(app)
                .get('/api/v1/payment/status/does_not_exist')
                .set('Cookie', cookieFor(user));

            expect(res.status).toBe(404);
            expect(res.body.message).toBe('Payment Details Not Found');
        });

        it('returns { id, status } for an existing payment', async () => {
            const user = await createUser();
            await Payment.create(paymentFixture({ orderId: 'oid_lookup', txnId: 'TXN999' }));

            const res = await request(app)
                .get('/api/v1/payment/status/oid_lookup')
                .set('Cookie', cookieFor(user));

            expect(res.status).toBe(200);
            expect(res.body.success).toBe(true);
            expect(res.body.txn).toEqual({ id: 'TXN999', status: 'TXN_SUCCESS' });
        });
    });
});
