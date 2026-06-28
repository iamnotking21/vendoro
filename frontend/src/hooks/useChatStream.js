import { useEffect } from 'react';
import { useDispatch, useSelector } from 'react-redux';
import { ticketLiveUpdate } from '../actions/supportAction';

// Page-scoped live updates for "My Chats". Subscribes to the user's existing
// per-user SSE channel (GET /notifications/stream — same-origin EventSource,
// httpOnly cookie auth, auto-reconnect) and listens ONLY for the named `chat`
// event the support producers emit on a support reply / status change. Each
// frame carries the full updated ticket, which we push into the `support` slice.
//
// Mirrors useOrderStatusStream's shape (page-scoped, capped backoff reconnect).
// The frame is a live hint; the reducer's mergeIntoList keeps the list/thread
// authoritative, and a reconnect simply resumes — the open thread is also re-
// fetched by the page on mount, so a missed frame self-heals.
export default function useChatStream() {
    const dispatch = useDispatch();
    const { isAuthenticated } = useSelector((state) => state.user);

    useEffect(() => {
        if (!isAuthenticated) return undefined;

        let es;
        let retry = 0;
        let retryTimer;
        let closed = false;

        const connect = () => {
            es = new EventSource('/api/v1/notifications/stream', { withCredentials: true });

            es.addEventListener('chat', (e) => {
                retry = 0;
                try {
                    dispatch(ticketLiveUpdate(JSON.parse(e.data)));
                } catch (_) { /* ignore malformed frame */ }
            });

            es.onerror = () => {
                es.close();
                if (closed) return;
                retry = Math.min(retry + 1, 6);
                const delay = Math.min(1000 * 2 ** retry, 30000); // cap 30s
                retryTimer = setTimeout(() => {
                    if (!closed) connect();
                }, delay);
            };
        };

        connect();

        return () => {
            closed = true;
            clearTimeout(retryTimer);
            if (es) es.close();
        };
    }, [isAuthenticated, dispatch]);
}
