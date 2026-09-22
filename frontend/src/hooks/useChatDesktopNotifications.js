import { useEffect, useRef } from 'react';
import { useSelector } from 'react-redux';
import { selectConversations } from '../reducers/chatReducer';
import { previewText } from '../components/Chat/chatUtils';
import { ensureNotificationPermission, showDesktopNotification } from '../utils/desktopNotify';

// F9 P1-B — desktop notification for a new INCOMING chat message while the tab is not
// focused. Driven off the conversation list's denormalized `lastMessage` (every live
// `message` frame updates it), so it works for ANY conversation, not just the open one.
//
// Discipline:
//   • requests permission once on mount (a no-op if already decided);
//   • PRIMES on first run so the existing newest message never fires a toast on load;
//   • dedups by message id, and ignores the viewer's OWN messages (senderRole === viewerRole);
//   • the visibility gate lives in showDesktopNotification (no toast when the tab is focused).
// A muted conversation already produces no live unread surge for the user; muting the
// desktop toast specifically is a P2 refinement (the in-app badge is still suppressed by
// the server). This hook is intentionally side-effect-only and renders nothing.
export default function useChatDesktopNotifications(viewerRole) {
    const conversations = useSelector(selectConversations);
    const seenRef = useRef({ msgId: null, primed: false });

    useEffect(() => {
        ensureNotificationPermission();
    }, []);

    useEffect(() => {
        // Newest lastMessage across all conversations.
        let newest = null;
        for (const c of conversations || []) {
            const lm = c.lastMessage;
            if (lm && lm.id && lm.at) {
                if (!newest || new Date(lm.at).getTime() > new Date(newest.at).getTime()) {
                    newest = { ...lm, convId: c.id || c._id };
                }
            }
        }
        if (!newest) return;

        // Prime on first observation so we don't toast for already-present history.
        if (!seenRef.current.primed) {
            seenRef.current = { msgId: newest.id, primed: true };
            return;
        }
        if (newest.id === seenRef.current.msgId) return;
        seenRef.current.msgId = newest.id;

        if (newest.senderRole === viewerRole) return; // own message — never notify

        const title = viewerRole === 'support' ? 'New customer message' : 'New message from Support';
        showDesktopNotification(title, {
            body: previewText({ lastMessage: newest }),
            tag: `chat-${newest.convId || ''}`,
        });
    }, [conversations, viewerRole]);
}
