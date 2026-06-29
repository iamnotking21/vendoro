import axios from 'axios';
import {
    CHAT_LIST_REQUEST,
    CHAT_LIST_SUCCESS,
    CHAT_LIST_FAIL,
    CHAT_LIST_MORE_REQUEST,
    CHAT_LIST_MORE_SUCCESS,
    CHAT_LIST_MORE_FAIL,
    CHAT_SET_SEARCH,
    CHAT_SET_STATUS_FILTER,
    CHAT_CREATE_REQUEST,
    CHAT_CREATE_SUCCESS,
    CHAT_CREATE_FAIL,
    CHAT_CONVERSATION_REQUEST,
    CHAT_CONVERSATION_SUCCESS,
    CHAT_CONVERSATION_FAIL,
    CHAT_SET_ACTIVE,
    CHAT_CLEAR_ACTIVE,
    CHAT_MESSAGES_REQUEST,
    CHAT_MESSAGES_SUCCESS,
    CHAT_MESSAGES_FAIL,
    CHAT_MESSAGES_OLDER_REQUEST,
    CHAT_MESSAGES_OLDER_SUCCESS,
    CHAT_MESSAGES_OLDER_FAIL,
    CHAT_MESSAGE_OPTIMISTIC,
    CHAT_SEND_SUCCESS,
    CHAT_SEND_FAIL,
    CHAT_MESSAGE_REMOVE,
    CHAT_READ_SUCCESS,
    CHAT_READ_FAIL,
    CHAT_UPDATE_REQUEST,
    CHAT_UPDATE_SUCCESS,
    CHAT_UPDATE_FAIL,
    CHAT_REPORT_REQUEST,
    CHAT_REPORT_SUCCESS,
    CHAT_REPORT_FAIL,
    CHAT_LIVE_MESSAGE,
    CHAT_LIVE_RECEIPT,
    CHAT_LIVE_TYPING,
    CHAT_LIVE_PRESENCE,
    CLEAR_CHAT_ERRORS,
} from '../constants/chatConstants';

/* ============================================================================
 *  CHAT ACTIONS — bind to the FROZEN REST contract (docs/F9-chat-api-contract).
 *
 *  All requests are SAME-ORIGIN; the httpOnly access/refresh cookies carry auth
 *  (SameSite=Lax, same-origin deploy) — NEVER a token in JS, never withCredentials
 *  gymnastics, matching supportAction.js.
 *
 *  Customer and support(admin) share ONE reducer; thunks are parameterized by
 *  `scope`:  'customer' → /api/v1/chat/...   |   'admin' → /api/v1/admin/chat/...
 *  The serialized resource shapes are identical on both sides (the only
 *  difference is which party's `unreadCount` the server fills in — §9-C), so the
 *  reducer is scope-agnostic.
 * ========================================================================== */

const base = (scope) => (scope === 'admin' ? '/api/v1/admin/chat' : '/api/v1/chat');

// 'customer' app renders as the customer party; the admin app is the shared
// 'support' party (senderUser:null). Used for optimistic attribution + receipt
// watermark targeting.
export const viewerRoleFor = (scope) => (scope === 'admin' ? 'support' : 'customer');

const errMsg = (error) => error.response?.data?.message;

const buildListQuery = ({ status, search, limit, cursor } = {}) => {
    const q = new URLSearchParams();
    if (status) q.set('status', status);
    if (search) q.set('search', search);
    if (limit) q.set('limit', String(limit));
    if (cursor) q.set('cursor', cursor);
    const s = q.toString();
    return s ? `?${s}` : '';
};

// --- Conversation list (§3.2 / §4.1) ----------------------------------------
export const listConversations = (params = {}, scope = 'customer') => async (dispatch) => {
    try {
        dispatch({ type: CHAT_LIST_REQUEST });
        const { data } = await axios.get(`${base(scope)}/conversations${buildListQuery(params)}`);
        dispatch({
            type: CHAT_LIST_SUCCESS,
            payload: { conversations: data.conversations, nextCursor: data.nextCursor, hasMore: data.hasMore },
        });
        return data;
    } catch (error) {
        dispatch({ type: CHAT_LIST_FAIL, payload: errMsg(error) });
    }
};

// Append the next cursor page (support inbox infinite scroll). Pass the current
// listCursor from state as `cursor`.
export const loadMoreConversations = (params = {}, scope = 'customer') => async (dispatch) => {
    try {
        dispatch({ type: CHAT_LIST_MORE_REQUEST });
        const { data } = await axios.get(`${base(scope)}/conversations${buildListQuery(params)}`);
        dispatch({
            type: CHAT_LIST_MORE_SUCCESS,
            payload: { conversations: data.conversations, nextCursor: data.nextCursor, hasMore: data.hasMore },
        });
        return data;
    } catch (error) {
        dispatch({ type: CHAT_LIST_MORE_FAIL, payload: errMsg(error) });
    }
};

export const setChatSearch = (q) => (dispatch) => dispatch({ type: CHAT_SET_SEARCH, payload: q });
export const setChatStatusFilter = (s) => (dispatch) =>
    dispatch({ type: CHAT_SET_STATUS_FILTER, payload: s });

// --- Find-or-create my open conversation (customer only, §3.1) --------------
// 200 (existing) and 201 (created) are handled identically by the reducer.
export const startConversation = (payload = {}) => async (dispatch) => {
    try {
        dispatch({ type: CHAT_CREATE_REQUEST });
        const { data } = await axios.post('/api/v1/chat/conversations', payload);
        dispatch({ type: CHAT_CREATE_SUCCESS, payload: data.conversation });
        return data.conversation;
    } catch (error) {
        dispatch({ type: CHAT_CREATE_FAIL, payload: errMsg(error) });
        throw error;
    }
};

// --- Get one conversation (§3.3 / §4.2) -------------------------------------
export const getConversation = (id, scope = 'customer') => async (dispatch) => {
    try {
        dispatch({ type: CHAT_CONVERSATION_REQUEST });
        const { data } = await axios.get(`${base(scope)}/conversations/${id}`);
        dispatch({ type: CHAT_CONVERSATION_SUCCESS, payload: data.conversation });
        return data.conversation;
    } catch (error) {
        dispatch({ type: CHAT_CONVERSATION_FAIL, payload: errMsg(error) });
    }
};

export const setActiveConversation = (id) => (dispatch) =>
    dispatch({ type: CHAT_SET_ACTIVE, payload: id });
export const clearActiveConversation = () => (dispatch) => dispatch({ type: CHAT_CLEAR_ACTIVE });

// --- Message history (§3.4 / §4.3) ------------------------------------------
// Newest page (replaces the bucket). Server returns newest-first; the reducer
// reverses to render order and stores `nextCursor` for loading older.
export const loadMessages = (id, params = {}, scope = 'customer') => async (dispatch) => {
    try {
        dispatch({ type: CHAT_MESSAGES_REQUEST, payload: { conversationId: id } });
        const q = new URLSearchParams();
        if (params.limit) q.set('limit', String(params.limit));
        const { data } = await axios.get(
            `${base(scope)}/conversations/${id}/messages${q.toString() ? `?${q}` : ''}`
        );
        dispatch({
            type: CHAT_MESSAGES_SUCCESS,
            payload: {
                conversationId: id,
                messages: data.messages,
                nextCursor: data.nextCursor,
                hasMore: data.hasMore,
            },
        });
        return data;
    } catch (error) {
        dispatch({ type: CHAT_MESSAGES_FAIL, payload: { conversationId: id, error: errMsg(error) } });
    }
};

// Older page — pass the bucket's current `cursor` (a Message _id). Prepended.
export const loadOlderMessages = (id, cursor, params = {}, scope = 'customer') => async (dispatch) => {
    try {
        dispatch({ type: CHAT_MESSAGES_OLDER_REQUEST, payload: { conversationId: id } });
        const q = new URLSearchParams();
        q.set('cursor', cursor);
        if (params.limit) q.set('limit', String(params.limit));
        const { data } = await axios.get(`${base(scope)}/conversations/${id}/messages?${q}`);
        dispatch({
            type: CHAT_MESSAGES_OLDER_SUCCESS,
            payload: {
                conversationId: id,
                messages: data.messages,
                nextCursor: data.nextCursor,
                hasMore: data.hasMore,
            },
        });
        return data;
    } catch (error) {
        dispatch({
            type: CHAT_MESSAGES_OLDER_FAIL,
            payload: { conversationId: id, error: errMsg(error) },
        });
    }
};

// --- Send a message (§3.5 / §4.4): optimistic add → reconcile on 201 --------
let tempSeq = 0;
const makeTempId = () => `temp-${Date.now()}-${(tempSeq += 1)}`;

export const sendMessage = (id, body, scope = 'customer') => async (dispatch, getState) => {
    const viewerRole = viewerRoleFor(scope);
    const me = getState().user?.user || {};
    const senderUser = scope === 'admin' ? null : me._id || me.id || null;
    const tempId = makeTempId();
    const nowIso = new Date().toISOString();

    // Optimistic row — shaped like Message.serialize() (schema §3) plus markers.
    const optimistic = {
        id: tempId,
        conversation: id,
        senderRole: viewerRole,
        senderUser,
        type: 'text',
        body,
        status: 'sent',
        deliveredAt: null,
        readAt: null,
        receipts: [],
        replyTo: null,
        attachments: [],
        reactions: [],
        editedAt: null,
        deletedForEveryone: false,
        createdAt: nowIso,
        updatedAt: nowIso,
        optimistic: true,
        pending: true,
    };
    dispatch({
        type: CHAT_MESSAGE_OPTIMISTIC,
        payload: { conversationId: id, message: optimistic, viewerRole },
    });

    try {
        const { data } = await axios.post(`${base(scope)}/conversations/${id}/messages`, { body });
        dispatch({
            type: CHAT_SEND_SUCCESS,
            payload: { conversationId: id, tempId, message: data.message, viewerRole },
        });
        return data.message;
    } catch (error) {
        dispatch({
            type: CHAT_SEND_FAIL,
            payload: { conversationId: id, tempId, error: errMsg(error) },
        });
        throw error;
    }
};

// Discard a failed optimistic row (e.g. user dismisses a send that 4xx'd).
export const discardMessage = (conversationId, messageId) => (dispatch) =>
    dispatch({ type: CHAT_MESSAGE_REMOVE, payload: { conversationId, messageId } });

// Re-send a previously-failed optimistic message: drop the failed row, send anew.
export const retryMessage = (conversationId, messageId, body, scope = 'customer') => (dispatch) => {
    dispatch({ type: CHAT_MESSAGE_REMOVE, payload: { conversationId, messageId } });
    return dispatch(sendMessage(conversationId, body, scope));
};

// --- Mark read (§3.6 / §4.5) ------------------------------------------------
export const markRead = (id, upToMessageId, scope = 'customer') => async (dispatch) => {
    try {
        const body = upToMessageId ? { upToMessageId } : {};
        const { data } = await axios.post(`${base(scope)}/conversations/${id}/read`, body);
        dispatch({
            type: CHAT_READ_SUCCESS,
            payload: {
                conversation: data.conversation,
                unreadCount: data.unreadCount,
                lastReadMessageId: data.lastReadMessageId,
            },
        });
        return data;
    } catch (error) {
        dispatch({ type: CHAT_READ_FAIL, payload: errMsg(error) });
    }
};

// --- Typing ping (§3.7 / §4.6): client-throttled, fire-and-forget (202) -----
// Contract: debounce true to ~once per 3s while composing; false is immediate.
// Ephemeral — nothing to dispatch (own typing is never echoed back to us).
const typingThrottle = {}; // conversationId -> last `true` timestamp (ms)

export const sendTyping = (id, isTyping, scope = 'customer') => async () => {
    if (isTyping) {
        const now = Date.now();
        if (typingThrottle[id] && now - typingThrottle[id] < 3000) return; // ~3s debounce
        typingThrottle[id] = now;
    } else {
        delete typingThrottle[id];
    }
    try {
        await axios.post(`${base(scope)}/conversations/${id}/typing`, { isTyping });
    } catch (_) {
        /* ephemeral — a dropped typing ping is harmless, never surfaced */
    }
};

// --- Admin: close / reopen / block / unblock (§4.7) -------------------------
// patch = { status?: 'open'|'closed', blocked?: boolean } (at least one).
export const updateConversation = (id, patch, scope = 'admin') => async (dispatch) => {
    try {
        dispatch({ type: CHAT_UPDATE_REQUEST });
        const { data } = await axios.patch(`${base(scope)}/conversations/${id}`, patch);
        dispatch({ type: CHAT_UPDATE_SUCCESS, payload: data.conversation });
        return data.conversation;
    } catch (error) {
        dispatch({ type: CHAT_UPDATE_FAIL, payload: errMsg(error) });
        throw error;
    }
};

// --- Report (§3.8 customer / §4.8 admin) ------------------------------------
// report = { reason: 'spam'|'abuse'|'harassment'|'other', details?: string }
export const reportConversation = (id, report, scope = 'customer') => async (dispatch) => {
    try {
        dispatch({ type: CHAT_REPORT_REQUEST });
        await axios.post(`${base(scope)}/conversations/${id}/report`, report);
        dispatch({ type: CHAT_REPORT_SUCCESS });
        return true;
    } catch (error) {
        dispatch({ type: CHAT_REPORT_FAIL, payload: errMsg(error) });
        throw error;
    }
};

export const clearChatErrors = () => (dispatch) => dispatch({ type: CLEAR_CHAT_ERRORS });

/* ----------------------------------------------------------------------------
 *  Live-frame dispatchers — called by useChatStream for each named SSE event.
 *  The SSE `message` frame's `data` is byte-identical to the REST send/history
 *  Message.serialize() body, so ONE normalizer (the reducer's upsertMessage)
 *  handles both. `viewerRole` is supplied by the hook from the signed-in user.
 * -------------------------------------------------------------------------- */
export const chatLiveMessage = (message, viewerRole) => (dispatch) =>
    dispatch({ type: CHAT_LIVE_MESSAGE, payload: { message, viewerRole } });

// frame = { conversationId, messageId, status }  (status ∈ delivered|read)
export const chatLiveReceipt = (frame, viewerRole) => (dispatch) =>
    dispatch({ type: CHAT_LIVE_RECEIPT, payload: { ...frame, viewerRole } });

// frame = { conversationId, userId|null, senderRole, isTyping }
export const chatLiveTyping = (frame) => (dispatch) =>
    dispatch({ type: CHAT_LIVE_TYPING, payload: frame });

// frame = { userId|null, senderRole, state, lastSeen|null }
export const chatLivePresence = (frame) => (dispatch) =>
    dispatch({ type: CHAT_LIVE_PRESENCE, payload: frame });

// `ready` snapshot: the customer stream learns shared-Support presence on
// connect (realtime §5). Normalized into one synthetic presence frame.
export const setSupportPresence = (online) => (dispatch) =>
    dispatch({
        type: CHAT_LIVE_PRESENCE,
        payload: {
            userId: null,
            senderRole: 'support',
            state: online ? 'online' : 'offline',
            lastSeen: null,
        },
    });
