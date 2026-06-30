import { chatReducer } from './chatReducer';
import {
    CHAT_LIST_SUCCESS,
    CHAT_STATE_SUCCESS,
    CHAT_REMOVE_CONVERSATION,
    CHAT_SET_ACTIVE,
} from '../constants/chatConstants';

// P1-D reducer behaviour: pin floats a row to the top; archive/delete drop a row from the
// list (and close it if active); the management flags ride on the serialized conversation.

const conv = (id, over = {}) => ({
    id, customer: 'u1', status: 'open', lastMessageAt: `2026-06-30T10:0${id.slice(-1)}:00.000Z`,
    unreadCount: 0, pinned: false, archived: false, muted: false, ...over,
});

const withList = (rows) => chatReducer(undefined, { type: CHAT_LIST_SUCCESS, payload: { conversations: rows } });

describe('chatReducer — P1-D conversation management', () => {
    it('floats a pinned conversation above more-recent unpinned ones', () => {
        // c2 is more recent than c1, but c1 is pinned → c1 sorts first.
        const state = withList([conv('c1', { pinned: true, lastMessageAt: '2026-06-30T10:00:00.000Z' }),
            conv('c2', { lastMessageAt: '2026-06-30T12:00:00.000Z' })]);
        expect(state.conversations.map((c) => c.id)).toEqual(['c1', 'c2']);
    });

    it('CHAT_STATE_SUCCESS upserts pin/mute flags and re-sorts pinned-first', () => {
        let state = withList([conv('c1', { lastMessageAt: '2026-06-30T10:00:00.000Z' }),
            conv('c2', { lastMessageAt: '2026-06-30T12:00:00.000Z' })]);
        // pin the older one
        state = chatReducer(state, { type: CHAT_STATE_SUCCESS, payload: { conversation: conv('c1', { pinned: true, lastMessageAt: '2026-06-30T10:00:00.000Z' }) } });
        expect(state.conversations[0].id).toBe('c1');
        expect(state.conversations.find((c) => c.id === 'c1').pinned).toBe(true);
    });

    it('CHAT_STATE_SUCCESS with archived:true drops the row from the default list', () => {
        let state = withList([conv('c1'), conv('c2')]);
        state = chatReducer(state, { type: CHAT_STATE_SUCCESS, payload: { conversation: conv('c1', { archived: true }) } });
        expect(state.conversations.map((c) => c.id)).toEqual(['c2']);
    });

    it('archiving the ACTIVE conversation also closes it', () => {
        let state = withList([conv('c1'), conv('c2')]);
        state = chatReducer(state, { type: CHAT_SET_ACTIVE, payload: 'c1' });
        state = chatReducer(state, { type: CHAT_STATE_SUCCESS, payload: { conversation: conv('c1', { archived: true }) } });
        expect(state.activeId).toBeNull();
        expect(state.conversations.map((c) => c.id)).toEqual(['c2']);
    });

    it('CHAT_REMOVE_CONVERSATION (delete-for-me) drops the row, its bucket, and clears active', () => {
        let state = withList([conv('c1'), conv('c2')]);
        state = chatReducer(state, { type: CHAT_SET_ACTIVE, payload: 'c1' });
        state.messagesByConv.c1 = { items: [{ id: 'm1' }], loading: false, loadingOlder: false, error: null, cursor: null, hasMore: false };
        state = chatReducer(state, { type: CHAT_REMOVE_CONVERSATION, payload: { conversationId: 'c1' } });
        expect(state.conversations.map((c) => c.id)).toEqual(['c2']);
        expect(state.messagesByConv.c1).toBeUndefined();
        expect(state.activeId).toBeNull();
    });
});
