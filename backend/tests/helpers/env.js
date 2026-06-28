// Runs before any application module is imported (jest `setupFiles`).
// Models/middleware read these at require-time, so they must exist up front.
// dotenv (called in app.js) does NOT override already-set vars, so these win.
process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = 'test_jwt_secret_value';
process.env.JWT_EXPIRE = '5d';
process.env.COOKIE_EXPIRE = '5';

// SendGrid (sendEmail is globally mocked in setup.js, but keep vars defined)
process.env.SENDGRID_API_KEY = 'SG.test-key';
process.env.SENDGRID_RESET_TEMPLATEID = 'tmpl_reset_test';
process.env.SENDGRID_ORDER_TEMPLATEID = 'tmpl_order_test';

// Paytm (paymentController). Tests mock the checksum/https boundary.
process.env.PAYTM_MID = 'TEST_MID';
process.env.PAYTM_MERCHANT_KEY = 'TEST_MERCHANT_KEY';
process.env.PAYTM_WEBSITE = 'WEBSTAGING';
process.env.PAYTM_CHANNEL_ID = 'WEB';
process.env.PAYTM_INDUSTRY_TYPE_ID = 'Retail';
process.env.FRONTEND_URL = 'http://localhost:3000';

// Rate limiting is off by default in tests so unrelated suites can hammer
// endpoints without tripping 429s. The dedicated rateLimit suite toggles this
// flag per request to exercise the limiter.
process.env.DISABLE_RATE_LIMIT = 'true';
