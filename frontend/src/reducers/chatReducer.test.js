// F9 — chatReducer (pure) unit tests.
//
// The reducer is the WAVE-1 ⇄ WAVE-3 sync keystone: optimistic send + reconcile, the
// SSE-echo-before-201 race, monotonic receipts, ephemeral typing TTL, presence (incl.
// the shared-Support sentinel), and the authoritative conversation list. No React, no
// store — just (state, action) -> state, so these are fast and deterministic.

import { chatReducer, selectTyping, selectSupportOnline, selectPresence } from './chatReducer';
import {
    CHAT_MESSAGES_SUCCESS,
    CHAT_MESSAGE_OPTIMISTIC,
    CHAT_SEND_SUCCESS,
    CHAT_LIST_SUCCESS,
    CHAT_SET_ACTIVE,
    CHAT_LIVE_MESSAGE,
    CHAT_LIVE_RECEIPT,
    CHAT_LIVE_TYPING,
    CHAT_LIVE_PRESENCE,
} from '../constants/chatConstants';

// A Message.serialize()-shaped row.
const msg = (over = {}) => ({
    id: 'm1', conversation: 'conv1', senderRole: 'customer', senderUser: 'u1', type: 'text',
    body: 'hello', status: 'sent', deliveredAt: null, readAt: null, receipts: [],
    createdAt: '2026-06-29T10:00:00.000Z', ...over,
});

const reduceAll = (actions, start) => actions.reduce((s, a) => chatReducer(s, a), start);
const itemsOf = (state, conv = 'conv1') => state.messagesByConv[conv].items;

describe('optimistic send → reconcile', () => {
    it('reconciles the optimistic temp row to the real message by tempId on 201', () => {
        const optimistic = msg({ id: 'temp-1', pending: true, optimistic: true });
        const real = msg({ id: 'real-1' });

        const state = reduceAll([
            { type: CHAT_MESSAGE_OPTIMISTIC, payload: { conversationId: 'conv1', message: optimistic, viewerRole: 'customer' } },
            { type: CHAT_SEND_SUCCESS, payload: { conversationId: 'conv1', message: real, tempId: 'temp-1', viewerRole: 'customer' } },
        ], undefined);

        const items = itemsOf(state);
        expect(items).toHaveLength(1);
        expect(items[0].id).toBe('real-1');
        expect(items[0].pending).toBeUndefined();
        expect(state.sending).toBe(false);
    });

    it('no duplicate when the SSE echo arrives BEFORE the 201 (echo → success)', () => {
        const optimistic = msg({ id: 'temp-1', pending: true });
        const real = msg({ id: 'real-1' });

        const state = reduceAll([
            { type: CHAT_MESSAGE_OPTIMISTIC, payload: { conversationId: 'conv1', message: optimistic, viewerRole: 'customer' } },
            // echo reconciles the pending row to the real id...
            { type: CHAT_LIVE_MESSAGE, payload: { message: real, viewerRole: 'customer' } },
            // ...then the 201 lands with the now-stale tempId
            { type: CHAT_SEND_SUCCESS, payload: { conversationId: 'conv1', message: real, tempId: 'temp-1', viewerRole: 'customer' } },
        ], undefined);

        const items = itemsOf(state);
        expect(items).toHaveLength(1);
        expect(items[0].id).toBe('real-1');
    });

    it('no duplicate when the SSE echo arrives AFTER the 201 (success → echo)', () => {
        const optimistic = msg({ id: 'temp-1', pending: true });
        const real = msg({ id: 'real-1' });

        const state = reduceAll([
            { type: CHAT_MESSAGE_OPTIMISTIC, payload: { conversationId: 'conv1', message: optimistic, viewerRole: 'customer' } },
            { type: CHAT_SEND_SUCCESS, payload: { conversationId: 'conv1', message: real, tempId: 'temp-1', viewerRole: 'customer' } },
            { type: CHAT_LIVE_MESSAGE, payload: { message: real, viewerRole: 'customer' } },
        ], undefined);

        expect(itemsOf(state)).toHaveLength(1);
        expect(itemsOf(state)[0].id).toBe('real-1');
    });
});

describe('receipt application (monotonic, own-outgoing-only)', () => {
    // Seed a bucket: three of the viewer's own (customer) messages + one support message.
    // The support row's id ('a0') sorts BEFORE the watermarks below, so ONLY the
    // sender-role guard (not the id-range test) can be what excludes it.
    const seed = () => chatReducer(undefined, {
        type: CHAT_MESSAGES_SUCCESS,
        payload: {
            conversationId: 'conv1',
            messages: [
                msg({ id: 'a3', senderRole: 'customer', status: 'sent', createdAt: '2026-06-29T10:03:00Z' }),
                msg({ id: 'a2', senderRole: 'customer', status: 'sent', createdAt: '2026-06-29T10:02:00Z' }),
                msg({ id: 'a1', senderRole: 'customer', status: 'sent', createdAt: '2026-06-29T10:01:00Z' }),
                msg({ id: 'a0', senderRole: 'support', status: 'sent', createdAt: '2026-06-29T10:00:30Z' }),
            ],
            nextCursor: null, hasMore: false,
        },
    });

    it('flips the viewer’s own messages up to the read watermark, leaves newer ones', () => {
        const state = chatReducer(seed(), {
            type: CHAT_LIVE_RECEIPT,
            payload: { conversationId: 'conv1', messageId: 'a2', status: 'read', viewerRole: 'customer' },
        });
        const byId = Object.fromEntries(itemsOf(state).map((m) => [m.id, m.status]));
        expect(byId.a1).toBe('read');
        expect(byId.a2).toBe('read');
        expect(byId.a3).toBe('sent'); // beyond the watermark
    });

    it('never flips the OTHER party’s messages (only the viewer’s own outgoing)', () => {
        const state = chatReducer(seed(), {
            type: CHAT_LIVE_RECEIPT,
            payload: { conversationId: 'conv1', messageId: 'a3', status: 'read', viewerRole: 'customer' },
        });
        // 'a0' <= 'a3' (in watermark range) yet stays 'sent' because it is a SUPPORT message.
        const support = itemsOf(state).find((m) => m.id === 'a0');
        expect(support.status).toBe('sent');
    });

    it('never downgrades a tick (read stays read when a delivered receipt arrives)', () => {
        const read = chatReducer(seed(), {
            type: CHAT_LIVE_RECEIPT,
            payload: { conversationId: 'conv1', messageId: 'a3', status: 'read', viewerRole: 'customer' },
        });
        const downgraded = chatReducer(read, {
            type: CHAT_LIVE_RECEIPT,
            payload: { conversationId: 'conv1', messageId: 'a2', status: 'delivered', viewerRole: 'customer' },
        });
        expect(downgraded.messagesByConv.conv1.items.find((m) => m.id === 'a2').status).toBe('read');
    });

    it('is a no-op when the conversation bucket is not loaded', () => {
        const state = chatReducer(undefined, {
            type: CHAT_LIVE_RECEIPT,
            payload: { conversationId: 'ghost', messageId: 'a1', status: 'read', viewerRole: 'customer' },
        });
        expect(state.messagesByConv.ghost).toBeUndefined();
    });
});

describe('typing TTL + presence', () => {
    afterEach(() => jest.useRealTimers());

    it('selectTyping expires the indicator after its TTL', () => {
        jest.useFakeTimers();
        jest.setSystemTime(0);
        const state = chatReducer(undefined, {
            type: CHAT_LIVE_TYPING,
            payload: { conversationId: 'conv1', isTyping: true, userId: null, senderRole: 'support' },
        });
        expect(selectTyping({ chat: state }, 'conv1')).toMatchObject({ isTyping: true });

        jest.setSystemTime(7000); // past the 6s TTL
        expect(selectTyping({ chat: state }, 'conv1')).toBeNull();
    });

    it('isTyping:false clears the indicator immediately', () => {
        const on = chatReducer(undefined, {
            type: CHAT_LIVE_TYPING,
            payload: { conversationId: 'conv1', isTyping: true, userId: 'u1', senderRole: 'customer' },
        });
        const off = chatReducer(on, {
            type: CHAT_LIVE_TYPING,
            payload: { conversationId: 'conv1', isTyping: false, userId: 'u1', senderRole: 'customer' },
        });
        expect(off.typingByConv.conv1).toBeUndefined();
    });

    it('shared-Support presence keys on the "support" sentinel and sets supportOnline', () => {
        const state = chatReducer(undefined, {
            type: CHAT_LIVE_PRESENCE,
            payload: { userId: null, senderRole: 'support', state: 'online', lastSeen: null },
        });
        expect(selectSupportOnline({ chat: state })).toBe(true);
        expect(selectPresence({ chat: state }, null)).toMatchObject({ state: 'online', senderRole: 'support' });
    });

    it('a party going offline clears its lingering typing indicator', () => {
        const typing = chatReducer(undefined, {
            type: CHAT_LIVE_TYPING,
            payload: { conversationId: 'conv1', isTyping: true, userId: null, senderRole: 'support' },
        });
        const offline = chatReducer(typing, {
            type: CHAT_LIVE_PRESENCE,
            payload: { userId: null, senderRole: 'support', state: 'offline', lastSeen: '2026-06-29T10:00:00Z' },
        });
        expect(offline.typingByConv.conv1).toBeUndefined();
        expect(selectSupportOnline({ chat: offline })).toBe(false);
    });
});

describe('conversation list authority + unread bump (CHAT_LIVE_MESSAGE)', () => {
    const listState = (over = {}) => chatReducer(undefined, {
        type: CHAT_LIST_SUCCESS,
        payload: {
            conversations: [
                { id: 'conv1', customer: 'u1', unreadCount: 0, lastMessageAt: '2026-06-29T09:00:00Z', status: 'open', lastMessage: null },
                { id: 'conv2', customer: 'u2', unreadCount: 0, lastMessageAt: '2026-06-29T09:30:00Z', status: 'open', lastMessage: null },
            ],
            nextCursor: null, hasMore: false, ...over,
        },
    });

    it('bumps unread for an incoming message on a NON-active thread and re-floats it to top', () => {
        const withActive = chatReducer(listState(), { type: CHAT_SET_ACTIVE, payload: 'conv2' });
        const incoming = msg({ id: 'x1', conversation: 'conv1', senderRole: 'support', createdAt: '2026-06-29T11:00:00Z' });

        const state = chatReducer(withActive, { type: CHAT_LIVE_MESSAGE, payload: { message: incoming, viewerRole: 'customer' } });

        const row = state.conversations.find((c) => c.id === 'conv1');
        expect(row.unreadCount).toBe(1);
        expect(state.conversations[0].id).toBe('conv1'); // floated to top by activity
        expect(row.lastMessage.body).toBe('hello');
    });

    it('does NOT bump unread when the message lands on the ACTIVE thread', () => {
        const withActive = chatReducer(listState(), { type: CHAT_SET_ACTIVE, payload: 'conv1' });
        const incoming = msg({ id: 'x1', conversation: 'conv1', senderRole: 'support', createdAt: '2026-06-29T11:00:00Z' });
        const state = chatReducer(withActive, { type: CHAT_LIVE_MESSAGE, payload: { message: incoming, viewerRole: 'customer' } });
        expect(state.conversations.find((c) => c.id === 'conv1').unreadCount).toBe(0);
    });

    it('does NOT bump unread for the viewer’s OWN outgoing message', () => {
        const incoming = msg({ id: 'x1', conversation: 'conv1', senderRole: 'customer', createdAt: '2026-06-29T11:00:00Z' });
        const state = chatReducer(listState(), { type: CHAT_LIVE_MESSAGE, payload: { message: incoming, viewerRole: 'customer' } });
        expect(state.conversations.find((c) => c.id === 'conv1').unreadCount).toBe(0);
    });

    it('counts a reconnect-duplicated frame toward unread only ONCE', () => {
        const withActive = chatReducer(listState(), { type: CHAT_SET_ACTIVE, payload: 'conv2' });
        const incoming = msg({ id: 'x1', conversation: 'conv1', senderRole: 'support', createdAt: '2026-06-29T11:00:00Z' });
        const once = chatReducer(withActive, { type: CHAT_LIVE_MESSAGE, payload: { message: incoming, viewerRole: 'customer' } });
        const twice = chatReducer(once, { type: CHAT_LIVE_MESSAGE, payload: { message: incoming, viewerRole: 'customer' } });

        expect(twice.conversations.find((c) => c.id === 'conv1').unreadCount).toBe(1);
        expect(twice.messagesByConv.conv1.items).toHaveLength(1); // de-duped by id in the bucket too
    });

    it('leaves the list unchanged when the message targets a conversation not in the list', () => {
        const before = listState();
        const incoming = msg({ id: 'x1', conversation: 'ghost', senderRole: 'support' });
        const after = chatReducer(before, { type: CHAT_LIVE_MESSAGE, payload: { message: incoming, viewerRole: 'customer' } });
        expect(after.conversations).toEqual(before.conversations);
    });
});
