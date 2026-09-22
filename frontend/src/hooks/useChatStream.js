import { useEffect } from 'react';
import { useDispatch, useSelector } from 'react-redux';
import { ticketLiveUpdate } from '../actions/supportAction';
import {
    chatLiveMessage,
    chatLiveMessageUpdate,
    chatLiveReceipt,
    chatLiveTyping,
    chatLivePresence,
    setSupportPresence,
} from '../actions/chatAction';

// Page-scoped live updates over the user's existing per-user SSE channel
// (GET /api/v1/notifications/stream — same-origin EventSource, httpOnly cookie
// auth, capped-backoff auto-reconnect). It now multiplexes TWO live surfaces on
// the ONE EventSource:
//
//   1. Legacy `chat` (SupportTicket)  — unchanged, dispatched into the `support`
//      slice via ticketLiveUpdate. Preserved verbatim so the two coexist.
//   2. F9 live chat (frozen realtime contract) — four named events dispatched
//      into the `chat` slice:
//        • message  → append/merge into the right conversation + bump the list
//        • receipt  → flip own messages' tick sent→delivered→read by watermark
//        • typing   → set a per-conversation typing flag with a ~6s client TTL
//        • presence → update a userId's online/away/offline (+ shared Support)
//      plus the `ready` snapshot which carries `supportOnline` for the customer.
//
// `viewerRole` (customer vs. shared-support) is derived from the signed-in user
// so the reducer can target unread bumps and receipt watermarks correctly.
//
// Resilience (realtime contract §8): frames are idempotent on the client
// (message dedupes by id; receipts are monotonic), and a frame missed during a
// drop self-heals on reconnect because the page refetches the list + open
// thread. The connect/backoff/cleanup machinery is untouched.
export default function useChatStream() {
    const dispatch = useDispatch();
    const { isAuthenticated, user } = useSelector((state) => state.user);
    const viewerRole = user?.role === 'admin' ? 'support' : 'customer';

    useEffect(() => {
        if (!isAuthenticated) return undefined;

        let es;
        let retry = 0;
        let retryTimer;
        let closed = false;
        // Per-conversation typing auto-expire timers (the stuck-indicator fix):
        // a `typing:true` with no refreshing frame self-clears after ~6s.
        const typingTimers = {};

        const clearTypingTimer = (convId) => {
            if (typingTimers[convId]) {
                clearTimeout(typingTimers[convId]);
                delete typingTimers[convId];
            }
        };

        const parse = (e) => {
            try {
                return JSON.parse(e.data);
            } catch (_) {
                return null;
            }
        };

        const connect = () => {
            es = new EventSource('/api/v1/notifications/stream', { withCredentials: true });

            // Connect snapshot: customer learns shared-Support presence immediately.
            es.addEventListener('ready', (e) => {
                retry = 0;
                const data = parse(e);
                if (data && typeof data.supportOnline === 'boolean') {
                    dispatch(setSupportPresence(data.supportOnline));
                }
            });

            // (1) Legacy SupportTicket live update — preserved exactly.
            es.addEventListener('chat', (e) => {
                retry = 0;
                const data = parse(e);
                if (data) dispatch(ticketLiveUpdate(data));
            });

            // (2a) New message — byte-identical to the REST Message.serialize().
            es.addEventListener('message', (e) => {
                retry = 0;
                const data = parse(e);
                if (data) dispatch(chatLiveMessage(data, viewerRole));
            });

            // (2a′) Message update (P2) — an existing message changed (reactions/edit/delete).
            es.addEventListener('message_update', (e) => {
                retry = 0;
                const data = parse(e);
                if (data) dispatch(chatLiveMessageUpdate(data));
            });

            // (2b) Receipt watermark — flip our own sent messages' tick.
            es.addEventListener('receipt', (e) => {
                retry = 0;
                const data = parse(e);
                if (data) dispatch(chatLiveReceipt(data, viewerRole));
            });

            // (2c) Typing — set the flag and (re)arm the ~6s auto-expire.
            es.addEventListener('typing', (e) => {
                retry = 0;
                const data = parse(e);
                if (!data) return;
                dispatch(chatLiveTyping(data));
                const convId = data.conversationId;
                clearTypingTimer(convId);
                if (data.isTyping) {
                    typingTimers[convId] = setTimeout(() => {
                        dispatch(chatLiveTyping({ ...data, isTyping: false }));
                        delete typingTimers[convId];
                    }, 6000);
                }
            });

            // (2d) Presence — online/away/offline (+ shared-Support aggregate).
            es.addEventListener('presence', (e) => {
                retry = 0;
                const data = parse(e);
                if (data) dispatch(chatLivePresence(data));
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
            Object.values(typingTimers).forEach(clearTimeout);
            if (es) es.close();
        };
        // Depend on user?._id, not the whole `user` object: a profile refetch that
        // changes the object reference would otherwise tear down + reopen the EventSource,
        // flapping presence offline→online in the support inbox. Identity changes (a
        // different user) still reconnect via the id.
    }, [isAuthenticated, user?._id, viewerRole, dispatch]);
}
