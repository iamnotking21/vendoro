import { useEffect, useState } from 'react';
import { useDispatch, useSelector } from 'react-redux';
import { useNavigate, Link } from 'react-router-dom';
import { useSnackbar } from 'notistack';
import NotificationsActiveOutlinedIcon from '@mui/icons-material/NotificationsActiveOutlined';
import ArrowBackIcon from '@mui/icons-material/ArrowBack';
import Sidebar from './Sidebar';
import Loader from '../Layouts/Loader';
import MinCategory from '../Layouts/MinCategory';
import MetaData from '../Layouts/MetaData';
import {
    getNotificationPreferences,
    updateNotificationPreferences,
    clearNotificationErrors,
} from '../../actions/notificationAction';

// Categories the API exposes; each has an inApp + email channel.
const CATEGORIES = [
    { key: 'orderUpdates', label: 'Order updates', desc: 'Shipment, delivery and order status alerts.' },
    { key: 'promotions', label: 'Promotions & offers', desc: 'Coupons, deals and personalized offers.' },
    { key: 'returns', label: 'Returns & refunds', desc: 'Updates on your return and refund requests.' },
];

const emptyChannels = { inApp: true, email: false };

const Toggle = ({ checked, onChange, disabled, label }) => (
    <button
        type="button"
        role="switch"
        aria-checked={checked}
        aria-label={label}
        disabled={disabled}
        onClick={onChange}
        className={`${checked ? 'bg-brand-500' : 'bg-surface-border'} relative inline-flex h-6 w-11 items-center rounded-full transition-colors ${disabled ? 'opacity-50 cursor-not-allowed' : 'cursor-pointer'}`}
    >
        <span
            className={`${checked ? 'translate-x-6' : 'translate-x-1'} inline-block h-4 w-4 transform rounded-full bg-white shadow-sm transition-transform`}
        />
    </button>
);

const NotificationPreferences = () => {

    const dispatch = useDispatch();
    const navigate = useNavigate();
    const { enqueueSnackbar } = useSnackbar();

    const { isAuthenticated } = useSelector((state) => state.user);
    const { preferences, prefLoading, prefSaving, error } = useSelector((state) => state.notifications);

    // Local working copy; synced from the store once prefs load.
    const [form, setForm] = useState(null);

    useEffect(() => {
        if (isAuthenticated === false) {
            navigate('/login');
            return;
        }
        dispatch(getNotificationPreferences());
    }, [dispatch, isAuthenticated, navigate]);

    // Mirror server prefs into the editable form (fill any missing category).
    useEffect(() => {
        if (preferences) {
            const next = {};
            CATEGORIES.forEach(({ key }) => {
                next[key] = { ...emptyChannels, ...(preferences[key] || {}) };
            });
            setForm(next);
        }
    }, [preferences]);

    useEffect(() => {
        if (error) {
            enqueueSnackbar(error, { variant: 'error' });
            dispatch(clearNotificationErrors());
        }
    }, [dispatch, error, enqueueSnackbar]);

    const toggle = (catKey, channel) => () => {
        setForm((f) => ({
            ...f,
            [catKey]: { ...f[catKey], [channel]: !f[catKey][channel] },
        }));
    };

    const handleSave = async () => {
        try {
            await dispatch(updateNotificationPreferences(form));
            enqueueSnackbar('Preferences saved', { variant: 'success' });
        } catch (err) { /* handled via error effect */ }
    };

    return (
        <>
            <MetaData title="Notification Preferences" />
            <MinCategory />
            <main className="w-full mt-12 sm:mt-0">

                {/* <!-- row --> */}
                <div className="flex gap-3.5 sm:w-11/12 sm:mt-4 m-auto mb-7">

                    <Sidebar activeTab={"notifications"} />

                    {/* <!-- preferences column --> */}
                    <div className="flex-1 overflow-hidden shadow-card bg-white rounded-xl animate-fade-in">

                        <div className="flex flex-col gap-4 m-4 sm:mx-8 sm:my-6">

                            {/* <!-- header --> */}
                            <div className="flex items-center justify-between gap-3">
                                <div className="flex items-center gap-2">
                                    <NotificationsActiveOutlinedIcon className="text-brand-500" />
                                    <span className="font-display font-semibold text-lg text-ink">Notification Preferences</span>
                                </div>
                                <Link
                                    to="/account/notifications"
                                    className="hidden sm:flex items-center gap-1.5 text-sm text-ink-soft hover:text-brand-600 font-medium"
                                >
                                    <ArrowBackIcon fontSize="small" /> Back to feed
                                </Link>
                            </div>
                            {/* <!-- header --> */}

                            {prefLoading && !form ? (
                                <Loader />
                            ) : !form ? (
                                <div className="flex flex-col items-center gap-2 py-16 text-center">
                                    <NotificationsActiveOutlinedIcon className="text-brand-300" style={{ fontSize: 56 }} />
                                    <p className="text-ink-soft font-medium">Preferences unavailable</p>
                                    <p className="text-sm text-ink-muted">Please try again in a moment.</p>
                                </div>
                            ) : (
                                <>
                                    {/* column legend */}
                                    <div className="hidden sm:flex items-center justify-end gap-10 pr-1 text-xs font-semibold uppercase tracking-wide text-ink-muted">
                                        <span className="w-11 text-center">In-app</span>
                                        <span className="w-11 text-center">Email</span>
                                    </div>

                                    <div className="flex flex-col divide-y divide-surface-border border border-surface-border rounded-md">
                                        {CATEGORIES.map(({ key, label, desc }) => (
                                            <div key={key} className="flex items-center justify-between gap-4 p-4">
                                                <div className="flex flex-col gap-0.5 min-w-0">
                                                    <span className="font-medium text-ink">{label}</span>
                                                    <span className="text-sm text-ink-muted">{desc}</span>
                                                </div>
                                                <div className="flex items-center gap-10 shrink-0">
                                                    <Toggle
                                                        checked={!!form[key].inApp}
                                                        onChange={toggle(key, 'inApp')}
                                                        label={`${label} in-app`}
                                                    />
                                                    <Toggle
                                                        checked={!!form[key].email}
                                                        onChange={toggle(key, 'email')}
                                                        label={`${label} email`}
                                                    />
                                                </div>
                                            </div>
                                        ))}
                                    </div>

                                    {/* email-coming-soon hint: email toggles persist but aren't delivered yet */}
                                    <p className="text-xs text-ink-muted flex items-center gap-1.5">
                                        <span className="inline-block w-1.5 h-1.5 rounded-full bg-amber-400" aria-hidden="true" />
                                        Email notifications are coming soon — your choice is saved and will apply once email delivery goes live.
                                    </p>

                                    <div className="flex items-center gap-3 mt-1">
                                        <button
                                            type="button"
                                            onClick={handleSave}
                                            disabled={prefSaving}
                                            className="bg-accent-gradient px-8 py-2.5 text-sm font-semibold tracking-wide text-white shadow-soft hover:shadow-accent-glow rounded-md uppercase outline-none transition-shadow disabled:opacity-60"
                                        >
                                            {prefSaving ? 'Saving…' : 'Save preferences'}
                                        </button>
                                    </div>
                                </>
                            )}

                        </div>
                    </div>
                    {/* <!-- preferences column --> */}
                </div>
            </main>
        </>
    );
};

export default NotificationPreferences;
