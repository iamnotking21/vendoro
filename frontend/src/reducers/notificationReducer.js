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

const initialState = {
    loading: true,        // feed (list) loading — starts true per spec
    loadingMore: false,   // pagination "load more" in flight
    notifications: [],
    unreadCount: 0,
    page: 1,
    limit: 20,
    totalCount: 0,
    preferences: null,    // null until first GET prefs resolves
    prefLoading: false,
    prefSaving: false,
    error: null,
};

export const notificationReducer = (state = initialState, { type, payload }) => {
    switch (type) {
        case NOTIFICATIONS_REQUEST:
            return { ...state, loading: true, error: null };
        case NOTIFICATIONS_SUCCESS:
            return {
                ...state,
                loading: false,
                notifications: payload.notifications,
                unreadCount: typeof payload.unreadCount === 'number' ? payload.unreadCount : state.unreadCount,
                page: payload.page,
                limit: payload.limit,
                totalCount: payload.totalCount,
            };
        case NOTIFICATIONS_FAIL:
            return { ...state, loading: false, error: payload };

        case NOTIFICATIONS_LOADMORE_REQUEST:
            return { ...state, loadingMore: true, error: null };
        case NOTIFICATIONS_LOADMORE_SUCCESS: {
            // De-dupe: a live SSE prepend (or a freshly-created notification) can
            // overlap the next page's head — never show the same id twice.
            const seen = new Set(state.notifications.map((n) => n.id));
            const merged = state.notifications.concat(
                payload.notifications.filter((n) => !seen.has(n.id))
            );
            return {
                ...state,
                loadingMore: false,
                notifications: merged,
                unreadCount: typeof payload.unreadCount === 'number' ? payload.unreadCount : state.unreadCount,
                page: payload.page,
                limit: payload.limit,
                totalCount: payload.totalCount,
            };
        }
        case NOTIFICATIONS_LOADMORE_FAIL:
            return { ...state, loadingMore: false, error: payload };

        case NEW_NOTIFICATION: {
            if (!payload || !payload.id) return state;
            // Idempotent: ignore a push we already have (reconnect/refetch overlap).
            if (state.notifications.some((n) => n.id === payload.id)) return state;
            return {
                ...state,
                notifications: [payload, ...state.notifications],
                totalCount: state.totalCount + 1,
                unreadCount: payload.read ? state.unreadCount : state.unreadCount + 1,
            };
        }

        case SET_UNREAD_COUNT:
            return {
                ...state,
                unreadCount: typeof payload === 'number' ? payload : state.unreadCount,
            };

        case MARK_READ_SUCCESS: {
            const id = payload.id ?? payload.notification?.id;
            return {
                ...state,
                unreadCount: typeof payload.unreadCount === 'number' ? payload.unreadCount : state.unreadCount,
                notifications: state.notifications.map((n) =>
                    n.id === id ? { ...n, ...(payload.notification || {}), read: true } : n
                ),
            };
        }

        case MARK_ALL_READ_SUCCESS:
            return {
                ...state,
                unreadCount: typeof payload.unreadCount === 'number' ? payload.unreadCount : 0,
                notifications: state.notifications.map((n) => (n.read ? n : { ...n, read: true })),
            };

        case DELETE_NOTIFICATION_SUCCESS: {
            const existed = state.notifications.some((n) => n.id === payload.id);
            return {
                ...state,
                unreadCount: typeof payload.unreadCount === 'number' ? payload.unreadCount : state.unreadCount,
                totalCount: Math.max(0, state.totalCount - (existed ? 1 : 0)),
                notifications: state.notifications.filter((n) => n.id !== payload.id),
            };
        }

        case PREFERENCES_REQUEST:
            return { ...state, prefLoading: true, error: null };
        case PREFERENCES_SUCCESS:
            return { ...state, prefLoading: false, preferences: payload };
        case PREFERENCES_FAIL:
            return { ...state, prefLoading: false, error: payload };

        case UPDATE_PREFERENCES_REQUEST:
            return { ...state, prefSaving: true, error: null };
        case UPDATE_PREFERENCES_SUCCESS:
            return { ...state, prefSaving: false, preferences: payload };
        case UPDATE_PREFERENCES_FAIL:
            return { ...state, prefSaving: false, error: payload };

        case NOTIFICATION_ACTION_FAIL:
            return { ...state, error: payload };

        case CLEAR_NOTIFICATION_ERRORS:
            return { ...state, error: null };

        default:
            return state;
    }
};
