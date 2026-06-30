import { chatReducer } from './chatReducer';
import {
    CHAT_LIST_SUCCESS,
    CHAT_MESSAGES_SUCCESS,
    CHAT_LIVE_MESSAGE_UPDATE,
} from '../constants/chatConstants';

// P2 message_update reducer: merges an existing message in place (reactions), never bumps
// the conversation list / unread, and no-ops when the message isn't loaded.

const baseMsg = (over = {}) => ({
    id: 'm1', conversation: 'c1', senderRole: 'support', senderUser: null,
    type: 'text', body: 'hi', status: 'sent', reactions: [],
    createdAt: '2026-06-30T10:00:00.000Z', ...over,
});

const seed = () => {
    let state = chatReducer(undefined, {
        type: CHAT_LIST_SUCCESS,
        payload: { conversations: [{ id: 'c1', customer: 'u1', status: 'open', lastMessageAt: '2026-06-30T10:00:00.000Z', unreadCount: 0 }] },
    });
    state = chatReducer(state, {
        type: CHAT_MESSAGES_SUCCESS,
        payload: { conversationId: 'c1', messages: [baseMsg()], nextCursor: null, hasMore: false },
    });
    return state;
};

describe('chatReducer — P2 message_update (reactions)', () => {
    it('merges reactions into the loaded message without touching the list/unread', () => {
        let state = seed();
        const before = state.conversations;
        state = chatReducer(state, {
            type: CHAT_LIVE_MESSAGE_UPDATE,
            payload: { message: baseMsg({ reactions: [{ role: 'customer', user: 'u1', emoji: '👍' }] }) },
        });
        const msg = state.messagesByConv.c1.items.find((m) => m.id === 'm1');
        expect(msg.reactions).toEqual([{ role: 'customer', user: 'u1', emoji: '👍' }]);
        expect(state.conversations).toBe(before); // list reference untouched (no bump)
    });

    it('does not downgrade the delivery status on merge', () => {
        let state = seed();
        // mark the loaded message read first
        state.messagesByConv.c1.items[0].status = 'read';
        state = chatReducer(state, {
            type: CHAT_LIVE_MESSAGE_UPDATE,
            payload: { message: baseMsg({ status: 'sent', reactions: [{ role: 'support', user: null, emoji: '❤️' }] }) },
        });
        const msg = state.messagesByConv.c1.items[0];
        expect(msg.status).toBe('read');                 // monotonic — not downgraded
        expect(msg.reactions[0].emoji).toBe('❤️');        // but reactions still merged
    });

    it('is a no-op when the message (or bucket) is not loaded', () => {
        let state = seed();
        const updated = chatReducer(state, {
            type: CHAT_LIVE_MESSAGE_UPDATE,
            payload: { message: baseMsg({ id: 'mX' }) }, // not in the bucket
        });
        expect(updated).toBe(state);
    });
});
