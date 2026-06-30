const express = require('express');
const bodyParser = require('body-parser');
const cookieParser = require('cookie-parser');
const errorMiddleware = require('./middlewares/error');
const ErrorHandler = require('./utils/errorHandler');
const { globalLimiter } = require('./middlewares/rateLimit');

const app = express();

// Behind a reverse proxy (Render/Vercel) the client IP is in X-Forwarded-For.
// Without this, every request keys to the proxy's IP and rate limits collapse
// into one shared bucket. Trust exactly one proxy hop.
app.set('trust proxy', 1);

// Environment is loaded & validated by backend/config/env.js, required first in
// the entry point (server.js) before this module — so process.env is fully
// populated here. (Tests inject env via tests/helpers/env.js.) Do NOT load dotenv
// here: it would run after utils/tokens.js has already captured its secrets.

app.use(express.json());
app.use(cookieParser());
app.use(bodyParser.urlencoded({ extended: true }));

// NOTE (F9 P1-A security F1): express-fileupload is deliberately NOT mounted globally.
// It buffers the ENTIRE multipart body into RAM (req.files.file.data) at parse time, so a
// global mount with no size limit lets an unauthenticated N-GB POST to ANY /api/v1 route
// OOM the process — before the global limiter or any route auth can fire. `req.files` is
// used ONLY by the two chat upload handlers (the Cloudinary avatar/product flows base64
// into req.body, not multipart), so the parser is mounted route-level in chatRoute.js,
// AFTER isAuthenticatedUser + chatUploadLimiter and with a hard fileSize cap — see
// backend/routes/chatRoute.js (chatUploadParser).

// Generous catch-all throttle across the whole API surface.
app.use('/api/v1', globalLimiter);

const user = require('./routes/userRoute');
const product = require('./routes/productRoute');
const order = require('./routes/orderRoute');
const payment = require('./routes/paymentRoute');
const cart = require('./routes/cartRoute');
const address = require('./routes/addressRoute');
const coupon = require('./routes/couponRoute');
const returns = require('./routes/returnRoute');
const vault = require('./routes/vaultRoute');
const leads = require('./routes/leadRoute');
const notifications = require('./routes/notificationRoute');
const chat = require('./routes/chatRoute');

app.use('/api/v1', user);
app.use('/api/v1', product);
app.use('/api/v1', order);
app.use('/api/v1', payment);
app.use('/api/v1', cart);
app.use('/api/v1', address);
app.use('/api/v1', coupon);
app.use('/api/v1', returns);
app.use('/api/v1', vault);
app.use('/api/v1', leads);
app.use('/api/v1', notifications);
app.use('/api/v1', chat);

// unknown API route fallback (JSON 404 instead of falling through to the frontend)
app.all('/api/*', (req, res, next) => {
    next(new ErrorHandler(`Route ${req.originalUrl} not found`, 404));
});

// error middleware
app.use(errorMiddleware);

module.exports = app;
