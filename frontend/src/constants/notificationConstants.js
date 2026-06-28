// Notifications slice (key `notifications`). Holds the user's notification feed,
// the global unread badge count, and notification preferences.

// Full feed load (page 1 / refetch — replaces the list).
export const NOTIFICATIONS_REQUEST = "NOTIFICATIONS_REQUEST";
export const NOTIFICATIONS_SUCCESS = "NOTIFICATIONS_SUCCESS";
export const NOTIFICATIONS_FAIL = "NOTIFICATIONS_FAIL";

// Pagination "load more" (page > 1 — appends to the list).
export const NOTIFICATIONS_LOADMORE_REQUEST = "NOTIFICATIONS_LOADMORE_REQUEST";
export const NOTIFICATIONS_LOADMORE_SUCCESS = "NOTIFICATIONS_LOADMORE_SUCCESS";
export const NOTIFICATIONS_LOADMORE_FAIL = "NOTIFICATIONS_LOADMORE_FAIL";

// SSE-driven (dispatched from useNotificationsStream — no network of their own).
export const NEW_NOTIFICATION = "NEW_NOTIFICATION";       // live `notification` event -> prepend
export const SET_UNREAD_COUNT = "SET_UNREAD_COUNT";       // live `ready`/`unread` event or poll -> authoritative badge

// Mutations.
export const MARK_READ_SUCCESS = "MARK_READ_SUCCESS";
export const MARK_ALL_READ_SUCCESS = "MARK_ALL_READ_SUCCESS";
export const DELETE_NOTIFICATION_SUCCESS = "DELETE_NOTIFICATION_SUCCESS";
export const NOTIFICATION_ACTION_FAIL = "NOTIFICATION_ACTION_FAIL";

// Preferences.
export const PREFERENCES_REQUEST = "NOTIFICATION_PREFERENCES_REQUEST";
export const PREFERENCES_SUCCESS = "NOTIFICATION_PREFERENCES_SUCCESS";
export const PREFERENCES_FAIL = "NOTIFICATION_PREFERENCES_FAIL";

export const UPDATE_PREFERENCES_REQUEST = "UPDATE_NOTIFICATION_PREFERENCES_REQUEST";
export const UPDATE_PREFERENCES_SUCCESS = "UPDATE_NOTIFICATION_PREFERENCES_SUCCESS";
export const UPDATE_PREFERENCES_FAIL = "UPDATE_NOTIFICATION_PREFERENCES_FAIL";

export const CLEAR_NOTIFICATION_ERRORS = "CLEAR_NOTIFICATION_ERRORS";
