import { useEffect, useState } from 'react';
import { useParams, Link } from 'react-router-dom';
import { useDispatch, useSelector } from 'react-redux';
import { useSnackbar } from 'notistack';
import ArrowBackIcon from '@mui/icons-material/ArrowBack';
import FormControl from '@mui/material/FormControl';
import Select from '@mui/material/Select';
import MenuItem from '@mui/material/MenuItem';
import TextField from '@mui/material/TextField';
import {
    getTicketDetails,
    updateTicketStatus,
    replyToTicket,
    clearAdminSupportErrors,
} from '../../actions/supportAction';
import MetaData from '../Layouts/MetaData';
import Loader from '../Layouts/Loader';
import BackdropLoader from '../Layouts/BackdropLoader';

const statusClass = {
    open: 'text-brand-700 bg-brand-50 border border-brand-200',
    in_progress: 'text-amber-700 bg-amber-50 border border-amber-200',
    resolved: 'text-primary-green bg-green-50 border border-green-200',
    closed: 'text-ink-muted bg-surface-muted border border-surface-border',
};

const formatDateTime = (iso) => {
    if (!iso) return '';
    const d = new Date(iso);
    return Number.isNaN(d.getTime())
        ? ''
        : d.toLocaleString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
};

// One chat bubble. Support (agent) messages align right with brand fill; the
// customer's messages align left on a neutral surface.
const Bubble = ({ author, message, at }) => {
    const isSupport = author === 'support';
    return (
        <div className={`flex flex-col max-w-[80%] ${isSupport ? 'self-end items-end' : 'self-start items-start'}`}>
            <div className={`rounded-2xl px-4 py-2.5 text-sm leading-relaxed whitespace-pre-wrap break-words ${isSupport ? 'bg-brand-600 text-white rounded-br-sm' : 'bg-surface-muted text-ink rounded-bl-sm border border-surface-border'}`}>
                {message}
            </div>
            <span className="text-[10px] text-ink-muted mt-1 px-1">
                {isSupport ? 'Support' : 'Customer'}{at ? ` · ${formatDateTime(at)}` : ''}
            </span>
        </div>
    );
};

const SupportTicketDetails = () => {

    const { id } = useParams();
    const dispatch = useDispatch();
    const { enqueueSnackbar } = useSnackbar();

    const { ticket, loading, updating, error } = useSelector((state) => state.adminSupport);

    const [reply, setReply] = useState('');

    useEffect(() => {
        dispatch(getTicketDetails(id));
    }, [dispatch, id]);

    useEffect(() => {
        if (error) {
            enqueueSnackbar(error, { variant: 'error' });
            dispatch(clearAdminSupportErrors());
        }
    }, [dispatch, error, enqueueSnackbar]);

    const onStatusChange = async (e) => {
        try {
            await dispatch(updateTicketStatus(id, e.target.value));
            enqueueSnackbar('Status updated', { variant: 'success' });
        } catch (_) { /* surfaced via error effect */ }
    };

    const submitReply = async (e) => {
        e.preventDefault();
        const message = reply.trim();
        if (!message) return;
        try {
            await dispatch(replyToTicket(id, message));
            setReply('');
            enqueueSnackbar('Reply sent', { variant: 'success' });
        } catch (_) { /* surfaced via error effect */ }
    };

    // Only show the full-screen loader on the very first load (no ticket yet).
    if (loading && !ticket) {
        return (
            <>
                <MetaData title="Ticket | Admin" />
                <Loader />
            </>
        );
    }

    if (!ticket) {
        return (
            <>
                <MetaData title="Ticket | Admin" />
                <div className="bg-surface border border-surface-border rounded-2xl shadow-soft p-10 text-center">
                    <p className="text-ink-soft font-medium">Ticket not found.</p>
                    <Link to="/admin/support" className="text-brand-600 font-medium hover:underline mt-2 inline-block">Back to inbox</Link>
                </div>
            </>
        );
    }

    const isClosed = ticket.status === 'closed';

    return (
        <>
            <MetaData title={`${ticket.subject} | Admin`} />
            {updating && <BackdropLoader />}

            {/* header */}
            <div className="flex flex-col gap-3">
                <Link to="/admin/support" className="flex items-center gap-1 text-sm text-ink-soft hover:text-brand-600 transition-colors w-fit">
                    <ArrowBackIcon sx={{ fontSize: 18 }} /> Back to inbox
                </Link>
                <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                    <div className="min-w-0">
                        <h1 className="text-xl sm:text-2xl font-bold font-display text-ink tracking-tight truncate">{ticket.subject}</h1>
                        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-ink-muted mt-1">
                            <span>By: {ticket.user?.name || ticket.user?.email || '—'}</span>
                            <span>Category: {ticket.category}</span>
                            {ticket.orderId && <span>Order: {ticket.orderId}</span>}
                            <span>Raised: {formatDateTime(ticket.createdAt)}</span>
                        </div>
                    </div>
                    <div className="flex items-center gap-3 shrink-0">
                        <span className={`text-[10px] font-semibold tracking-wide rounded px-2 py-1 uppercase ${statusClass[ticket.status] || statusClass.open}`}>
                            {ticket.status}
                        </span>
                        <FormControl size="small" sx={{ minWidth: 150 }}>
                            <Select value={ticket.status} onChange={onStatusChange} disabled={updating}>
                                <MenuItem value="open">Open</MenuItem>
                                <MenuItem value="in_progress">In Progress</MenuItem>
                                <MenuItem value="resolved">Resolved</MenuItem>
                                <MenuItem value="closed">Closed</MenuItem>
                            </Select>
                        </FormControl>
                    </div>
                </div>
            </div>

            {/* thread */}
            <div className="bg-surface border border-surface-border rounded-2xl shadow-soft p-4 sm:p-6 flex flex-col gap-4">
                {/* initial message is always from the customer */}
                <Bubble author="user" message={ticket.message} at={ticket.createdAt} />
                {(ticket.replies || []).map((r, i) => (
                    <Bubble key={i} author={r.author} message={r.message} at={r.at} />
                ))}
            </div>

            {/* reply composer */}
            <form onSubmit={submitReply} className="bg-surface border border-surface-border rounded-2xl shadow-soft p-4 sm:p-6 flex flex-col gap-3">
                <label className="font-medium text-ink text-sm">Reply as Support</label>
                <TextField
                    value={reply}
                    onChange={(e) => setReply(e.target.value)}
                    fullWidth
                    size="small"
                    placeholder={isClosed ? 'Reopen the ticket to reply' : 'Type your reply…'}
                    variant="outlined"
                    multiline
                    minRows={3}
                    disabled={isClosed || updating}
                />
                <button
                    type="submit"
                    disabled={isClosed || updating || !reply.trim()}
                    className="bg-accent-gradient w-full sm:w-auto sm:self-start px-10 py-2.5 text-sm font-semibold tracking-wide text-white shadow-soft hover:shadow-accent-glow rounded-md uppercase transition-shadow disabled:opacity-60"
                >
                    {updating ? 'Sending…' : 'Send reply'}
                </button>
                {isClosed && (
                    <p className="text-xs text-ink-muted">This ticket is closed. Set status to Open or In Progress to reply.</p>
                )}
            </form>
        </>
    );
};

export default SupportTicketDetails;
