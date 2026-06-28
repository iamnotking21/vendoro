import { useEffect, useRef } from 'react';

// Subscribes the admin dashboard to live order-lifecycle events and invokes
// `onEvent(payload)` on each. `payload.event` is 'order:new' | 'order:updated'
// | 'order:deleted'. The caller decides what to refetch.
//
// Mirrors useOrderStatusStream: EventSource sends the httpOnly `token` cookie
// same-origin (so the admin auth middleware gates the stream), auto-reconnects
// on transient drops, and we add capped backoff for hard failures (e.g. 401).
export default function useAdminOrdersStream(onEvent) {
    const cbRef = useRef(onEvent);
    cbRef.current = onEvent;

    useEffect(() => {
        let es;
        let retry = 0;
        let retryTimer;
        let closed = false;

        const connect = () => {
            es = new EventSource('/api/v1/admin/orders/stream', { withCredentials: true });

            es.addEventListener('orders', (e) => {
                retry = 0;
                try {
                    cbRef.current(JSON.parse(e.data));
                } catch (_) {
                    /* ignore malformed frame */
                }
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
    }, []);
}
