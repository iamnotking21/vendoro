// Backend (Node/Express + Mongoose) test config.
// The frontend uses CRA's own runner (`npm test --prefix frontend`).
module.exports = {
    testEnvironment: 'node',
    roots: ['<rootDir>/backend'],
    testMatch: ['**/tests/**/*.test.js'],
    // env.js sets process.env BEFORE any app module (models read JWT_SECRET at import).
    setupFiles: ['<rootDir>/backend/tests/helpers/env.js'],
    // setup.js mocks external boundaries (SendGrid) for every suite.
    setupFilesAfterEnv: ['<rootDir>/backend/tests/setup.js'],
    testTimeout: 60000,
    clearMocks: true,
    // Each *.test.js file owns its own in-memory Mongo; run files serially-ish is fine.
    forceExit: true,
};
