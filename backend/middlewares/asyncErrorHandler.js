// Return the promise so the wrapped handler is awaitable (Express ignores the
// return value, but tests and callers can await completion). Rejections are
// still forwarded to the error middleware via .catch(next).
module.exports = errorFunction => (req, res, next) => {
    return Promise.resolve(errorFunction(req, res, next)).catch(next);
}