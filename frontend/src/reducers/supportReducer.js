import {
    SUPPORT_TICKETS_REQUEST,
    SUPPORT_TICKETS_SUCCESS,
    SUPPORT_TICKETS_FAIL,
    NEW_TICKET_REQUEST,
    NEW_TICKET_SUCCESS,
    NEW_TICKET_FAIL,
    RESET_NEW_TICKET,
    CLEAR_SUPPORT_ERRORS,
    MY_TICKET_DETAILS_REQUEST,
    MY_TICKET_DETAILS_SUCCESS,
    MY_TICKET_DETAILS_FAIL,
    MY_TICKET_REPLY_REQUEST,
    MY_TICKET_REPLY_SUCCESS,
    MY_TICKET_REPLY_FAIL,
    TICKET_LIVE_UPDATE,
    CLEAR_ACTIVE_TICKET,
    ADMIN_TICKETS_REQUEST,
    ADMIN_TICKETS_SUCCESS,
    ADMIN_TICKETS_FAIL,
    ADMIN_TICKET_DETAILS_REQUEST,
    ADMIN_TICKET_DETAILS_SUCCESS,
    ADMIN_TICKET_DETAILS_FAIL,
    ADMIN_TICKET_UPDATE_REQUEST,
    ADMIN_TICKET_UPDATE_SUCCESS,
    ADMIN_TICKET_UPDATE_FAIL,
    CLEAR_ADMIN_SUPPORT_ERRORS,
} from '../constants/supportConstants';

// Merge a full ticket (with replies) into the summary-shaped list: update the
// matching row's head fields + messageCount and float it to the top (most recent
// activity). If it isn't in the list yet (e.g. a live update for an unseen
// ticket), prepend a summary built from the full payload.
const mergeIntoList = (list, full) => {
    const summary = {
        id: full.id,
        subject: full.subject,
        category: full.category,
        orderId: full.orderId,
        status: full.status,
        priority: full.priority,
        messageCount: 1 + (full.replies ? full.replies.length : 0),
        createdAt: full.createdAt,
        updatedAt: full.updatedAt,
    };
    const rest = (list || []).filter((t) => (t.id || t._id) !== full.id);
    return [summary, ...rest];
};

// Combines the ticket LIST (fetched on mount → loading:true to avoid a flash),
// the CREATE flow (creating/success), and the My Chats THREAD (activeTicket +
// owner reply + live SSE updates). A new ticket is prepended to the list so the
// view stays in sync without a refetch.
export const supportReducer = (state = { loading: true, tickets: [] }, { type, payload }) => {
    switch (type) {
        case SUPPORT_TICKETS_REQUEST:
            return { ...state, loading: true };
        case SUPPORT_TICKETS_SUCCESS:
            return { ...state, loading: false, tickets: payload || [], error: null };
        case SUPPORT_TICKETS_FAIL:
            return { ...state, loading: false, error: payload };
        case NEW_TICKET_REQUEST:
            return { ...state, creating: true };
        case NEW_TICKET_SUCCESS:
            return {
                ...state,
                creating: false,
                success: true,
                tickets: [payload, ...(state.tickets || [])],
                error: null,
            };
        case NEW_TICKET_FAIL:
            return { ...state, creating: false, error: payload };
        case RESET_NEW_TICKET:
            return { ...state, success: false };

        // --- My Chats thread ---
        case MY_TICKET_DETAILS_REQUEST:
            return { ...state, threadLoading: true, error: null };
        case MY_TICKET_DETAILS_SUCCESS:
            return { ...state, threadLoading: false, activeTicket: payload, error: null };
        case MY_TICKET_DETAILS_FAIL:
            return { ...state, threadLoading: false, error: payload };

        case MY_TICKET_REPLY_REQUEST:
            return { ...state, replying: true };
        case MY_TICKET_REPLY_SUCCESS:
            return {
                ...state,
                replying: false,
                activeTicket: payload,
                tickets: mergeIntoList(state.tickets, payload),
                error: null,
            };
        case MY_TICKET_REPLY_FAIL:
            return { ...state, replying: false, error: payload };

        case TICKET_LIVE_UPDATE:
            return {
                ...state,
                // Only swap the open thread if the update is for it.
                activeTicket:
                    state.activeTicket && state.activeTicket.id === payload.id
                        ? payload
                        : state.activeTicket,
                tickets: mergeIntoList(state.tickets, payload),
            };
        case CLEAR_ACTIVE_TICKET:
            return { ...state, activeTicket: null };

        case CLEAR_SUPPORT_ERRORS:
            return { ...state, error: null };
        default:
            return state;
    }
};

// Admin support-ticket inbox: the all-tickets list, the active ticket thread,
// and the in-flight reply/status update flag. `loading` covers list + detail
// fetches; `updating` covers reply/status writes so the composer can disable.
export const adminSupportReducer = (
    state = { loading: true, tickets: [] },
    { type, payload }
) => {
    switch (type) {
        case ADMIN_TICKETS_REQUEST:
        case ADMIN_TICKET_DETAILS_REQUEST:
            return { ...state, loading: true, error: null };
        case ADMIN_TICKETS_SUCCESS:
            return { ...state, loading: false, tickets: payload || [], error: null };
        case ADMIN_TICKET_DETAILS_SUCCESS:
            return { ...state, loading: false, ticket: payload, error: null };
        case ADMIN_TICKETS_FAIL:
        case ADMIN_TICKET_DETAILS_FAIL:
            return { ...state, loading: false, error: payload };
        case ADMIN_TICKET_UPDATE_REQUEST:
            return { ...state, updating: true };
        case ADMIN_TICKET_UPDATE_SUCCESS:
            return { ...state, updating: false, ticket: payload, error: null };
        case ADMIN_TICKET_UPDATE_FAIL:
            return { ...state, updating: false, error: payload };
        case CLEAR_ADMIN_SUPPORT_ERRORS:
            return { ...state, error: null };
        default:
            return state;
    }
};
