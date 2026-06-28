import { useEffect, useRef, useState } from 'react';
import { useSearchParams, Link } from 'react-router-dom';
import { useDispatch, useSelector } from 'react-redux';
import { useSnackbar } from 'notistack';
import FormControl from '@mui/material/FormControl';
import InputLabel from '@mui/material/InputLabel';
import Select from '@mui/material/Select';
import MenuItem from '@mui/material/MenuItem';
import TextField from '@mui/material/TextField';
import SendIcon from '@mui/icons-material/Send';
import ArrowBackIcon from '@mui/icons-material/ArrowBack';
import AddCommentOutlinedIcon from '@mui/icons-material/AddCommentOutlined';
import ChatBubbleOutlineIcon from '@mui/icons-material/ChatBubbleOutline';
import LockOutlinedIcon from '@mui/icons-material/LockOutlined';
import Loader from '../Layouts/Loader';
import MetaData from '../Layouts/MetaData';
import MinCategory from '../Layouts/MinCategory';
import useChatStream from '../../hooks/useChatStream';
import {
    getMyTickets,
    getMyTicketDetails,
    replyMyTicket,
    createTicket,
    resetNewTicket,
    clearActiveTicket,
    clearSupportErrors,
} from '../../actions/supportAction';

const categoryOptions = [
    { value: 'order', label: 'Order' },
    { value: 'payment', label: 'Payment' },
    { value: 'product', label: 'Product' },
    { value: 'account', label: 'Account' },
    { value: 'other', label: 'Other' },
];

const statusStyles = {
    open: 'text-brand-700 bg-brand-50 border-brand-200',
    in_progress: 'text-amber-700 bg-amber-50 border-amber-200',
    resolved: 'text-primary-green bg-green-50 border-green-200',
    closed: 'text-ink-muted bg-surface-muted border-surface-border',
};

const fmtTime = (iso) => {
    if (!iso) return '';
    const d = new Date(iso);
    return Number.isNaN(d.getTime())
        ? ''
        : d.toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
};

const emptyNew = { subject: '', category: 'order', message: '' };

// One chat bubble. The customer's own messages align right (brand fill); support
// / system messages align left on a neutral surface.
const Bubble = ({ author, message, at }) => {
    const mine = author === 'user';
    return (
        <div className={`flex flex-col max-w-[82%] ${mine ? 'self-end items-end' : 'self-start items-start'}`}>
            <div className={`rounded-2xl px-4 py-2.5 text-sm leading-relaxed whitespace-pre-wrap break-words ${mine ? 'bg-brand-600 text-white rounded-br-sm' : 'bg-surface-muted text-ink rounded-bl-sm border border-surface-border'}`}>
                {message}
            </div>
            <span className="text-[10px] text-ink-muted mt-1 px-1">
                {mine ? 'You' : 'Support'}{at ? ` · ${fmtTime(at)}` : ''}
            </span>
        </div>
    );
};

const MyChats = () => {

    const dispatch = useDispatch();
    const { enqueueSnackbar } = useSnackbar();
    const [searchParams, setSearchParams] = useSearchParams();

    const { isAuthenticated } = useSelector((state) => state.user);
    const {
        tickets, loading, activeTicket, threadLoading, replying, creating, error,
    } = useSelector((state) => state.support);

    const [activeId, setActiveId] = useState(searchParams.get('ticket') || null);
    const [reply, setReply] = useState('');
    const [composing, setComposing] = useState(false);
    const [newForm, setNewForm] = useState(emptyNew);

    const threadEndRef = useRef(null);

    // Live updates (support reply / status change) into the support slice.
    useChatStream();

    useEffect(() => {
        if (isAuthenticated) dispatch(getMyTickets());
    }, [dispatch, isAuthenticated]);

    // Load the selected thread.
    useEffect(() => {
        if (activeId) {
            setComposing(false);
            dispatch(getMyTicketDetails(activeId));
        } else {
            dispatch(clearActiveTicket());
        }
    }, [dispatch, activeId]);

    useEffect(() => {
        if (error) {
            enqueueSnackbar(error, { variant: 'error' });
            dispatch(clearSupportErrors());
        }
    }, [dispatch, error, enqueueSnackbar]);

    // Auto-scroll the thread to the newest message.
    useEffect(() => {
        threadEndRef.current?.scrollIntoView({ behavior: 'smooth' });
    }, [activeTicket?.replies?.length, activeId]);

    const openThread = (id) => {
        setActiveId(id);
        setSearchParams({ ticket: id });
    };

    const backToList = () => {
        setActiveId(null);
        setComposing(false);
        setSearchParams({});
    };

    const sendReply = async (e) => {
        e.preventDefault();
        const message = reply.trim();
        if (!message || !activeId) return;
        try {
            await dispatch(replyMyTicket(activeId, message));
            setReply('');
        } catch (_) { /* surfaced via error effect */ }
    };

    const startNewChat = async (e) => {
        e.preventDefault();
        const payload = {
            subject: newForm.subject.trim(),
            category: newForm.category,
            message: newForm.message.trim(),
        };
        if (!payload.subject || !payload.message) return;
        try {
            const data = await dispatch(createTicket(payload));
            dispatch(resetNewTicket());
            setNewForm(emptyNew);
            enqueueSnackbar('Chat started', { variant: 'success' });
            const id = data?.ticket?.id;
            if (id) openThread(id);
        } catch (_) { /* surfaced via error effect */ }
    };

    if (isAuthenticated === false) {
        return (
            <>
                <MetaData title="My Chats" />
                <MinCategory />
                <main className="w-full mt-12 sm:mt-0">
                    <div className="max-w-2xl mx-auto px-3 sm:px-0 py-6 sm:py-10 mb-7 animate-fade-in">
                        <div className="flex flex-col items-center gap-3 bg-white shadow-card rounded-xl p-8 sm:p-12 text-center">
                            <LockOutlinedIcon className="text-brand-300" style={{ fontSize: 56 }} />
                            <h1 className="font-display font-semibold text-xl text-ink">Sign in to view your chats</h1>
                            <p className="text-ink-soft max-w-md">Log in to message support and track your conversations.</p>
                            <Link to="/login?redirect=account/chats" className="mt-2 bg-accent-gradient px-8 py-2.5 text-sm font-semibold tracking-wide text-white shadow-soft hover:shadow-accent-glow rounded-md uppercase transition-shadow">Login</Link>
                        </div>
                    </div>
                </main>
            </>
        );
    }

    const list = tickets || [];
    const showThreadPane = activeId || composing;

    return (
        <>
            <MetaData title="My Chats" />
            <MinCategory />
            <main className="w-full mt-12 sm:mt-0">
                <div className="max-w-5xl mx-auto px-3 sm:px-0 py-6 sm:py-10 mb-7 animate-fade-in">
                    <div className="bg-white shadow-card rounded-xl overflow-hidden flex" style={{ minHeight: 540 }}>

                        {/* conversation list */}
                        <aside className={`w-full sm:w-80 sm:border-r border-surface-border flex flex-col ${showThreadPane ? 'hidden sm:flex' : 'flex'}`}>
                            <div className="flex items-center justify-between px-4 py-4 border-b border-surface-border">
                                <h1 className="font-display font-semibold text-lg text-ink">My Chats</h1>
                                <button
                                    type="button"
                                    onClick={() => { setComposing(true); setActiveId(null); setSearchParams({}); }}
                                    className="flex items-center gap-1 text-sm font-medium text-brand-600 hover:text-brand-800 transition-colors"
                                >
                                    <AddCommentOutlinedIcon sx={{ fontSize: 18 }} /> New
                                </button>
                            </div>

                            <div className="flex-1 overflow-y-auto">
                                {loading && list.length === 0 ? (
                                    <Loader />
                                ) : list.length === 0 ? (
                                    <div className="flex flex-col items-center gap-2 py-16 px-6 text-center">
                                        <ChatBubbleOutlineIcon className="text-brand-300" style={{ fontSize: 48 }} />
                                        <p className="text-ink-soft font-medium">No chats yet</p>
                                        <p className="text-sm text-ink-muted">Start a new chat to message support.</p>
                                    </div>
                                ) : (
                                    list.map((t) => {
                                        const id = t.id || t._id;
                                        const badge = statusStyles[t.status] || statusStyles.open;
                                        return (
                                            <button
                                                key={id}
                                                type="button"
                                                onClick={() => openThread(id)}
                                                className={`w-full text-left px-4 py-3 border-b border-surface-border hover:bg-brand-50/60 transition-colors ${activeId === id ? 'bg-brand-50' : ''}`}
                                            >
                                                <div className="flex items-start justify-between gap-2">
                                                    <span className="font-medium text-ink text-sm truncate">{t.subject}</span>
                                                    <span className={`text-[9px] font-semibold tracking-wide rounded px-1.5 py-0.5 border uppercase whitespace-nowrap ${badge}`}>{t.status}</span>
                                                </div>
                                                <div className="flex items-center justify-between gap-2 mt-1 text-xs text-ink-muted">
                                                    <span>{t.messageCount} message{t.messageCount === 1 ? '' : 's'}</span>
                                                    <span>{fmtTime(t.updatedAt)}</span>
                                                </div>
                                            </button>
                                        );
                                    })
                                )}
                            </div>
                        </aside>

                        {/* thread / composer pane */}
                        <section className={`flex-1 min-w-0 flex flex-col ${showThreadPane ? 'flex' : 'hidden sm:flex'}`}>

                            {composing ? (
                                <form onSubmit={startNewChat} className="flex flex-col gap-4 p-5 sm:p-8">
                                    <div className="flex items-center gap-2">
                                        <button type="button" onClick={backToList} className="sm:hidden text-ink-soft" aria-label="Back"><ArrowBackIcon /></button>
                                        <h2 className="font-display font-semibold text-lg text-ink">Start a new chat</h2>
                                    </div>
                                    <TextField value={newForm.subject} onChange={(e) => setNewForm((f) => ({ ...f, subject: e.target.value }))} fullWidth size="small" label="Subject" required />
                                    <FormControl fullWidth size="small">
                                        <InputLabel id="newchat-cat">Category</InputLabel>
                                        <Select labelId="newchat-cat" value={newForm.category} label="Category" onChange={(e) => setNewForm((f) => ({ ...f, category: e.target.value }))}>
                                            {categoryOptions.map((c) => <MenuItem key={c.value} value={c.value}>{c.label}</MenuItem>)}
                                        </Select>
                                    </FormControl>
                                    <TextField value={newForm.message} onChange={(e) => setNewForm((f) => ({ ...f, message: e.target.value }))} fullWidth size="small" label="Message" multiline minRows={4} required />
                                    <button type="submit" disabled={creating} className="bg-accent-gradient w-full sm:w-auto sm:self-start px-10 py-2.5 text-sm font-semibold tracking-wide text-white shadow-soft hover:shadow-accent-glow rounded-md uppercase transition-shadow disabled:opacity-60">
                                        {creating ? 'Starting…' : 'Start chat'}
                                    </button>
                                </form>
                            ) : !activeId ? (
                                <div className="flex-1 hidden sm:flex flex-col items-center justify-center gap-2 text-center px-8">
                                    <ChatBubbleOutlineIcon className="text-brand-200" style={{ fontSize: 64 }} />
                                    <p className="text-ink-soft font-medium">Select a chat to view the conversation</p>
                                    <p className="text-sm text-ink-muted">or start a new chat with support.</p>
                                </div>
                            ) : threadLoading && !activeTicket ? (
                                <Loader />
                            ) : activeTicket ? (
                                <>
                                    {/* thread header */}
                                    <div className="flex items-center gap-2 px-4 sm:px-6 py-3.5 border-b border-surface-border">
                                        <button type="button" onClick={backToList} className="sm:hidden text-ink-soft" aria-label="Back"><ArrowBackIcon /></button>
                                        <div className="min-w-0 flex-1">
                                            <h2 className="font-medium text-ink truncate">{activeTicket.subject}</h2>
                                            <span className="text-xs text-ink-muted capitalize">{activeTicket.category}</span>
                                        </div>
                                        <span className={`text-[10px] font-semibold tracking-wide rounded px-2 py-0.5 border uppercase whitespace-nowrap ${statusStyles[activeTicket.status] || statusStyles.open}`}>{activeTicket.status}</span>
                                    </div>

                                    {/* messages */}
                                    <div className="flex-1 overflow-y-auto px-4 sm:px-6 py-5 flex flex-col gap-4 bg-surface-muted/40">
                                        <Bubble author="user" message={activeTicket.message} at={activeTicket.createdAt} />
                                        {(activeTicket.replies || []).map((r, i) => (
                                            <Bubble key={i} author={r.author} message={r.message} at={r.at} />
                                        ))}
                                        <div ref={threadEndRef} />
                                    </div>

                                    {/* composer */}
                                    <form onSubmit={sendReply} className="flex items-end gap-2 border-t border-surface-border p-3 sm:p-4">
                                        <TextField
                                            value={reply}
                                            onChange={(e) => setReply(e.target.value)}
                                            fullWidth
                                            size="small"
                                            placeholder={activeTicket.status === 'closed' ? 'This chat is closed' : 'Type a message…'}
                                            multiline
                                            maxRows={4}
                                            disabled={activeTicket.status === 'closed' || replying}
                                        />
                                        <button
                                            type="submit"
                                            disabled={activeTicket.status === 'closed' || replying || !reply.trim()}
                                            className="bg-accent-gradient h-10 w-10 shrink-0 flex items-center justify-center text-white rounded-full shadow-soft hover:shadow-accent-glow transition-shadow disabled:opacity-50"
                                            aria-label="Send message"
                                        >
                                            <SendIcon sx={{ fontSize: 18 }} />
                                        </button>
                                    </form>
                                </>
                            ) : (
                                <div className="flex-1 flex items-center justify-center text-ink-muted">Chat not found.</div>
                            )}
                        </section>
                    </div>
                </div>
            </main>
        </>
    );
};

export default MyChats;
