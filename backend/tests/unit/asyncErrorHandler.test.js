const asyncErrorHandler = require('../../middlewares/asyncErrorHandler');

describe('asyncErrorHandler', () => {
    const req = {};
    const res = {};

    it('invokes the wrapped fn with (req, res, next) and does not call next on success', async () => {
        const next = jest.fn();
        const handler = jest.fn().mockResolvedValue('ok');

        const wrapped = asyncErrorHandler(handler);
        await wrapped(req, res, next);

        expect(handler).toHaveBeenCalledTimes(1);
        expect(handler).toHaveBeenCalledWith(req, res, next);
        expect(next).not.toHaveBeenCalled();
    });

    it('forwards a rejected promise to next', async () => {
        const next = jest.fn();
        const error = new Error('async boom');
        const handler = jest.fn().mockRejectedValue(error);

        const wrapped = asyncErrorHandler(handler);
        await wrapped(req, res, next);

        expect(next).toHaveBeenCalledTimes(1);
        expect(next).toHaveBeenCalledWith(error);
    });
});
