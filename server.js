// Load & validate environment FIRST — before any module that reads process.env
// at load time (app -> routes -> utils/tokens.js). This must stay the first require.
require('./backend/config/env');

const path = require('path');
const express = require('express');
const app = require('./backend/app');
const connectDatabase = require('./backend/config/database');
const configureCloudinary = require('./backend/config/cloudinary');
const { startChatAttachmentSweep } = require('./backend/jobs/chatAttachmentSweep');
const PORT = process.env.PORT || 4000;

// UncaughtException Error
process.on('uncaughtException', (err) => {
    console.log(`Error: ${err.message}`);
    process.exit(1);
});

connectDatabase();

// Configure Cloudinary (falls back to a local stub when credentials are placeholders)
configureCloudinary();

// F9 P1-A security F2 — start the recurring orphan-GC sweep of never-bound chat
// attachment uploads (self-hosted, in-process). It is internally guarded OFF under
// jest/NODE_ENV==='test', so this call is a no-op in the test harness.
startChatAttachmentSweep();

// deployment
__dirname = path.resolve();
if (process.env.NODE_ENV === 'production') {
    app.use(express.static(path.join(__dirname, '/frontend/build')))

    app.get('*', (req, res) => {
        res.sendFile(path.resolve(__dirname, 'frontend', 'build', 'index.html'))
    });
} else {
    app.get('/', (req, res) => {
        res.send('Server is Running! 🚀');
    });
}

const server = app.listen(PORT, () => {
    console.log(`Server running on http://localhost:${PORT}`)
});

// Unhandled Promise Rejection
process.on('unhandledRejection', (err) => {
    console.log(`Error: ${err.message}`);
    server.close(() => {
        process.exit(1);
    });
});
