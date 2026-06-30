// F9 P1-B — desktop notifications via the browser Notification API. Self-contained, no
// dependency, and jsdom/SSR-safe (every entry guards `window.Notification`). All functions
// are best-effort and NEVER throw — a notification is a courtesy, never load-bearing.

export const notificationsSupported = () =>
    typeof window !== 'undefined' && 'Notification' in window;

export const notificationPermission = () =>
    (notificationsSupported() ? window.Notification.permission : 'denied');

// Ask for permission only when the user has not yet decided ('default'). Returns the
// resulting permission string. Safe to call repeatedly (a no-op once decided).
export const ensureNotificationPermission = async () => {
    if (!notificationsSupported()) return 'denied';
    if (window.Notification.permission !== 'default') return window.Notification.permission;
    try {
        return await window.Notification.requestPermission();
    } catch (_) {
        return window.Notification.permission;
    }
};

// Show a notification IFF permission is granted AND (by default) the page is currently
// hidden — if the chat tab is focused the user already sees the message in-app, so a
// desktop toast would be noise. Returns the Notification instance or null.
export const showDesktopNotification = (title, { body, tag, requireHidden = true } = {}) => {
    if (!notificationsSupported()) return null;
    if (window.Notification.permission !== 'granted') return null;
    if (
        requireHidden
        && typeof document !== 'undefined'
        && document.visibilityState === 'visible'
    ) {
        return null;
    }
    try {
        return new window.Notification(title, { body, tag });
    } catch (_) {
        return null; // some browsers throw if constructed without a user gesture / SW
    }
};
