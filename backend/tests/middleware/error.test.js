const errorMiddleware = require('../../middlewares/error');

// The error middleware is pure: no DB, no async. Build mock req/res/next and
// feed it fake error objects shaped like the ones Mongoose / jsonwebtoken throw.
function makeRes() {
    return {
        status: jest.fn().mockReturnThis(),
        json: jest.fn().mockReturnThis(),
    };
}

const req = {};
const next = jest.fn();

describe('error middleware', () => {
    it('defaults to 500 / "Internal Server Error" for a bare error', () => {
        const res = makeRes();

        errorMiddleware(new Error(), req, res, next);

        expect(res.status).toHaveBeenCalledWith(500);
        expect(res.json).toHaveBeenCalledWith({
            success: false,
            message: 'Internal Server Error',
        });
    });

    it('preserves an explicit statusCode and message', () => {
        const res = makeRes();
        const err = new Error('Custom failure');
        err.statusCode = 422;

        errorMiddleware(err, req, res, next);

        expect(res.status).toHaveBeenCalledWith(422);
        expect(res.json).toHaveBeenCalledWith({
            success: false,
            message: 'Custom failure',
        });
    });

    it('maps a Mongoose CastError to 400 with the offending path', () => {
        const res = makeRes();
        const err = { name: 'CastError', path: 'id' };

        errorMiddleware(err, req, res, next);

        expect(res.status).toHaveBeenCalledWith(400);
        expect(res.json).toHaveBeenCalledWith({
            success: false,
            message: 'Resource Not Found. Invalid: id',
        });
    });

    it('maps a duplicate key (11000) error to 400 naming the duplicated field', () => {
        const res = makeRes();
        const err = { code: 11000, keyValue: { email: 'x@test.com' } };

        errorMiddleware(err, req, res, next);

        expect(res.status).toHaveBeenCalledWith(400);
        expect(res.json).toHaveBeenCalledWith({
            success: false,
            message: 'Duplicate email entered',
        });
    });

    it('maps a JsonWebTokenError to 401', () => {
        const res = makeRes();
        const err = { name: 'JsonWebTokenError' };

        errorMiddleware(err, req, res, next);

        expect(res.status).toHaveBeenCalledWith(401);
        expect(res.json).toHaveBeenCalledWith({
            success: false,
            message: 'Invalid token. Please Login again',
        });
    });

    it('maps a TokenExpiredError to 401', () => {
        const res = makeRes();
        const err = { name: 'TokenExpiredError' };

        errorMiddleware(err, req, res, next);

        expect(res.status).toHaveBeenCalledWith(401);
        expect(res.json).toHaveBeenCalledWith({
            success: false,
            message: 'Session expired. Please Login again',
        });
    });
});
