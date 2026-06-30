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
    CHAT_STATE_SUCCESS,
    CHAT_REMOVE_CONVERSATION,
    CHAT_LIVE_MESSAGE,
    CHAT_LIVE_MESSAGE_UPDATE,
    CHAT_LIVE_RECEIPT,
    CHAT_LIVE_TYPING,
    CHAT_LIVE_PRESENCE,
    CLEAR_CHAT_ERRORS,
} from '../constants/chatConstants';

/* ============================================================================
 *  CHAT SLICE — STATE SHAPE (the WAVE-1 ⇄ WAVE-3 sync contract)
 *  Mounted at `state.chat`. ui-component-designer binds to exactly this shape.
 *
 *  {
 *    // Conversation list — AUTHORITATIVE, sorted by lastMessageAt desc.
 *    // Each row is a Conversation.serialize() object (schema §2): it ALREADY
 *    // carries top-level `unreadCount` (viewer's own party) and `blocked`.
 *    conversations: Conversation[],
 *    listLoading:   boolean,   // true on first mount to avoid an empty flash
 *    listError:     string|null,
 *    listCursor:    string|null,   // opaque nextCursor (null = end)
 *    listHasMore:   boolean,
 *    listAppending: boolean,       // loadMoreConversations in flight
 *    search:        string,        // current search box value (UI-owned)
 *    statusFilter:  ''|'open'|'closed',
 *
 *    // Find-or-create flow (customer, §3.1)
 *    creating:    boolean,
 *    createError: string|null,
 *
 *    // Currently open conversation
 *    activeId:      string|null,
 *    activeLoading: boolean,
 *    activeError:   string|null,
 *
 *    // Messages keyed by conversationId. items render TOP→BOTTOM
 *    // (oldest→newest) — server returns newest-first, we reverse on ingest.
 *    messagesByConv: {
 *      [conversationId]: {
 *        items:        Message[],   // Message.serialize() rows; optimistic rows
 *                                   //   add { optimistic:true, pending:true }
 *                                   //   and, on failure, { failed:true }
 *        loading:      boolean,     // first/newest page in flight
 *        loadingOlder: boolean,     // older page in flight
 *        error:        string|null,
 *        cursor:       string|null, // Message _id to pass as ?cursor for OLDER
 *        hasMore:      boolean,     // more OLDER history exists
 *      }
 *    },
 *
 *    // Send flow (global flags; per-message status lives on the row)
 *    sending:   boolean,
 *    sendError: string|null,
 *
 *    updating:  boolean,   // admin PATCH close/reopen/block in flight
 *    reporting: boolean,   // report POST in flight
 *
 *    // Ephemeral, NEVER persisted. Keyed by conversationId.
 *    typingByConv: {
 *      [conversationId]: { isTyping:true, userId:string|null,
 *                          senderRole:'customer'|'support', expiresAt:number }
 *    },
 *
 *    // Presence keyed by userId; the shared-Support aggregate is keyed 'support'.
 *    presenceByUser: {
 *      [userId|'support']: { state:'online'|'away'|'offline',
 *                            lastSeen:string|null, senderRole }
 *    },
 *    supportOnline: boolean,   // convenience mirror of the shared-Support party
 *
 *    error: string|null,
 *  }
 *
 *  Selectors are exported at the bottom (selectConversations, selectMessages,
 *  selectMessageBucket, selectTyping, selectPresence, selectSupportOnline,
 *  selectTotalUnread) and all take the ROOT state.
 * ========================================================================== */

const STATUS_RANK = { sent: 0, delivered: 1, read: 2 };

const cid = (c) => c.id || c._id;

const emptyBucket = () => ({
    items: [],
    loading: false,
    loadingOlder: false,
    error: null,
    cursor: null,
    hasMore: false,
});

// Activity sort: P1-D pinned rows float to the top, then lastMessageAt desc, id desc as a
// stable tiebreak. `pinned` is a per-viewer flag from Conversation.serialize (false in the
// shared-support inbox, so this is a no-op there).
const sortByActivity = (list) =>
    [...list].sort((a, b) => {
        const pa = a.pinned ? 1 : 0;
        const pb = b.pinned ? 1 : 0;
        if (pb !== pa) return pb - pa;
        const ta = a.lastMessageAt ? new Date(a.lastMessageAt).getTime() : 0;
        const tb = b.lastMessageAt ? new Date(b.lastMessageAt).getTime() : 0;
        if (tb !== ta) return tb - ta;
        return String(cid(b)).localeCompare(String(cid(a)));
    });

// Keep the conversation list authoritative: replace the matching row (by id)
// with the full serialized conversation and re-float by activity. If unseen,
// prepend. Mirrors supportReducer.mergeIntoList intent for the chat shape.
const upsertConversation = (list, conv) => {
    const rest = (list || []).filter((c) => cid(c) !== cid(conv));
    return sortByActivity([conv, ...rest]);
};

// Update a list row from a newly-arrived Message (lastMessage snapshot, sort
// key, and unread bump for an incoming message on a NON-active thread). Returns
// the list unchanged when the conversation isn't loaded yet (a REST refetch on
// open/reconnect self-heals — per realtime contract §8 resilience).
const bumpListWithMessage = (list, msg, { activeId, viewerRole, countUnread }) => {
    const idx = (list || []).findIndex((c) => cid(c) === msg.conversation);
    if (idx === -1) return list;
    const row = list[idx];
    const incoming = msg.senderRole !== viewerRole;
    const onActive = msg.conversation === activeId;
    const updated = {
        ...row,
        lastMessage: {
            id: msg.id,
            body: msg.body,
            type: msg.type,
            senderRole: msg.senderRole,
            senderUser: msg.senderUser,
            at: msg.createdAt,
        },
        lastMessageAt: msg.createdAt,
        unreadCount:
            countUnread && incoming && !onActive
                ? (row.unreadCount || 0) + 1
                : row.unreadCount,
    };
    return upsertConversation(list, updated);
};

// Merge an existing row with an incoming frame without ever downgrading the
// delivery tick (sent→delivered→read is monotonic; a late/duplicate frame for
// an already-read message is a no-op).
const mergeMessageFields = (existing, incoming) => {
    const curRank = STATUS_RANK[existing.status] ?? 0;
    const nextRank = STATUS_RANK[incoming.status] ?? 0;
    const status = nextRank >= curRank ? incoming.status : existing.status;
    return { ...existing, ...incoming, status };
};

// Insert keeping render order (createdAt asc, id asc tiebreak). Most live/sent
// frames land at the end; this guards against the occasional out-of-order one.
const insertOrdered = (items, msg) => {
    const t = new Date(msg.createdAt).getTime();
    const copy = items.slice();
    let i = copy.length;
    while (i > 0) {
        const prev = copy[i - 1];
        const pt = new Date(prev.createdAt).getTime();
        if (pt < t || (pt === t && String(prev.id) <= String(msg.id))) break;
        i -= 1;
    }
    copy.splice(i, 0, msg);
    return copy;
};

// Upsert a message into a bucket's items. `reconcile` lets a real (server/SSE)
// message take the place of a still-pending optimistic row with the same
// sender+body — the frozen Message shape has no client id, so optimistic
// reconciliation matches on (senderRole, body, pending) when the real id is
// not already present.
const upsertMessage = (items, msg, { reconcile = false, tempId = null } = {}) => {
    if (tempId) {
        const ti = items.findIndex((m) => m.id === tempId);
        if (ti !== -1) {
            // If the SSE echo already replaced the temp with the real id, drop temp.
            if (items.some((m) => m.id === msg.id)) {
                return items.filter((m) => m.id !== tempId);
            }
            const copy = items.slice();
            copy[ti] = msg;
            return copy;
        }
    }
    const ei = items.findIndex((m) => m.id === msg.id);
    if (ei !== -1) {
        const copy = items.slice();
        copy[ei] = mergeMessageFields(copy[ei], msg);
        return copy;
    }
    if (reconcile) {
        const pi = items.findIndex(
            (m) => m.pending && m.senderRole === msg.senderRole && m.body === msg.body
        );
        if (pi !== -1) {
            const copy = items.slice();
            copy[pi] = msg;
            return copy;
        }
    }
    return insertOrdered(items, msg);
};

// Flip the viewer's OWN outgoing messages per a receipt watermark. ObjectId hex
// strings sort lexicographically by creation time, so `id <= watermark` is a
// valid range test; temp- ids sort above any hex id so optimistic rows are
// naturally excluded. Monotonic only (never downgrades a tick).
const applyReceipt = (items, { messageId, status }, viewerRole) => {
    // Guard a null/empty watermark: `String(m.id) <= String(null)` ("...<= 'null'") is
    // true for every hex ObjectId, which would mark ALL of the viewer's sent messages
    // read. The backend only emits a null watermark on an empty thread (nothing to flip),
    // so this is safe-by-invariant today — the guard keeps it safe if that ever changes.
    if (!messageId) return items;
    const rank = STATUS_RANK[status] ?? 0;
    const nowIso = new Date().toISOString();
    return items.map((m) => {
        if (m.senderRole !== viewerRole) return m;
        const hit = status === 'read' ? String(m.id) <= String(messageId) : m.id === messageId;
        if (!hit) return m;
        if ((STATUS_RANK[m.status] ?? 0) >= rank) return m;
        return status === 'read'
            ? { ...m, status, readAt: m.readAt || nowIso }
            : { ...m, status, deliveredAt: m.deliveredAt || nowIso };
    });
};

const withBucket = (state, convId, fn) => {
    const bucket = state.messagesByConv[convId] || emptyBucket();
    return { ...state.messagesByConv, [convId]: fn(bucket) };
};

const initialState = {
    conversations: [],
    listLoading: true,
    listError: null,
    listCursor: null,
    listHasMore: false,
    listAppending: false,
    search: '',
    statusFilter: '',
    creating: false,
    createError: null,
    activeId: null,
    activeLoading: false,
    activeError: null,
    messagesByConv: {},
    sending: false,
    sendError: null,
    updating: false,
    reporting: false,
    typingByConv: {},
    presenceByUser: {},
    supportOnline: false,
    error: null,
};

export const chatReducer = (state = initialState, { type, payload }) => {
    switch (type) {
        // --- list ----------------------------------------------------------
        case CHAT_LIST_REQUEST:
            return { ...state, listLoading: true, listError: null };
        case CHAT_LIST_SUCCESS:
            return {
                ...state,
                listLoading: false,
                conversations: sortByActivity(payload.conversations || []),
                listCursor: payload.nextCursor ?? null,
                listHasMore: !!payload.hasMore,
                listError: null,
            };
        case CHAT_LIST_FAIL:
            return { ...state, listLoading: false, listError: payload };

        case CHAT_LIST_MORE_REQUEST:
            return { ...state, listAppending: true };
        case CHAT_LIST_MORE_SUCCESS: {
            const existing = state.conversations || [];
            const incoming = (payload.conversations || []).filter(
                (c) => !existing.some((e) => cid(e) === cid(c))
            );
            return {
                ...state,
                listAppending: false,
                conversations: sortByActivity([...existing, ...incoming]),
                listCursor: payload.nextCursor ?? null,
                listHasMore: !!payload.hasMore,
            };
        }
        case CHAT_LIST_MORE_FAIL:
            return { ...state, listAppending: false, listError: payload };

        case CHAT_SET_SEARCH:
            return { ...state, search: payload };
        case CHAT_SET_STATUS_FILTER:
            return { ...state, statusFilter: payload };

        // --- find-or-create ------------------------------------------------
        case CHAT_CREATE_REQUEST:
            return { ...state, creating: true, createError: null };
        case CHAT_CREATE_SUCCESS:
            return {
                ...state,
                creating: false,
                conversations: upsertConversation(state.conversations, payload),
                activeId: cid(payload),
                createError: null,
            };
        case CHAT_CREATE_FAIL:
            return { ...state, creating: false, createError: payload };

        // --- single conversation ------------------------------------------
        case CHAT_CONVERSATION_REQUEST:
            return { ...state, activeLoading: true, activeError: null };
        case CHAT_CONVERSATION_SUCCESS:
            return {
                ...state,
                activeLoading: false,
                conversations: upsertConversation(state.conversations, payload),
                activeError: null,
            };
        case CHAT_CONVERSATION_FAIL:
            return { ...state, activeLoading: false, activeError: payload };
        case CHAT_SET_ACTIVE:
            return { ...state, activeId: payload };
        case CHAT_CLEAR_ACTIVE:
            return { ...state, activeId: null };

        // --- message history ----------------------------------------------
        case CHAT_MESSAGES_REQUEST:
            return {
                ...state,
                messagesByConv: withBucket(state, payload.conversationId, (b) => ({
                    ...b,
                    loading: true,
                    error: null,
                })),
            };
        case CHAT_MESSAGES_SUCCESS: {
            const fresh = [...(payload.messages || [])].reverse(); // newest-first → render order
            return {
                ...state,
                messagesByConv: withBucket(state, payload.conversationId, (b) => {
                    // preserve any still-pending optimistic rows the server can't know about
                    const pending = b.items.filter(
                        (m) => m.pending && !fresh.some((f) => f.id === m.id)
                    );
                    return {
                        ...b,
                        loading: false,
                        items: [...fresh, ...pending],
                        cursor: payload.nextCursor ?? null,
                        hasMore: !!payload.hasMore,
                        error: null,
                    };
                }),
            };
        }
        case CHAT_MESSAGES_FAIL:
            return {
                ...state,
                messagesByConv: withBucket(state, payload.conversationId, (b) => ({
                    ...b,
                    loading: false,
                    error: payload.error,
                })),
            };

        case CHAT_MESSAGES_OLDER_REQUEST:
            return {
                ...state,
                messagesByConv: withBucket(state, payload.conversationId, (b) => ({
                    ...b,
                    loadingOlder: true,
                })),
            };
        case CHAT_MESSAGES_OLDER_SUCCESS: {
            const older = [...(payload.messages || [])].reverse();
            return {
                ...state,
                messagesByConv: withBucket(state, payload.conversationId, (b) => {
                    const deduped = older.filter((o) => !b.items.some((m) => m.id === o.id));
                    return {
                        ...b,
                        loadingOlder: false,
                        items: [...deduped, ...b.items],
                        cursor: payload.nextCursor ?? null,
                        hasMore: !!payload.hasMore,
                    };
                }),
            };
        }
        case CHAT_MESSAGES_OLDER_FAIL:
            return {
                ...state,
                messagesByConv: withBucket(state, payload.conversationId, (b) => ({
                    ...b,
                    loadingOlder: false,
                    error: payload.error,
                })),
            };

        // --- send (optimistic → reconcile) ---------------------------------
        case CHAT_MESSAGE_OPTIMISTIC:
            return {
                ...state,
                sending: true,
                sendError: null,
                messagesByConv: withBucket(state, payload.conversationId, (b) => ({
                    ...b,
                    items: insertOrdered(b.items, payload.message),
                })),
                conversations: bumpListWithMessage(state.conversations, payload.message, {
                    activeId: state.activeId,
                    viewerRole: payload.viewerRole,
                    countUnread: false, // own send never bumps unread
                }),
            };
        case CHAT_SEND_SUCCESS:
            return {
                ...state,
                sending: false,
                sendError: null,
                messagesByConv: withBucket(state, payload.conversationId, (b) => ({
                    ...b,
                    items: upsertMessage(b.items, payload.message, { tempId: payload.tempId }),
                })),
                conversations: bumpListWithMessage(state.conversations, payload.message, {
                    activeId: state.activeId,
                    viewerRole: payload.viewerRole,
                    countUnread: false,
                }),
            };
        case CHAT_SEND_FAIL:
            return {
                ...state,
                sending: false,
                sendError: payload.error,
                messagesByConv: withBucket(state, payload.conversationId, (b) => ({
                    ...b,
                    items: b.items.map((m) =>
                        m.id === payload.tempId ? { ...m, pending: false, failed: true } : m
                    ),
                })),
            };
        case CHAT_MESSAGE_REMOVE:
            return {
                ...state,
                messagesByConv: withBucket(state, payload.conversationId, (b) => ({
                    ...b,
                    items: b.items.filter((m) => m.id !== payload.messageId),
                })),
            };

        // --- mark read -----------------------------------------------------
        case CHAT_READ_SUCCESS:
            // The returned conversation is authoritative (unreadCount already 0
            // for the viewer's party); just upsert it back into the list.
            return {
                ...state,
                conversations: upsertConversation(state.conversations, payload.conversation),
            };
        case CHAT_READ_FAIL:
            return { ...state, error: payload };

        // --- admin update (close/reopen/block) -----------------------------
        case CHAT_UPDATE_REQUEST:
            return { ...state, updating: true, error: null };
        case CHAT_UPDATE_SUCCESS:
            return {
                ...state,
                updating: false,
                conversations: upsertConversation(state.conversations, payload),
            };
        case CHAT_UPDATE_FAIL:
            return { ...state, updating: false, error: payload };

        // --- report --------------------------------------------------------
        case CHAT_REPORT_REQUEST:
            return { ...state, reporting: true, error: null };
        case CHAT_REPORT_SUCCESS:
            return { ...state, reporting: false };
        case CHAT_REPORT_FAIL:
            return { ...state, reporting: false, error: payload };

        // --- P1-D conversation management ----------------------------------
        case CHAT_STATE_SUCCESS: {
            // Archiving drops the row from the default list; pin/mute keep it (re-sorted,
            // pinned-first). If the archived thread was open, close it.
            const c = payload.conversation;
            const conversations = c.archived
                ? (state.conversations || []).filter((x) => cid(x) !== cid(c))
                : upsertConversation(state.conversations, c);
            return {
                ...state,
                conversations,
                activeId: c.archived && state.activeId === cid(c) ? null : state.activeId,
            };
        }
        case CHAT_REMOVE_CONVERSATION: {
            const { conversationId } = payload;
            const rest = { ...state.messagesByConv };
            delete rest[conversationId];
            return {
                ...state,
                conversations: (state.conversations || []).filter((c) => cid(c) !== conversationId),
                messagesByConv: rest,
                activeId: state.activeId === conversationId ? null : state.activeId,
            };
        }

        // --- live: message frame -------------------------------------------
        case CHAT_LIVE_MESSAGE: {
            const msg = payload.message;
            const bucket = state.messagesByConv[msg.conversation];
            const alreadyHave = !!bucket && bucket.items.some((m) => m.id === msg.id);
            return {
                ...state,
                messagesByConv: withBucket(state, msg.conversation, (b) => ({
                    ...b,
                    items: upsertMessage(b.items, msg, { reconcile: true }),
                })),
                conversations: bumpListWithMessage(state.conversations, msg, {
                    activeId: state.activeId,
                    viewerRole: payload.viewerRole,
                    // only count toward unread once (a reconnect-duplicated frame is a no-op)
                    countUnread: !alreadyHave,
                }),
            };
        }

        // --- live: message_update frame (P2 reactions/edit/delete) ---------
        // An EXISTING message changed in place. Merge by id into its bucket ONLY (never a
        // list bump / unread — a reaction is not new activity). If the message or bucket
        // isn't loaded, it's a no-op (a later history load self-heals).
        case CHAT_LIVE_MESSAGE_UPDATE: {
            const msg = payload.message;
            const bucket = state.messagesByConv[msg.conversation];
            if (!bucket || !bucket.items.some((m) => m.id === msg.id)) return state;
            return {
                ...state,
                messagesByConv: withBucket(state, msg.conversation, (b) => ({
                    ...b,
                    items: b.items.map((m) => (m.id === msg.id ? mergeMessageFields(m, msg) : m)),
                })),
            };
        }

        // --- live: receipt frame (watermark flip) --------------------------
        case CHAT_LIVE_RECEIPT: {
            const { conversationId } = payload;
            if (!state.messagesByConv[conversationId]) return state;
            return {
                ...state,
                messagesByConv: withBucket(state, conversationId, (b) => ({
                    ...b,
                    items: applyReceipt(b.items, payload, payload.viewerRole),
                })),
            };
        }

        // --- live: typing frame (ephemeral; TTL/expiry driven by the hook) -
        case CHAT_LIVE_TYPING: {
            const { conversationId, isTyping, userId, senderRole } = payload;
            const next = { ...state.typingByConv };
            if (isTyping) {
                next[conversationId] = {
                    isTyping: true,
                    userId,
                    senderRole,
                    expiresAt: Date.now() + 6000,
                };
            } else {
                delete next[conversationId];
            }
            return { ...state, typingByConv: next };
        }

        // --- live: presence frame (+ ready snapshot) -----------------------
        case CHAT_LIVE_PRESENCE: {
            const { userId, senderRole, state: pstate, lastSeen } = payload;
            const key = userId || (senderRole === 'support' ? 'support' : userId);
            const presenceByUser = {
                ...state.presenceByUser,
                [key]: { state: pstate, lastSeen: lastSeen ?? null, senderRole },
            };
            const supportOnline =
                senderRole === 'support' && !userId
                    ? pstate === 'online'
                    : state.supportOnline;
            // A party going offline clears any of its lingering typing indicators.
            let typingByConv = state.typingByConv;
            if (pstate === 'offline') {
                typingByConv = Object.fromEntries(
                    Object.entries(state.typingByConv).filter(([, t]) =>
                        userId ? t.userId !== userId : t.senderRole !== senderRole
                    )
                );
            }
            return { ...state, presenceByUser, supportOnline, typingByConv };
        }

        case CLEAR_CHAT_ERRORS:
            return {
                ...state,
                error: null,
                listError: null,
                activeError: null,
                sendError: null,
                createError: null,
            };

        default:
            return state;
    }
};

/* ----------------------------------------------------------------------------
 *  Selectors (take ROOT state). WAVE 3 should consume these, not reach into
 *  the slice internals directly.
 * -------------------------------------------------------------------------- */
export const selectConversations = (state) => state.chat.conversations;
export const selectActiveId = (state) => state.chat.activeId;
export const selectActiveConversation = (state) =>
    state.chat.conversations.find((c) => cid(c) === state.chat.activeId) || null;
export const selectMessageBucket = (state, convId) =>
    state.chat.messagesByConv[convId] || emptyBucket();
export const selectMessages = (state, convId) =>
    (state.chat.messagesByConv[convId] || emptyBucket()).items;
// Typing indicator for a conversation, honoring the client-side TTL.
export const selectTyping = (state, convId) => {
    const t = state.chat.typingByConv[convId];
    if (!t) return null;
    if (t.expiresAt && t.expiresAt < Date.now()) return null;
    return t;
};
export const selectPresence = (state, userId) =>
    state.chat.presenceByUser[userId || 'support'] || null;
export const selectSupportOnline = (state) => state.chat.supportOnline;
export const selectTotalUnread = (state) =>
    state.chat.conversations.reduce((sum, c) => sum + (c.unreadCount || 0), 0);
