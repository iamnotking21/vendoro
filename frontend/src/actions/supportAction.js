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

// --- My Chats (owner-side ticket thread) ------------------------------------

// Load one of my ticket threads (full message history).
export const getMyTicketDetails = (id) => async (dispatch) => {
    try {
        dispatch({ type: MY_TICKET_DETAILS_REQUEST });
        const { data } = await axios.get(`/api/v1/support/tickets/${id}`);
        dispatch({ type: MY_TICKET_DETAILS_SUCCESS, payload: data.ticket });
    } catch (error) {
        dispatch({ type: MY_TICKET_DETAILS_FAIL, payload: error.response?.data?.message });
    }
};

// Reply to my own ticket (owner reply, author 'user').
export const replyMyTicket = (id, message) => async (dispatch) => {
    try {
        dispatch({ type: MY_TICKET_REPLY_REQUEST });
        const { data } = await axios.post(`/api/v1/support/tickets/${id}/reply`, { message });
        dispatch({ type: MY_TICKET_REPLY_SUCCESS, payload: data.ticket });
        return data;
    } catch (error) {
        dispatch({ type: MY_TICKET_REPLY_FAIL, payload: error.response?.data?.message });
        throw error;
    }
};

// Apply a live ticket update received over SSE (support reply / status change).
export const ticketLiveUpdate = (ticket) => (dispatch) => {
    dispatch({ type: TICKET_LIVE_UPDATE, payload: ticket });
};

export const clearActiveTicket = () => (dispatch) => {
    dispatch({ type: CLEAR_ACTIVE_TICKET });
};

// ---------------------------------------------------------------------------
// Admin support-ticket inbox
// ---------------------------------------------------------------------------

// List every ticket (admin), optionally filtered by status.
export const getAllTickets = (status = "") => async (dispatch) => {
    try {
        dispatch({ type: ADMIN_TICKETS_REQUEST });
        const url = status
            ? `/api/v1/admin/support/tickets?status=${status}`
            : '/api/v1/admin/support/tickets';
        const { data } = await axios.get(url);
        dispatch({ type: ADMIN_TICKETS_SUCCESS, payload: data.tickets });
    } catch (error) {
        dispatch({ type: ADMIN_TICKETS_FAIL, payload: error.response?.data?.message });
    }
};

// Full thread for a single ticket (admin).
export const getTicketDetails = (id) => async (dispatch) => {
    try {
        dispatch({ type: ADMIN_TICKET_DETAILS_REQUEST });
        const { data } = await axios.get(`/api/v1/admin/support/tickets/${id}`);
        dispatch({ type: ADMIN_TICKET_DETAILS_SUCCESS, payload: data.ticket });
    } catch (error) {
        dispatch({ type: ADMIN_TICKET_DETAILS_FAIL, payload: error.response?.data?.message });
    }
};

// Update a ticket's status (admin). Returns the refreshed ticket.
export const updateTicketStatus = (id, status) => async (dispatch) => {
    try {
        dispatch({ type: ADMIN_TICKET_UPDATE_REQUEST });
        const { data } = await axios.patch(`/api/v1/admin/support/tickets/${id}`, { status });
        dispatch({ type: ADMIN_TICKET_UPDATE_SUCCESS, payload: data.ticket });
        return data;
    } catch (error) {
        dispatch({ type: ADMIN_TICKET_UPDATE_FAIL, payload: error.response?.data?.message });
        throw error;
    }
};

// Post an agent reply to a ticket (admin). Returns the refreshed ticket.
export const replyToTicket = (id, message) => async (dispatch) => {
    try {
        dispatch({ type: ADMIN_TICKET_UPDATE_REQUEST });
        const { data } = await axios.post(`/api/v1/admin/support/tickets/${id}/reply`, { message });
        dispatch({ type: ADMIN_TICKET_UPDATE_SUCCESS, payload: data.ticket });
        return data;
    } catch (error) {
        dispatch({ type: ADMIN_TICKET_UPDATE_FAIL, payload: error.response?.data?.message });
        throw error;
    }
};

export const clearAdminSupportErrors = () => (dispatch) => {
    dispatch({ type: CLEAR_ADMIN_SUPPORT_ERRORS });
};
