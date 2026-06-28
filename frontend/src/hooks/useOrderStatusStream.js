import { useEffect, useRef } from 'react';

// Subscribes to live order-status pushes for `orderId` and invokes `onStatus`
// with each { orderStatus, shippedAt, deliveredAt, createdAt } payload.
//
// EventSource handles auth automatically — the httpOnly `token` cookie is sent
// same-origin — and natively auto-reconnects on transport drops. We layer a
// capped exponential backoff on top for hard failures (e.g. auth expiry -> 401,
// which surfaces as onerror without a built-in retry).
export default function useOrderStatusStream(orderId, onStatus) {
    // Keep the latest callback without resubscribing on every render.
    const cbRef = useRef(onStatus);
    cbRef.current = onStatus;

    useEffect(() => {
        if (!orderId) return undefined;

        let es;
        let retry = 0;
        let retryTimer;
        let closed = false;

        const connect = () => {
            es = new EventSource(`/api/v1/order/${orderId}/stream`, { withCredentials: true });

            es.addEventListener('status', (e) => {
                retry = 0; // a healthy message resets backoff
                try {
                    cbRef.current(JSON.parse(e.data));
                } catch (_) {
                    /* ignore malformed frame */
                }
            });

            es.onerror = () => {
                // EventSource auto-reconnects on transient drops, but on a hard
                // error it stays CLOSED — drive our own capped backoff retry.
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
    }, [orderId]);
}
