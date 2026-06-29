const express = require('express');
const bodyParser = require('body-parser');
const cookieParser = require('cookie-parser');
const fileUpload = require('express-fileupload');
const errorMiddleware = require('./middlewares/error');
const ErrorHandler = require('./utils/errorHandler');
const { globalLimiter } = require('./middlewares/rateLimit');

const app = express();

// Behind a reverse proxy (Render/Vercel) the client IP is in X-Forwarded-For.
// Without this, every request keys to the proxy's IP and rate limits collapse
// into one shared bucket. Trust exactly one proxy hop.
app.set('trust proxy', 1);

// config
if (process.env.NODE_ENV !== 'production') {
    require('dotenv').config({ path: 'backend/config/config.env' });
}

app.use(express.json());
app.use(cookieParser());
app.use(bodyParser.urlencoded({ extended: true }));
app.use(fileUpload());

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
