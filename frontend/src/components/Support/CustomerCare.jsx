import { useEffect, useState } from 'react';
import { useDispatch, useSelector } from 'react-redux';
import { Link } from 'react-router-dom';
import { useSnackbar } from 'notistack';
import FormControl from '@mui/material/FormControl';
import InputLabel from '@mui/material/InputLabel';
import Select from '@mui/material/Select';
import MenuItem from '@mui/material/MenuItem';
import TextField from '@mui/material/TextField';
import SupportAgentOutlinedIcon from '@mui/icons-material/SupportAgentOutlined';
import ConfirmationNumberOutlinedIcon from '@mui/icons-material/ConfirmationNumberOutlined';
import LockOutlinedIcon from '@mui/icons-material/LockOutlined';
import Loader from '../Layouts/Loader';
import MetaData from '../Layouts/MetaData';
import MinCategory from '../Layouts/MinCategory';
import { getMyTickets, createTicket, resetNewTicket, clearSupportErrors } from '../../actions/supportAction';

const categoryOptions = [
    { value: 'order', label: 'Order' },
    { value: 'payment', label: 'Payment' },
    { value: 'product', label: 'Product' },
    { value: 'account', label: 'Account' },
    { value: 'other', label: 'Other' },
];

const categoryLabel = (value) =>
    categoryOptions.find((c) => c.value === value)?.label || value;

// Tailwind classes per ticket status (defensive defaults for unknown values).
const statusStyles = {
    open: 'text-brand-700 bg-brand-50 border-brand-200',
    in_progress: 'text-amber-700 bg-amber-50 border-amber-200',
    resolved: 'text-primary-green bg-green-50 border-green-200',
    closed: 'text-ink-muted bg-surface-muted border-surface-border',
};

const formatDate = (iso) => {
    if (!iso) return null;
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return null;
    return d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
};

const emptyForm = { subject: '', category: 'order', message: '', orderId: '' };

const CustomerCare = () => {

    const dispatch = useDispatch();
    const { enqueueSnackbar } = useSnackbar();

    const { isAuthenticated } = useSelector((state) => state.user);
    const { tickets, loading, creating, error } = useSelector((state) => state.support);

    const [form, setForm] = useState(emptyForm);

    useEffect(() => {
        if (isAuthenticated) {
            dispatch(getMyTickets());
        }
    }, [dispatch, isAuthenticated]);

    useEffect(() => {
        if (error) {
            enqueueSnackbar(error, { variant: 'error' });
            dispatch(clearSupportErrors());
        }
    }, [dispatch, error, enqueueSnackbar]);

    const setField = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.value }));

    const submit = async (e) => {
        e.preventDefault();

        const payload = {
            subject: form.subject.trim(),
            category: form.category,
            message: form.message.trim(),
        };
        if (form.orderId.trim()) payload.orderId = form.orderId.trim();

        try {
            await dispatch(createTicket(payload));
            enqueueSnackbar('Ticket raised', { variant: 'success' });
            setForm(emptyForm);
            dispatch(resetNewTicket());
        } catch (err) {
            // error surfaced via the `error` effect above
        }
    };

    // Not signed in — show a prompt to log in instead of the form.
    if (isAuthenticated === false) {
        return (
            <>
                <MetaData title="Customer Care" />
                <MinCategory />
                <main className="w-full mt-12 sm:mt-0">
                    <div className="max-w-2xl mx-auto px-3 sm:px-0 py-6 sm:py-10 mb-7 animate-fade-in">
                        <div className="flex flex-col items-center gap-3 bg-white shadow-card rounded-xl p-8 sm:p-12 text-center">
                            <LockOutlinedIcon className="text-brand-300" style={{ fontSize: 56 }} />
                            <h1 className="font-display font-semibold text-xl text-ink">Sign in to contact support</h1>
                            <p className="text-ink-soft max-w-md">
                                Log in to raise a ticket and track the status of your support requests.
                            </p>
                            <Link
                                to="/login?redirect=support"
                                className="mt-2 bg-accent-gradient px-8 py-2.5 text-sm font-semibold tracking-wide text-white shadow-soft hover:shadow-accent-glow rounded-md uppercase transition-shadow"
                            >
                                Login
                            </Link>
                        </div>
                    </div>
                </main>
            </>
        );
    }

    const list = tickets || [];

    return (
        <>
            <MetaData title="24x7 Customer Care" />
            <MinCategory />
            <main className="w-full mt-12 sm:mt-0">
                <div className="max-w-2xl mx-auto px-3 sm:px-0 py-6 sm:py-10 mb-7 flex flex-col gap-5 animate-fade-in">

                    {/* raise a ticket */}
                    <div className="bg-white shadow-card rounded-xl overflow-hidden">

                        {/* hero / intro */}
                        <div className="bg-accent-gradient px-6 sm:px-8 py-7 text-white">
                            <div className="flex items-center gap-3">
                                <SupportAgentOutlinedIcon style={{ fontSize: 34 }} />
                                <h1 className="font-display font-semibold text-2xl">24x7 Customer Care</h1>
                            </div>
                            <p className="mt-2 text-white/90 text-sm sm:text-base">
                                Need help with an order, a payment or your account? Raise a ticket and our
                                support team will get back to you.
                            </p>
                        </div>

                        {/* form */}
                        <form onSubmit={submit} autoComplete="off" className="flex flex-col gap-4 px-6 sm:px-8 py-6">

                            <TextField value={form.subject} onChange={setField('subject')} fullWidth size="small" label="Subject" variant="outlined" required />

                            <div className="flex flex-col sm:flex-row gap-3">
                                <FormControl fullWidth size="small">
                                    <InputLabel id="category-select">Category</InputLabel>
                                    <Select
                                        labelId="category-select"
                                        value={form.category}
                                        label="Category"
                                        onChange={setField('category')}
                                        required
                                    >
                                        {categoryOptions.map((c) => (
                                            <MenuItem key={c.value} value={c.value}>{c.label}</MenuItem>
                                        ))}
                                    </Select>
                                </FormControl>
                                <TextField value={form.orderId} onChange={setField('orderId')} fullWidth size="small" label="Order ID (optional)" variant="outlined" />
                            </div>

                            <TextField
                                value={form.message}
                                onChange={setField('message')}
                                fullWidth
                                size="small"
                                label="Message"
                                variant="outlined"
                                multiline
                                minRows={4}
                                required
                            />

                            <button
                                type="submit"
                                disabled={creating}
                                className="bg-accent-gradient w-full sm:w-auto sm:self-start px-10 py-2.5 mt-1 text-sm font-semibold tracking-wide text-white shadow-soft hover:shadow-accent-glow rounded-md uppercase outline-none transition-shadow disabled:opacity-60"
                            >
                                {creating ? 'Submitting...' : 'Raise ticket'}
                            </button>
                        </form>
                    </div>

                    {/* my tickets */}
                    <div className="bg-white shadow-card rounded-xl overflow-hidden">
                        <div className="flex flex-col gap-4 px-6 sm:px-8 py-6">

                            <div className="flex items-center justify-between">
                                <span className="font-display font-semibold text-lg text-ink">My Tickets</span>
                            </div>

                            {loading && list.length === 0 ? (
                                <Loader />
                            ) : list.length === 0 ? (
                                <div className="flex flex-col items-center gap-2 py-12 text-center">
                                    <ConfirmationNumberOutlinedIcon className="text-brand-300" style={{ fontSize: 56 }} />
                                    <p className="text-ink-soft font-medium">No tickets yet</p>
                                    <p className="text-sm text-ink-muted">Raise a ticket above and it will show up here.</p>
                                </div>
                            ) : (
                                <div className="flex flex-col gap-3">
                                    {list.map((t) => {
                                        const created = formatDate(t.createdAt);
                                        const badge = statusStyles[t.status] || statusStyles.open;
                                        return (
                                            <div
                                                key={t.id || t._id}
                                                className="flex flex-col gap-2 border border-surface-border rounded-md p-4 hover:border-brand-300 transition-colors"
                                            >
                                                <div className="flex items-start justify-between gap-3">
                                                    <span className="font-medium text-ink">{t.subject}</span>
                                                    {t.status && (
                                                        <span className={`text-[10px] font-semibold tracking-wide rounded px-2 py-0.5 border uppercase whitespace-nowrap ${badge}`}>
                                                            {t.status}
                                                        </span>
                                                    )}
                                                </div>
                                                <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-ink-muted">
                                                    <span>Category: {categoryLabel(t.category)}</span>
                                                    {t.orderId && <span>Order: {t.orderId}</span>}
                                                    {created && <span>Raised: {created}</span>}
                                                </div>
                                            </div>
                                        );
                                    })}
                                </div>
                            )}
                        </div>
                    </div>
                </div>
            </main>
        </>
    );
};

export default CustomerCare;
