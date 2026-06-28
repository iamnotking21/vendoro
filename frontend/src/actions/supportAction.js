import axios from 'axios';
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

// Load the signed-in user's support tickets (Customer Care "My Tickets" list).
export const getMyTickets = () => async (dispatch) => {
    try {
        dispatch({ type: SUPPORT_TICKETS_REQUEST });
        const { data } = await axios.get('/api/v1/support/tickets');
        dispatch({ type: SUPPORT_TICKETS_SUCCESS, payload: data.tickets });
    } catch (error) {
        dispatch({ type: SUPPORT_TICKETS_FAIL, payload: error.response?.data?.message });
    }
};

// Raise a new support ticket. Reducer prepends the returned ticket to the list,
// so the "My Tickets" view stays in sync without a refetch.
export const createTicket = (ticket) => async (dispatch) => {
    try {
        dispatch({ type: NEW_TICKET_REQUEST });
        const { data } = await axios.post('/api/v1/support/tickets', ticket);
        dispatch({ type: NEW_TICKET_SUCCESS, payload: data.ticket });
        return data;
    } catch (error) {
        dispatch({ type: NEW_TICKET_FAIL, payload: error.response?.data?.message });
        throw error;
    }
};

export const resetNewTicket = () => (dispatch) => {
    dispatch({ type: RESET_NEW_TICKET });
};

export const clearSupportErrors = () => (dispatch) => {
    dispatch({ type: CLEAR_SUPPORT_ERRORS });
};
