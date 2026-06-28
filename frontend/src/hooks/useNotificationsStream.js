import { useEffect, useRef, useState } from 'react';
import { useDispatch, useSelector } from 'react-redux';
import axios from 'axios';
import { setUnreadCount, notificationReceived } from '../actions/notificationAction';

// Subscribes to the user's live notification stream and keeps the unread badge
// fresh. Mirrors useOrderStatusStream (same-origin EventSource, cookie auth,
// named-event listeners, capped exponential backoff on hard failure) with two
// additions specific to notifications:
//
//   1. It is gated on `isAuthenticated` — no stream, no poll, nothing for a
//      logged-out user (the cookie wouldn't authorize the stream anyway).
//   2. On a hard disconnect it falls back to polling GET /unread-count so the
//      badge keeps updating while the SSE transport is down; the poll is torn
//      down the moment a `ready`/`unread` event proves the stream is healthy.
//
// SSE is a hint, REST is the source of truth: `ready`/`unread` carry an absolute
// count (self-healing on a missed event) and the feed page refetches the list.
// We also bridge events into redux (slice `notifications`) so the bell badge and
// the feed stay consistent with mark-read actions from anywhere in the tree.
export default function useNotificationsStream() {
    const dispatch = useDispatch();
    const { isAuthenticated } = useSelector((state) => state.user);

    // Locally exposed for any consumer that wants them directly (the bell reads
    // the badge from redux so it also reflects mark-read, but `latest` is handy
    // for one-shot reactions like a toast/animation on a new arrival).
    const [unreadCount, setLocalUnread] = useState(0);
    const [latest, setLatest] = useState(null);

    useEffect(() => {
        if (!isAuthenticated) return undefined;

        let es;
        let retry = 0;
        let retryTimer;
        let pollTimer;
        let closed = false;

        const applyCount = (c) => {
            if (typeof c !== 'number') return;
            setLocalUnread(c);
            dispatch(setUnreadCount(c));
        };

        const startPolling = () => {
            if (pollTimer) return; // already polling
            const poll = async () => {
                try {
                    const { data } = await axios.get('/api/v1/notifications/unread-count');
                    if (!closed) applyCount(data.unreadCount);
                } catch (_) {
                    /* keep polling; transient */
                }
            };
            poll(); // immediate, don't wait a full interval for the first value
            pollTimer = setInterval(poll, 30000);
        };

        const stopPolling = () => {
            clearInterval(pollTimer);
            pollTimer = undefined;
        };

        const connect = () => {
            es = new EventSource('/api/v1/notifications/stream', { withCredentials: true });

            // Snapshot on connect — also reconciles after a reconnect gap.
            es.addEventListener('ready', (e) => {
                retry = 0;
                stopPolling();
                try {
                    applyCount(JSON.parse(e.data).unreadCount);
                } catch (_) { /* ignore malformed frame */ }
            });

            // A new notification — prepend to the feed and bump unread (reducer
            // de-dupes against the next REST refetch).
            es.addEventListener('notification', (e) => {
                retry = 0;
                try {
                    const n = JSON.parse(e.data);
                    setLatest(n);
                    dispatch(notificationReceived(n));
                } catch (_) { /* ignore malformed frame */ }
            });

            // Absolute unread total changed (read-elsewhere, read-all on another tab).
            es.addEventListener('unread', (e) => {
                retry = 0;
                stopPolling();
                try {
                    const d = JSON.parse(e.data);
                    // Contract says `{ count }`; tolerate `{ unreadCount }` too.
                    applyCount(typeof d.count === 'number' ? d.count : d.unreadCount);
                } catch (_) { /* ignore malformed frame */ }
            });

            es.onerror = () => {
                // EventSource auto-reconnects on transient drops; on a hard error
                // it stays CLOSED. Fall back to polling for the badge and drive
                // our own capped backoff reconnect.
                es.close();
                if (closed) return;
                startPolling();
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
            stopPolling();
            if (es) es.close();
        };
    }, [isAuthenticated, dispatch]);

    return { unreadCount, latest };
}
