// setupFilesAfterEnv — applied per test file.
// Mock the SendGrid boundary globally so no suite sends real email.
// Suites can override per-test, e.g. sendEmail.mockRejectedValueOnce(new Error('x')).
jest.mock('../utils/sendEmail', () => jest.fn().mockResolvedValue(undefined));
