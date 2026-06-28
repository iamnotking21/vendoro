import axios from 'axios';
import {
    NOTIFICATIONS_REQUEST,
    NOTIFICATIONS_SUCCESS,
    NOTIFICATIONS_FAIL,
    NOTIFICATIONS_LOADMORE_REQUEST,
    NOTIFICATIONS_LOADMORE_SUCCESS,
    NOTIFICATIONS_LOADMORE_FAIL,
    NEW_NOTIFICATION,
    SET_UNREAD_COUNT,
    MARK_READ_SUCCESS,
    MARK_ALL_READ_SUCCESS,
    DELETE_NOTIFICATION_SUCCESS,
    NOTIFICATION_ACTION_FAIL,
    PREFERENCES_REQUEST,
    PREFERENCES_SUCCESS,
    PREFERENCES_FAIL,
    UPDATE_PREFERENCES_REQUEST,
    UPDATE_PREFERENCES_SUCCESS,
    UPDATE_PREFERENCES_FAIL,
    CLEAR_NOTIFICATION_ERRORS,
} from '../constants/notificationConstants';

const DEFAULT_LIMIT = 20;

// Load the notification feed. page 1 (or any non-append call) replaces the list
// — this is the "source of truth" refetch the feed page runs on mount and the
// bell runs on open. page > 1 with { append:true } pages in older items.
// The list response also carries the authoritative global `unreadCount`, so a
// fetch reconciles the badge for free (REST is source of truth, SSE is a hint).
export const getNotifications = (
    page = 1,
    { unread = false, limit = DEFAULT_LIMIT, append = false } = {}
) => async (dispatch) => {
    try {
        dispatch({ type: append ? NOTIFICATIONS_LOADMORE_REQUEST : NOTIFICATIONS_REQUEST });

        const params = new URLSearchParams({ page: String(page), limit: String(limit) });
        if (unread) params.set('unread', 'true');

        const { data } = await axios.get(`/api/v1/notifications?${params.toString()}`);

        dispatch({
            type: append ? NOTIFICATIONS_LOADMORE_SUCCESS : NOTIFICATIONS_SUCCESS,
            payload: {
                notifications: data.notifications || [],
                unreadCount: data.unreadCount,
                page: data.page ?? page,
                limit: data.limit ?? limit,
                totalCount: data.totalCount ?? (data.notifications ? data.notifications.length : 0),
            },
        });
    } catch (error) {
        dispatch({
            type: append ? NOTIFICATIONS_LOADMORE_FAIL : NOTIFICATIONS_FAIL,
            payload: error.response?.data?.message,
        });
    }
};

// PATCH one read. The endpoint returns the updated notification AND the fresh
// global unread count, so the row and the badge update in one round trip.
export const markNotificationRead = (id) => async (dispatch) => {
    try {
        const { data } = await axios.patch(`/api/v1/notifications/${id}/read`);
        dispatch({
            type: MARK_READ_SUCCESS,
            payload: { id, notification: data.notification, unreadCount: data.unreadCount },
        });
        return data;
    } catch (error) {
        dispatch({ type: NOTIFICATION_ACTION_FAIL, payload: error.response?.data?.message });
        throw error;
    }
};

// PUT read-all. Server guarantees unreadCount:0 on success.
export const markAllNotificationsRead = () => async (dispatch) => {
    try {
        const { data } = await axios.put('/api/v1/notifications/read-all');
        dispatch({ type: MARK_ALL_READ_SUCCESS, payload: { unreadCount: data.unreadCount ?? 0 } });
        return data;
    } catch (error) {
        dispatch({ type: NOTIFICATION_ACTION_FAIL, payload: error.response?.data?.message });
        throw error;
    }
};

// DELETE one. Server recomputes unreadCount (in case the deleted one was unread).
export const deleteNotification = (id) => async (dispatch) => {
    try {
        const { data } = await axios.delete(`/api/v1/notifications/${id}`);
        dispatch({ type: DELETE_NOTIFICATION_SUCCESS, payload: { id, unreadCount: data.unreadCount } });
        return data;
    } catch (error) {
        dispatch({ type: NOTIFICATION_ACTION_FAIL, payload: error.response?.data?.message });
        throw error;
    }
};

// Preferences: read.
export const getNotificationPreferences = () => async (dispatch) => {
    try {
        dispatch({ type: PREFERENCES_REQUEST });
        const { data } = await axios.get('/api/v1/notifications/preferences');
        dispatch({ type: PREFERENCES_SUCCESS, payload: data.preferences });
    } catch (error) {
        dispatch({ type: PREFERENCES_FAIL, payload: error.response?.data?.message });
    }
};

// Preferences: save (PUT echoes the full merged set, which we re-store authoritatively).
export const updateNotificationPreferences = (preferences) => async (dispatch) => {
    try {
        dispatch({ type: UPDATE_PREFERENCES_REQUEST });
        const config = { headers: { 'Content-Type': 'application/json' } };
        const { data } = await axios.put('/api/v1/notifications/preferences', preferences, config);
        dispatch({ type: UPDATE_PREFERENCES_SUCCESS, payload: data.preferences });
        return data;
    } catch (error) {
        dispatch({ type: UPDATE_PREFERENCES_FAIL, payload: error.response?.data?.message });
        throw error;
    }
};

// --- SSE bridges (dispatched by useNotificationsStream; no network) ---

// Authoritative badge value from `ready`/`unread` events or the poll fallback.
export const setUnreadCount = (unreadCount) => (dispatch) => {
    dispatch({ type: SET_UNREAD_COUNT, payload: unreadCount });
};

// A live `notification` push — prepend to the in-memory feed and bump unread.
export const notificationReceived = (notification) => (dispatch) => {
    dispatch({ type: NEW_NOTIFICATION, payload: notification });
};

export const clearNotificationErrors = () => (dispatch) => {
    dispatch({ type: CLEAR_NOTIFICATION_ERRORS });
};
