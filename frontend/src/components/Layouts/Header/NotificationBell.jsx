import { useCallback, useEffect, useRef, useState } from 'react';
import { useDispatch, useSelector } from 'react-redux';
import { Link } from 'react-router-dom';
import NotificationsNoneIcon from '@mui/icons-material/NotificationsNone';
import useNotificationsStream from '../../../hooks/useNotificationsStream';
import useDropdown from '../../../hooks/useDropdown';
import { getNotifications, markNotificationRead } from '../../../actions/notificationAction';

// How many recent items the dropdown preview shows (the full feed lives at
// /account/notifications). Kept small so the panel stays glanceable.
const PREVIEW_LIMIT = 8;

// Compact relative time for the preview rows ("just now", "5m", "3h", "2d").
const timeAgo = (iso) => {
    if (!iso) return '';
    const then = new Date(iso).getTime();
    if (Number.isNaN(then)) return '';
    const s = Math.max(0, Math.floor((Date.now() - then) / 1000));
    if (s < 60) return 'just now';
    const m = Math.floor(s / 60);
    if (m < 60) return `${m}m`;
    const h = Math.floor(m / 60);
    if (h < 24) return `${h}h`;
    const d = Math.floor(h / 24);
    if (d < 7) return `${d}d`;
    return new Date(iso).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
};

// Header notification bell + unread badge with a recent-activity dropdown.
// Mounted only when the user is logged in (see Header). Owning the stream
// subscription here means the badge is live app-wide whenever the header shows.
const NotificationBell = () => {

    const dispatch = useDispatch();

    // Establish the live SSE subscription (self-guards on isAuthenticated and
    // pipes unread/notification events into the `notifications` slice).
    useNotificationsStream();

    const { notifications, unreadCount } = useSelector((state) => state.notifications);

    const [open, setOpen] = useState(false);
    const triggerRef = useRef(null);
    const menuRef = useRef(null);
    const close = useCallback(() => setOpen(false), []);
    useDropdown(open, close, triggerRef, menuRef);

    // Refetch the recent slice each time the panel opens — REST is the source of
    // truth, so the preview reconciles anything the live stream may have missed.
    useEffect(() => {
        if (open) dispatch(getNotifications(1, { limit: PREVIEW_LIMIT }));
    }, [open, dispatch]);

    const preview = (notifications || []).slice(0, PREVIEW_LIMIT);
    const badge = unreadCount > 99 ? '99+' : unreadCount;

    const markRead = (n) => {
        if (!n.read) dispatch(markNotificationRead(n.id));
    };

    const rowClass = (n) =>
        `flex flex-col gap-0.5 px-4 py-3 border-b border-surface-border last:border-0 text-left transition-colors hover:bg-brand-50 ${n.read ? '' : 'bg-brand-50/60'}`;

    const renderRow = (n) => {
        const body = (
            <>
                <div className="flex items-center gap-2">
                    {!n.read && <span className="w-2 h-2 rounded-full bg-accent-500 shrink-0" aria-hidden="true" />}
                    <span className={`flex-1 truncate ${n.read ? 'text-ink-soft' : 'text-ink font-medium'}`}>{n.title}</span>
                    <span className="text-[11px] text-ink-muted shrink-0">{timeAgo(n.createdAt)}</span>
                </div>
                {n.message && <span className="text-xs text-ink-muted line-clamp-2 pl-0">{n.message}</span>}
            </>
        );

        // Link items navigate (and mark read en route); link-less items just mark read.
        if (n.link) {
            return (
                <Link key={n.id} to={n.link} onClick={() => { markRead(n); close(); }} className={rowClass(n)}>
                    {body}
                </Link>
            );
        }
        return (
            <button key={n.id} type="button" onClick={() => markRead(n)} className={`${rowClass(n)} w-full`}>
                {body}
            </button>
        );
    };

    return (
        <div className="relative flex items-center">
            <button
                ref={triggerRef}
                type="button"
                aria-haspopup="true"
                aria-expanded={open}
                aria-label={`Notifications, ${unreadCount} unread`}
                onClick={() => setOpen((o) => !o)}
                className="flex items-center text-white gap-1 relative px-2 py-1 rounded-md transition-colors hover:bg-white/10"
            >
                <NotificationsNoneIcon />
                {unreadCount > 0 && (
                    // `key` retriggers the pop animation when the count changes.
                    <div
                        key={unreadCount}
                        className="min-w-[20px] h-5 px-1 bg-accent-500 text-white text-[11px] font-bold rounded-full absolute -top-1 left-4 flex justify-center items-center ring-2 ring-white shadow-sm animate-pop"
                        aria-hidden="true"
                    >
                        {badge}
                    </div>
                )}
            </button>

            {open && (
                <div
                    ref={menuRef}
                    className="absolute w-80 right-0 top-10 bg-white shadow-soft-lg ring-1 ring-surface-border rounded-xl flex flex-col text-sm overflow-hidden animate-slide-down z-50"
                >
                    {/* header */}
                    <div className="flex items-center justify-between px-4 py-3 border-b border-surface-border">
                        <span className="font-display font-semibold text-ink">Notifications</span>
                        {unreadCount > 0 && (
                            <span className="text-[11px] font-semibold text-brand-700 bg-brand-50 border border-brand-200 rounded-full px-2 py-0.5">
                                {badge} new
                            </span>
                        )}
                    </div>

                    {/* list / empty state */}
                    <div className="max-h-96 overflow-y-auto">
                        {preview.length === 0 ? (
                            <div className="flex flex-col items-center gap-1 py-10 text-center px-4">
                                <NotificationsNoneIcon className="text-brand-300" style={{ fontSize: 40 }} />
                                <p className="text-ink-soft font-medium">You're all caught up</p>
                                <p className="text-xs text-ink-muted">New notifications will show up here.</p>
                            </div>
                        ) : (
                            preview.map(renderRow)
                        )}
                    </div>

                    {/* footer */}
                    <Link
                        to="/account/notifications"
                        onClick={close}
                        className="px-4 py-3 border-t border-surface-border text-center text-brand-600 hover:text-brand-700 hover:bg-brand-50 font-medium transition-colors"
                    >
                        View all notifications
                    </Link>

                    <div className="absolute right-3 -top-2.5">
                        <div className="arrow_down"></div>
                    </div>
                </div>
            )}
        </div>
    );
};

export default NotificationBell;
