import axios from 'axios';

// Access tokens are short-lived (15m). When one expires the API returns 401;
// this response interceptor transparently calls POST /api/v1/refresh (which
// rotates the refresh cookie and mints a new access cookie) and replays the
// original request. All requests are same-origin with httpOnly cookies, so
// nothing has to be read or attached manually.
//
// Single-flight: many requests can 401 at once (e.g. a page that fires several
// calls). We share ONE in-flight refresh promise so the rotating refresh token
// is consumed exactly once — concurrent refreshes would otherwise present an
// already-rotated token and trip the backend's reuse detection, logging the
// user out.

// Endpoints that must never trigger (or be retried by) the refresh flow.
const AUTH_PATHS = ['/api/v1/refresh', '/api/v1/login', '/api/v1/register'];

let refreshPromise = null;

function runRefresh() {
    if (!refreshPromise) {
        refreshPromise = axios
            .post('/api/v1/refresh')
            .finally(() => {
                refreshPromise = null;
            });
    }
    return refreshPromise;
}

const isAuthPath = (url = '') => AUTH_PATHS.some((p) => url.includes(p));

export default function setupAxios() {
    axios.interceptors.response.use(
        (response) => response,
        async (error) => {
            const { response, config } = error;

            // Only handle a genuine 401 on a real request we haven't already
            // retried, and never for the auth endpoints themselves.
            if (
                !response ||
                response.status !== 401 ||
                !config ||
                config._retry ||
                isAuthPath(config.url)
            ) {
                return Promise.reject(error);
            }

            config._retry = true;

            try {
                await runRefresh();
            } catch (refreshError) {
                // Refresh failed (no/stale session) — surface the original 401.
                return Promise.reject(error);
            }

            // Refresh succeeded; replay the original request with the new cookie.
            return axios(config);
        }
    );
}
