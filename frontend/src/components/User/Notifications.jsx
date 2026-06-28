import { useEffect } from 'react';
import { useDispatch, useSelector } from 'react-redux';
import { useNavigate, Link } from 'react-router-dom';
import { useSnackbar } from 'notistack';
import NotificationsNoneIcon from '@mui/icons-material/NotificationsNone';
import DoneAllIcon from '@mui/icons-material/DoneAll';
import DeleteOutlineIcon from '@mui/icons-material/DeleteOutline';
import TuneIcon from '@mui/icons-material/Tune';
import Sidebar from './Sidebar';
import Loader from '../Layouts/Loader';
import MinCategory from '../Layouts/MinCategory';
import MetaData from '../Layouts/MetaData';
import {
    getNotifications,
    markNotificationRead,
    markAllNotificationsRead,
    deleteNotification,
    clearNotificationErrors,
} from '../../actions/notificationAction';

const PAGE_LIMIT = 20;

const formatWhen = (iso) => {
    if (!iso) return '';
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return '';
    return d.toLocaleString('en-IN', {
        day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit',
    });
};

const Notifications = () => {

    const dispatch = useDispatch();
    const navigate = useNavigate();
    const { enqueueSnackbar } = useSnackbar();

    const { isAuthenticated } = useSelector((state) => state.user);
    const {
        notifications, loading, loadingMore, unreadCount, totalCount, page, limit, error,
    } = useSelector((state) => state.notifications);

    // Source of truth: refetch the first page on mount.
    useEffect(() => {
        if (isAuthenticated === false) {
            navigate('/login');
            return;
        }
        dispatch(getNotifications(1, { limit: PAGE_LIMIT }));
    }, [dispatch, isAuthenticated, navigate]);

    useEffect(() => {
        if (error) {
            enqueueSnackbar(error, { variant: 'error' });
            dispatch(clearNotificationErrors());
        }
    }, [dispatch, error, enqueueSnackbar]);

    const list = notifications || [];
    const hasMore = list.length < totalCount;

    const handleMarkRead = (n) => {
        if (!n.read) dispatch(markNotificationRead(n.id));
    };

    const handleMarkAll = async () => {
        try {
            await dispatch(markAllNotificationsRead());
            enqueueSnackbar('All notifications marked as read', { variant: 'success' });
        } catch (err) { /* handled via error effect */ }
    };

    const handleDelete = async (id) => {
        try {
            await dispatch(deleteNotification(id));
            enqueueSnackbar('Notification removed', { variant: 'success' });
        } catch (err) { /* handled via error effect */ }
    };

    const loadMore = () => {
        dispatch(getNotifications((page || 1) + 1, { limit: limit || PAGE_LIMIT, append: true }));
    };

    return (
        <>
            <MetaData title="Notifications" />
            <MinCategory />
            <main className="w-full mt-12 sm:mt-0">

                {/* <!-- row --> */}
                <div className="flex gap-3.5 sm:w-11/12 sm:mt-4 m-auto mb-7">

                    <Sidebar activeTab={"notifications"} />

                    {/* <!-- notifications column --> */}
                    <div className="flex-1 overflow-hidden shadow-card bg-white rounded-xl animate-fade-in">

                        <div className="flex flex-col gap-4 m-4 sm:mx-8 sm:my-6">

                            {/* <!-- header --> */}
                            <div className="flex items-center justify-between gap-3">
                                <div className="flex items-center gap-2">
                                    <span className="font-display font-semibold text-lg text-ink">Notifications</span>
                                    {unreadCount > 0 && (
                                        <span className="text-[11px] font-semibold text-brand-700 bg-brand-50 border border-brand-200 rounded-full px-2 py-0.5">
                                            {unreadCount > 99 ? '99+' : unreadCount} unread
                                        </span>
                                    )}
                                </div>
                                <div className="flex items-center gap-4">
                                    <Link
                                        to="/account/notifications/preferences"
                                        className="hidden sm:flex items-center gap-1.5 text-sm text-ink-soft hover:text-brand-600 font-medium"
                                    >
                                        <TuneIcon fontSize="small" /> Preferences
                                    </Link>
                                    <button
                                        type="button"
                                        onClick={handleMarkAll}
                                        disabled={unreadCount === 0}
                                        className="flex items-center gap-1.5 text-sm text-brand-600 hover:text-brand-700 font-medium disabled:opacity-40 disabled:cursor-not-allowed"
                                    >
                                        <DoneAllIcon fontSize="small" /> Mark all read
                                    </button>
                                </div>
                            </div>
                            {/* <!-- header --> */}

                            {/* <!-- notification list --> */}
                            {loading && list.length === 0 ? (
                                <Loader />
                            ) : list.length === 0 ? (
                                <div className="flex flex-col items-center gap-2 py-16 text-center">
                                    <NotificationsNoneIcon className="text-brand-300" style={{ fontSize: 56 }} />
                                    <p className="text-ink-soft font-medium">No notifications yet</p>
                                    <p className="text-sm text-ink-muted">Order updates, offers and alerts will appear here.</p>
                                </div>
                            ) : (
                                <div className="flex flex-col gap-3">
                                    {list.map((n) => (
                                        <div
                                            key={n.id}
                                            className={`flex gap-3 border rounded-md p-4 transition-colors ${n.read ? 'border-surface-border hover:border-brand-300' : 'border-brand-200 bg-brand-50/50'}`}
                                        >
                                            {/* unread indicator rail */}
                                            <span className="pt-1.5 shrink-0" aria-hidden="true">
                                                <span className={`block w-2 h-2 rounded-full ${n.read ? 'bg-transparent' : 'bg-accent-500'}`} />
                                            </span>

                                            <div className="flex flex-col gap-1 flex-1 min-w-0">
                                                <div className="flex items-center justify-between gap-3">
                                                    <span className={`${n.read ? 'text-ink-soft font-medium' : 'text-ink font-semibold'}`}>{n.title}</span>
                                                    <span className="text-xs text-ink-muted whitespace-nowrap">{formatWhen(n.createdAt)}</span>
                                                </div>

                                                {n.message && <p className="text-sm text-ink-soft">{n.message}</p>}

                                                <div className="flex items-center gap-4 mt-1 text-sm">
                                                    {n.link && (
                                                        <Link
                                                            to={n.link}
                                                            onClick={() => handleMarkRead(n)}
                                                            className="text-brand-600 hover:text-brand-700 font-medium"
                                                        >
                                                            View
                                                        </Link>
                                                    )}
                                                    {!n.read && (
                                                        <button
                                                            type="button"
                                                            onClick={() => handleMarkRead(n)}
                                                            className="text-brand-600 hover:text-brand-700 font-medium"
                                                        >
                                                            Mark as read
                                                        </button>
                                                    )}
                                                    <button
                                                        type="button"
                                                        onClick={() => handleDelete(n.id)}
                                                        className="flex items-center gap-1 text-red-500 hover:text-red-600 font-medium"
                                                    >
                                                        <DeleteOutlineIcon fontSize="small" /> Delete
                                                    </button>
                                                </div>
                                            </div>
                                        </div>
                                    ))}

                                    {/* load more */}
                                    {hasMore && (
                                        <div className="flex justify-center pt-2">
                                            <button
                                                type="button"
                                                onClick={loadMore}
                                                disabled={loadingMore}
                                                className="px-6 py-2.5 text-sm font-semibold tracking-wide text-brand-600 border border-brand-300 rounded-md hover:bg-brand-50 transition-colors disabled:opacity-60"
                                            >
                                                {loadingMore ? 'Loading…' : 'Load more'}
                                            </button>
                                        </div>
                                    )}
                                </div>
                            )}
                            {/* <!-- notification list --> */}

                        </div>
                    </div>
                    {/* <!-- notifications column --> */}
                </div>
            </main>
        </>
    );
};

export default Notifications;
