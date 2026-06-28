const ErrorHandler = require('../../utils/errorHandler');

describe('ErrorHandler', () => {
    it('is an Error subclass carrying message and statusCode', () => {
        const err = new ErrorHandler('Not Found', 404);

        expect(err).toBeInstanceOf(Error);
        expect(err).toBeInstanceOf(ErrorHandler);
        expect(err.message).toBe('Not Found');
        expect(err.statusCode).toBe(404);
    });

    it('captures a stack trace', () => {
        const err = new ErrorHandler('boom', 500);

        expect(typeof err.stack).toBe('string');
        expect(err.stack).toContain('boom');
    });

    it('is throwable and catchable with its fields intact', () => {
        expect.assertions(2);
        try {
            throw new ErrorHandler('bad request', 400);
        } catch (e) {
            expect(e.message).toBe('bad request');
            expect(e.statusCode).toBe(400);
        }
    });
});
