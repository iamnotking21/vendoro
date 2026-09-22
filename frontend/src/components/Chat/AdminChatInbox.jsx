import { useEffect, useMemo, useCallback, useState, useRef } from 'react';
import { useDispatch, useSelector } from 'react-redux';
import { useSnackbar } from 'notistack';
import Dialog from '@mui/material/Dialog';
import DialogTitle from '@mui/material/DialogTitle';
import DialogContent from '@mui/material/DialogContent';
import DialogActions from '@mui/material/DialogActions';
import FormControl from '@mui/material/FormControl';
import InputLabel from '@mui/material/InputLabel';
import Select from '@mui/material/Select';
import MenuItem from '@mui/material/MenuItem';
import TextField from '@mui/material/TextField';
import ArrowBackIcon from '@mui/icons-material/ArrowBack';
import ChatBubbleOutlineIcon from '@mui/icons-material/ChatBubbleOutline';
import CheckCircleOutlineIcon from '@mui/icons-material/CheckCircleOutline';
import ReplayIcon from '@mui/icons-material/Replay';
import BlockIcon from '@mui/icons-material/Block';
import LockOpenIcon from '@mui/icons-material/LockOpen';
import FlagOutlinedIcon from '@mui/icons-material/FlagOutlined';
import MetaData from '../Layouts/MetaData';
import useChatStream from '../../hooks/useChatStream';
import useChatDesktopNotifications from '../../hooks/useChatDesktopNotifications';
import ConversationList from './ConversationList';
import MessageThread from './MessageThread';
import ChatComposer from './ChatComposer';
import ThreadSearch from './ThreadSearch';
import ForwardDialog from './ForwardDialog';
import PresenceIndicator from './PresenceIndicator';
import { conversationTitle, REPORT_REASONS, buildReplyPreview } from './chatUtils';
import {
    listConversations,
    loadMoreConversations,
    getConversation,
    loadMessages,
    loadOlderMessages,
    sendMessage,
    uploadAttachment,
    retryMessage,
    discardMessage,
    toggleReaction,
    editMessage,
    deleteMessageForEveryone,
    forwardMessage,
    searchMessages,
    fetchLinkPreview,
    setConversationState,
    markRead,
    sendTyping,
    updateConversation,
    reportConversation,
    setActiveConversation,
    clearActiveConversation,
    setChatSearch,
    setChatStatusFilter,
    clearChatErrors,
    viewerRoleFor,
} from '../../actions/chatAction';
import {
    selectConversations,
    selectActiveId,
    selectActiveConversation,
    selectMessages,
    selectMessageBucket,
    selectTyping,
} from '../../reducers/chatReducer';

// Admin live-chat inbox surface (scope='admin'). Same split-pane as the customer
// surface bound to the admin scope, PLUS conversation-management actions on the
// active thread: close/reopen + block/unblock (updateConversation) and report
// (reportConversation, frozen reason enum). Rendered inside the admin Dashboard
// shell, so it emits no page chrome of its own.
const SCOPE = 'admin';
const VIEWER_ROLE = viewerRoleFor(SCOPE); // 'support'
const EMPTY = [];

// Split-pane height inside the Dashboard shell. Replaces the old fixed
// `calc(100vh - 220px)` + `minHeight:520`.
//
// The 220px offset is the vertical chrome stacked above this pane. Measured
// against the actual Dashboard (components/Admin/Dashboard.jsx) at the sm+
// desktop layout:
//     56  global navbar      (<main> mt-14)
//   + 64  sticky admin bar   (header h-16)
//   + 32  content top pad    (wrapper sm:p-8)
//   + 32  "Live Chat" h1     (text-2xl line-height)
//   + 24  flex gap-6         (h1 row → pane)
//   ─────
//    208  actual offset
// 220 is a deliberately conservative round-up that also leaves a little room for
// the wrapper's pb-10; it is correct (errs ~12px short of the viewport bottom
// rather than overflowing). If the Dashboard chrome changes, update this value.
//
// 100dvh (not 100vh) so the pane tracks the live viewport and isn't clipped
// behind the mobile URL bar. min() floors the pane on short/landscape viewports
// where (100dvh - 220px) would collapse, without the old hard 520px min that
// forced page overflow.
const ADMIN_CHAT_OFFSET = '220px';
const ADMIN_CHAT_HEIGHT = `max(24rem, calc(100dvh - ${ADMIN_CHAT_OFFSET}))`;

const AdminChatInbox = () => {
    const dispatch = useDispatch();
    const { enqueueSnackbar } = useSnackbar();
    const [reportOpen, setReportOpen] = useState(false);
    const [reportReason, setReportReason] = useState('spam');
    const [reportDetails, setReportDetails] = useState('');
    // P1-C quote-reply target (surface-local; cleared on send + thread switch — see below).
    const [replyingTo, setReplyingTo] = useState(null);
    const [forwardMsg, setForwardMsg] = useState(null); // P2-C message being forwarded

    // Live SSE multiplex into the slice while this page is mounted.
    useChatStream();
    // P1-B desktop notification for incoming customer messages while the tab is unfocused.
    useChatDesktopNotifications(VIEWER_ROLE);

    const conversations = useSelector(selectConversations);
    const activeId = useSelector(selectActiveId);
    const activeConversation = useSelector(selectActiveConversation);

    const search = useSelector((s) => s.chat.search);
    const statusFilter = useSelector((s) => s.chat.statusFilter);
    const listLoading = useSelector((s) => s.chat.listLoading);
    const listAppending = useSelector((s) => s.chat.listAppending);
    const listHasMore = useSelector((s) => s.chat.listHasMore);
    const listCursor = useSelector((s) => s.chat.listCursor);
    const sending = useSelector((s) => s.chat.sending);
    const updating = useSelector((s) => s.chat.updating);
    const reporting = useSelector((s) => s.chat.reporting);
    const error = useSelector((s) => s.chat.error || s.chat.listError);

    // PERF: stable items reference via the exported selector (see CustomerChat).
    const items = useSelector(
        useCallback((s) => (activeId ? selectMessages(s, activeId) : EMPTY), [activeId])
    );
    const messages = useMemo(() => items, [items]);

    const loading = useSelector((s) => (activeId ? selectMessageBucket(s, activeId).loading : false));
    const loadingOlder = useSelector((s) => (activeId ? selectMessageBucket(s, activeId).loadingOlder : false));
    const hasMore = useSelector((s) => (activeId ? selectMessageBucket(s, activeId).hasMore : false));
    const cursor = useSelector((s) => (activeId ? selectMessageBucket(s, activeId).cursor : null));

    const typing = useSelector((s) => (activeId ? selectTyping(s, activeId) : null));
    const typingLabel = typing ? 'Customer is typing' : null;

    const blocked = !!activeConversation?.blocked;
    const closed = activeConversation?.status === 'closed';
    const customerId = activeConversation?.customer || null;
    const peerTitle = activeConversation ? conversationTitle(activeConversation, SCOPE) : 'Conversation';

    // A11y focus management (WCAG 2.4.3 Focus Order). Additive only:
    //   • conversation opened/switched → move focus into the message log
    //   • mobile "Back" (activeId cleared) → return focus to the originating row
    const listPaneRef = useRef(null);
    const threadPaneRef = useRef(null);
    const prevActiveIdRef = useRef(null);

    useEffect(() => {
        const prev = prevActiveIdRef.current;
        if (activeId && activeId !== prev) {
            const pane = threadPaneRef.current;
            if (pane) requestAnimationFrame(() => pane.querySelector('[data-chat-log]')?.focus());
        } else if (!activeId && prev) {
            const list = listPaneRef.current;
            if (list) requestAnimationFrame(() => list.querySelector(`[data-conversation-id="${prev}"]`)?.focus());
        }
        prevActiveIdRef.current = activeId;
    }, [activeId]);

    // Clear any active quote-reply when switching threads (P1-C, draft-scoped).
    useEffect(() => { setReplyingTo(null); setForwardMsg(null); }, [activeId]);

    // --- list fetch (mount + debounced search + status filter) --------------
    useEffect(() => {
        const t = setTimeout(() => {
            dispatch(listConversations({ search, status: statusFilter }, SCOPE));
        }, search ? 350 : 0);
        return () => clearTimeout(t);
    }, [dispatch, search, statusFilter]);

    // --- open: conversation + history + mark read (support side) ------------
    useEffect(() => {
        if (!activeId) return;
        dispatch(getConversation(activeId, SCOPE));
        dispatch(loadMessages(activeId, {}, SCOPE)).then(() =>
            dispatch(markRead(activeId, undefined, SCOPE))
        );
    }, [dispatch, activeId]);

    const lastMsg = messages[messages.length - 1];
    useEffect(() => {
        if (activeId && lastMsg && lastMsg.senderRole !== VIEWER_ROLE && !lastMsg.pending) {
            dispatch(markRead(activeId, undefined, SCOPE));
        }
    }, [dispatch, activeId, lastMsg?.id, lastMsg?.senderRole, lastMsg?.pending]);

    useEffect(() => {
        if (error) {
            enqueueSnackbar(error, { variant: 'error' });
            dispatch(clearChatErrors());
        }
    }, [dispatch, error, enqueueSnackbar]);

    const toggleClosed = async () => {
        try {
            await dispatch(updateConversation(activeId, { status: closed ? 'open' : 'closed' }, SCOPE));
            enqueueSnackbar(closed ? 'Conversation reopened' : 'Conversation closed', { variant: 'success' });
        } catch (_) { /* surfaced via error effect */ }
    };

    const toggleBlocked = async () => {
        try {
            await dispatch(updateConversation(activeId, { blocked: !blocked }, SCOPE));
            enqueueSnackbar(blocked ? 'Customer unblocked' : 'Customer blocked', { variant: 'success' });
        } catch (_) { /* surfaced via error effect */ }
    };

    // P2 admin inbox management — pin/archive only (per-admin-user). No mute/delete on a
    // shared, team-visible thread. Maps the list's action token to the admin /state thunk.
    const handleConversationAction = (id, action) => {
        const patch = {
            pin: { pinned: true },
            unpin: { pinned: false },
            archive: { archived: true },
            unarchive: { archived: false },
        }[action];
        if (patch) dispatch(setConversationState(id, patch, SCOPE)).catch(() => {});
    };

    const submitReport = async () => {
        try {
            const payload = { reason: reportReason };
            if (reportDetails.trim()) payload.details = reportDetails.trim();
            await dispatch(reportConversation(activeId, payload, SCOPE));
            enqueueSnackbar('Conversation reported', { variant: 'success' });
            setReportOpen(false);
            setReportReason('spam');
            setReportDetails('');
        } catch (_) { /* surfaced via error effect */ }
    };

    const actionBtn = 'flex items-center gap-1 text-xs font-medium px-2.5 py-1.5 rounded-md border border-surface-border text-ink-soft hover:bg-surface-muted transition-colors disabled:opacity-50';

    const threadHeader = (
        <div className="flex items-center gap-3 px-4 sm:px-6 py-3 border-b border-surface-border shrink-0">
            <button
                type="button"
                onClick={() => dispatch(clearActiveConversation())}
                className="sm:hidden text-ink-soft"
                aria-label="Back to inbox"
            >
                <ArrowBackIcon aria-hidden="true" />
            </button>
            <div className="min-w-0 flex-1">
                <h2 className="font-medium text-ink truncate">{peerTitle}</h2>
                <PresenceIndicator userId={customerId} size="sm" showLabel />
            </div>
            <div className="flex items-center gap-2 shrink-0">
                <ThreadSearch
                    onSearch={(q) => dispatch(searchMessages(activeId, q, SCOPE))}
                    peerLabel="Customer"
                    viewerRole={VIEWER_ROLE}
                />
                {/*
                  A11y (WCAG 4.1.2 Name/Role/Value): the visible labels are hidden
                  below `sm`, leaving an icon-only button. The MUI icon is aria-hidden
                  by default, so an explicit aria-label on the button supplies the
                  accessible name at every breakpoint (and stays in sync with state).
                */}
                <button
                    type="button"
                    onClick={toggleClosed}
                    disabled={updating}
                    className={actionBtn}
                    aria-label={closed ? 'Reopen conversation' : 'Close conversation'}
                >
                    {closed ? <ReplayIcon sx={{ fontSize: 16 }} /> : <CheckCircleOutlineIcon sx={{ fontSize: 16 }} />}
                    <span className="hidden sm:inline">{closed ? 'Reopen' : 'Close'}</span>
                </button>
                <button
                    type="button"
                    onClick={toggleBlocked}
                    disabled={updating}
                    className={actionBtn}
                    aria-label={blocked ? 'Unblock customer' : 'Block customer'}
                >
                    {blocked ? <LockOpenIcon sx={{ fontSize: 16 }} /> : <BlockIcon sx={{ fontSize: 16 }} />}
                    <span className="hidden sm:inline">{blocked ? 'Unblock' : 'Block'}</span>
                </button>
                <button
                    type="button"
                    onClick={() => setReportOpen(true)}
                    className={actionBtn}
                    aria-label="Report conversation"
                >
                    <FlagOutlinedIcon sx={{ fontSize: 16 }} />
                    <span className="hidden sm:inline">Report</span>
                </button>
            </div>
        </div>
    );

    const replyOptions = () =>
        (replyingTo ? { replyTo: replyingTo.id, replyPreview: buildReplyPreview(replyingTo) } : {});

    const threadFooter = (
        <ChatComposer
            conversationId={activeId}
            blocked={blocked}
            closed={closed}
            sending={sending}
            placeholder="Reply to the customer…"
            replyingTo={replyingTo}
            replyAuthorLabel={replyingTo && replyingTo.senderRole === VIEWER_ROLE ? 'your message' : 'the customer'}
            onCancelReply={() => setReplyingTo(null)}
            onSend={(body, attachments = []) => {
                dispatch(sendMessage(activeId, body, SCOPE, attachments, replyOptions()));
                setReplyingTo(null);
            }}
            onUpload={(file, onProgress) => dispatch(uploadAttachment(SCOPE, file, onProgress))}
            onTyping={(isTyping) => dispatch(sendTyping(activeId, isTyping, SCOPE))}
        />
    );

    return (
        <>
            <MetaData title="Live Chat | Admin" />

            <div className="flex flex-col sm:flex-row sm:justify-between sm:items-center gap-3">
                <h1 className="text-xl sm:text-2xl font-bold font-display text-ink tracking-tight shrink-0">Live Chat</h1>
            </div>

            <div
                className="bg-surface border border-surface-border rounded-2xl shadow-soft overflow-hidden flex"
                style={{ height: ADMIN_CHAT_HEIGHT }}
            >
                {/* left: inbox */}
                <aside ref={listPaneRef} className={`w-full sm:w-80 sm:border-r border-surface-border flex flex-col ${activeId ? 'hidden sm:flex' : 'flex'}`}>
                    <ConversationList
                        conversations={conversations}
                        activeId={activeId}
                        onSelect={(id) => dispatch(setActiveConversation(id))}
                        search={search}
                        onSearchChange={(v) => dispatch(setChatSearch(v))}
                        statusFilter={statusFilter}
                        onStatusFilterChange={(v) => dispatch(setChatStatusFilter(v))}
                        showStatusFilter
                        loading={listLoading}
                        appending={listAppending}
                        hasMore={listHasMore}
                        onLoadMore={() => dispatch(loadMoreConversations({ search, status: statusFilter, cursor: listCursor }, SCOPE))}
                        scope={SCOPE}
                        title="Inbox"
                        emptyHint="Customer conversations will appear here."
                        onConversationAction={handleConversationAction}
                        actions={['pin', 'archive']}
                    />
                </aside>

                {/* right: thread */}
                <section ref={threadPaneRef} className={`flex-1 min-w-0 flex flex-col ${activeId ? 'flex' : 'hidden sm:flex'}`}>
                    {activeId ? (
                        <MessageThread
                            messages={messages}
                            viewerRole={VIEWER_ROLE}
                            peerLabel="Customer"
                            loading={loading}
                            loadingOlder={loadingOlder}
                            hasMore={hasMore}
                            typingLabel={typingLabel}
                            onLoadOlder={() => cursor && dispatch(loadOlderMessages(activeId, cursor, {}, SCOPE))}
                            onRetry={(m) => dispatch(retryMessage(activeId, m.id, m.body, SCOPE, m.attachments, m.replyTo ? { replyTo: m.replyTo, replyPreview: m.replyPreview } : {}))}
                            onDiscard={(m) => dispatch(discardMessage(activeId, m.id))}
                            onReply={(m) => setReplyingTo(m)}
                            onReact={(m, emoji) => dispatch(toggleReaction(activeId, m.id, emoji, SCOPE)).catch(() => {})}
                            onForward={(m) => setForwardMsg(m)}
                            onLinkPreview={(u) => dispatch(fetchLinkPreview(u, SCOPE))}
                            onEdit={(m, body) => dispatch(editMessage(activeId, m.id, body, SCOPE)).catch(() => {})}
                            onDelete={(m) => {
                                // eslint-disable-next-line no-alert
                                if (window.confirm('Delete this message for everyone?')) {
                                    dispatch(deleteMessageForEveryone(activeId, m.id, SCOPE)).catch(() => {});
                                }
                            }}
                            canModerate
                            header={threadHeader}
                            footer={threadFooter}
                        />
                    ) : (
                        <div className="flex-1 hidden sm:flex flex-col items-center justify-center gap-2 text-center px-8">
                            <ChatBubbleOutlineIcon className="text-brand-200" style={{ fontSize: 64 }} />
                            <p className="text-ink-soft font-medium">Select a conversation</p>
                            <p className="text-sm text-ink-muted">Pick a customer chat from the inbox to reply.</p>
                        </div>
                    )}
                </section>
            </div>

            {/* report dialog (frozen reason enum). MUI Dialog provides the focus trap,
                initial focus to the first field, Escape-to-close (onClose) and focus
                return to the trigger on close; we add aria-labelledby so the dialog has
                an accessible name (WCAG 4.1.2) — matching the house pattern in Actions.jsx. */}
            <Dialog open={reportOpen} onClose={() => setReportOpen(false)} fullWidth maxWidth="xs" aria-labelledby="report-dialog-title">
                <DialogTitle id="report-dialog-title">Report conversation</DialogTitle>
                <DialogContent className="flex flex-col gap-4 pt-1">
                    <FormControl size="small" fullWidth sx={{ mt: 1 }}>
                        <InputLabel id="report-reason">Reason</InputLabel>
                        <Select
                            labelId="report-reason"
                            value={reportReason}
                            label="Reason"
                            onChange={(e) => setReportReason(e.target.value)}
                        >
                            {REPORT_REASONS.map((r) => (
                                <MenuItem key={r.value} value={r.value}>{r.label}</MenuItem>
                            ))}
                        </Select>
                    </FormControl>
                    <TextField
                        value={reportDetails}
                        onChange={(e) => setReportDetails(e.target.value)}
                        label="Details (optional)"
                        size="small"
                        fullWidth
                        multiline
                        minRows={3}
                    />
                </DialogContent>
                <DialogActions sx={{ px: 3, pb: 2 }}>
                    <button type="button" onClick={() => setReportOpen(false)} className="px-4 py-2 text-sm font-medium text-ink-soft hover:text-ink transition-colors">
                        Cancel
                    </button>
                    <button
                        type="button"
                        onClick={submitReport}
                        disabled={reporting}
                        className="bg-accent-gradient px-6 py-2 text-sm font-semibold tracking-wide text-white shadow-soft hover:shadow-accent-glow rounded-md transition-shadow disabled:opacity-60"
                    >
                        {reporting ? 'Reporting…' : 'Submit report'}
                    </button>
                </DialogActions>
            </Dialog>

            <ForwardDialog
                open={!!forwardMsg}
                // Same-customer guard mirrored on the client: only this customer's OTHER threads.
                conversations={conversations.filter((c) => activeConversation
                    && c.customer === activeConversation.customer
                    && (c.id || c._id) !== activeId)}
                scope={SCOPE}
                onForward={(toId) => {
                    if (forwardMsg) {
                        dispatch(forwardMessage(activeId, forwardMsg.id, toId, SCOPE))
                            .then(() => enqueueSnackbar('Message forwarded', { variant: 'success' }))
                            .catch(() => {});
                    }
                }}
                onClose={() => setForwardMsg(null)}
            />
        </>
    );
};

export default AdminChatInbox;
