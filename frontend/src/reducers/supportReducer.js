import {
    SUPPORT_TICKETS_REQUEST,
    SUPPORT_TICKETS_SUCCESS,
    SUPPORT_TICKETS_FAIL,
    NEW_TICKET_REQUEST,
    NEW_TICKET_SUCCESS,
    NEW_TICKET_FAIL,
    RESET_NEW_TICKET,
    CLEAR_SUPPORT_ERRORS,
} from '../constants/supportConstants';

// Combines the ticket LIST (fetched on mount → loading:true to avoid a flash)
// and the CREATE flow (creating/success). A new ticket is prepended to the list
// so the view stays in sync without a refetch.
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
        case CLEAR_SUPPORT_ERRORS:
            return { ...state, error: null };
        default:
            return state;
    }
};
