import { useEffect, useMemo, useCallback, useRef, useState } from 'react';
import { useDispatch, useSelector } from 'react-redux';
import { useSnackbar } from 'notistack';
import AddCommentOutlinedIcon from '@mui/icons-material/AddCommentOutlined';
import ArrowBackIcon from '@mui/icons-material/ArrowBack';
import ChatBubbleOutlineIcon from '@mui/icons-material/ChatBubbleOutline';
import LockOutlinedIcon from '@mui/icons-material/LockOutlined';
import { Link } from 'react-router-dom';
import MetaData from '../Layouts/MetaData';
import MinCategory from '../Layouts/MinCategory';
import useChatStream from '../../hooks/useChatStream';
import useChatDesktopNotifications from '../../hooks/useChatDesktopNotifications';
import ConversationList from './ConversationList';
import MessageThread from './MessageThread';
import ChatComposer from './ChatComposer';
import ThreadSearch from './ThreadSearch';
import ForwardDialog from './ForwardDialog';
import PresenceIndicator from './PresenceIndicator';
import { conversationTitle, buildReplyPreview } from './chatUtils';
import {
    listConversations,
    loadMoreConversations,
    startConversation,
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
    markRead,
    sendTyping,
    setActiveConversation,
    clearActiveConversation,
    setChatSearch,
    setConversationState,
    deleteConversation,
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

// Customer live-support surface (scope='customer').
// Split-pane: ConversationList (left) + MessageThread (right) with the
// ChatComposer as its footer and a Support presence/last-seen header. All data
// lives in the `chat` slice; this surface only orchestrates thunks + composes
// the frozen leaf components — it owns no message state of its own.
const SCOPE = 'customer';
const VIEWER_ROLE = viewerRoleFor(SCOPE); // 'customer'
const EMPTY = [];

// Split-pane height. Replaces the old fixed `70vh` + `minHeight:520`:
//   • dvh (dynamic viewport height) tracks the *current* viewport so the pane
//     doesn't get clipped behind the mobile URL bar the way vh does.
//   • clamp floors at 26rem (keeps the thread usable on short/landscape phones
//     without the old hard 520px min that forced overflow) and caps at 46rem so
//     it doesn't sprawl on tall desktop monitors.
// dvh is the support baseline (Safari 15.4+, Chrome 108+, Firefox 101+ — all
// shipped 2022); below that the value is ignored and the flex column simply
// sizes to content.
const CHAT_SHELL_HEIGHT = 'clamp(26rem, 78dvh, 46rem)';

const CustomerChat = () => {
    const dispatch = useDispatch();
    const { enqueueSnackbar } = useSnackbar();

    const { isAuthenticated } = useSelector((state) => state.user);

    // Live SSE multiplex (message/receipt/typing/presence) into the slice while
    // this page is mounted. The hook is unchanged; we only subscribe to it.
    useChatStream();
    // P1-B desktop notification for incoming support messages while the tab is unfocused.
    useChatDesktopNotifications(VIEWER_ROLE);

    const conversations = useSelector(selectConversations);
    const activeId = useSelector(selectActiveId);
    const activeConversation = useSelector(selectActiveConversation);

    // List-level UI flags (documented public slice fields).
    const search = useSelector((s) => s.chat.search);
    const statusFilter = useSelector((s) => s.chat.statusFilter);
    const listLoading = useSelector((s) => s.chat.listLoading);
    const listAppending = useSelector((s) => s.chat.listAppending);
    const listHasMore = useSelector((s) => s.chat.listHasMore);
    const listCursor = useSelector((s) => s.chat.listCursor);
    const creating = useSelector((s) => s.chat.creating);
    const sending = useSelector((s) => s.chat.sending);
    const error = useSelector((s) => s.chat.error || s.chat.listError || s.chat.createError);

    // PERF: subscribe to the message bucket's items through the exported selector.
    // selectMessages returns the SAME array reference unless the bucket's items
    // actually change, so live typing/presence frames (which touch other slice
    // keys) never re-map the thread. Derived via useMemo per the WAVE-3 contract.
    const items = useSelector(
        useCallback((s) => (activeId ? selectMessages(s, activeId) : EMPTY), [activeId])
    );
    const messages = useMemo(() => items, [items]);

    // Bucket flags read as primitives so they stay referentially stable.
    const loading = useSelector((s) => (activeId ? selectMessageBucket(s, activeId).loading : false));
    const loadingOlder = useSelector((s) => (activeId ? selectMessageBucket(s, activeId).loadingOlder : false));
    const hasMore = useSelector((s) => (activeId ? selectMessageBucket(s, activeId).hasMore : false));
    const cursor = useSelector((s) => (activeId ? selectMessageBucket(s, activeId).cursor : null));

    const typing = useSelector((s) => (activeId ? selectTyping(s, activeId) : null));
    const typingLabel = typing ? 'Support is typing' : null;

    const blocked = !!activeConversation?.blocked;
    const closed = activeConversation?.status === 'closed';
    const peerTitle = activeConversation ? conversationTitle(activeConversation, SCOPE) : 'Flipkart Support';

    // P1-C quote-reply: the message the composer is currently replying to (or null).
    // Surface-local UI state (draft-scoped) — cleared on send and on thread switch.
    const [replyingTo, setReplyingTo] = useState(null);
    const [forwardMsg, setForwardMsg] = useState(null); // P2-C message being forwarded
    useEffect(() => { setReplyingTo(null); setForwardMsg(null); }, [activeId]);

    // Forward targets: the customer's OTHER conversations (same customer by definition).
    const forwardCandidates = conversations.filter((c) => (c.id || c._id) !== activeId);

    // A11y focus management (WCAG 2.4.3 Focus Order). Additive only — does not
    // change which conversation is shown or any dispatch:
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

    // --- list fetch (mount + debounced search) ------------------------------
    useEffect(() => {
        if (!isAuthenticated) return undefined;
        const t = setTimeout(() => {
            dispatch(listConversations({ search, status: statusFilter }, SCOPE));
        }, search ? 350 : 0);
        return () => clearTimeout(t);
    }, [dispatch, isAuthenticated, search, statusFilter]);

    // --- open: conversation + history + mark read ---------------------------
    useEffect(() => {
        if (!activeId) return;
        dispatch(getConversation(activeId, SCOPE));
        dispatch(loadMessages(activeId, {}, SCOPE)).then(() =>
            dispatch(markRead(activeId, undefined, SCOPE))
        );
    }, [dispatch, activeId]);

    // Mark read as new peer messages arrive on the open thread.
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

    const handleStartNew = async () => {
        try {
            await dispatch(startConversation({})); // find-or-create; reducer sets activeId
        } catch (_) { /* surfaced via error effect */ }
    };

    // P1-D per-row management (pin/archive/mute/delete-for-me). Maps the list's action
    // token to the right thunk; errors surface through the shared error effect.
    const handleConversationAction = (id, action) => {
        if (action === 'delete') {
            dispatch(deleteConversation(id, SCOPE)).catch(() => {});
            return;
        }
        const patch = {
            pin: { pinned: true },
            unpin: { pinned: false },
            mute: { muted: true },
            unmute: { muted: false },
            archive: { archived: true },
            unarchive: { archived: false },
        }[action];
        if (patch) dispatch(setConversationState(id, patch, SCOPE)).catch(() => {});
    };

    if (isAuthenticated === false) {
        return (
            <>
                <MetaData title="Live Chat" />
                <MinCategory />
                <main className="w-full mt-12 sm:mt-0">
                    <div className="max-w-2xl mx-auto px-3 sm:px-0 py-6 sm:py-10 mb-7 animate-fade-in motion-reduce:animate-none">
                        <div className="flex flex-col items-center gap-3 bg-white shadow-card rounded-xl p-8 sm:p-12 text-center">
                            <LockOutlinedIcon className="text-brand-300" style={{ fontSize: 56 }} />
                            <h1 className="font-display font-semibold text-xl text-ink">Sign in to chat with support</h1>
                            <p className="text-ink-soft max-w-md">Log in to start a live conversation with our support team.</p>
                            <Link to="/login?redirect=chat" className="mt-2 bg-accent-gradient px-8 py-2.5 text-sm font-semibold tracking-wide text-white shadow-soft hover:shadow-accent-glow rounded-md uppercase transition-shadow">Login</Link>
                        </div>
                    </div>
                </main>
            </>
        );
    }

    const threadHeader = (
        <div className="flex items-center gap-3 px-4 sm:px-6 py-3 border-b border-surface-border shrink-0">
            <button
                type="button"
                onClick={() => dispatch(clearActiveConversation())}
                className="sm:hidden text-ink-soft"
                aria-label="Back to conversations"
            >
                <ArrowBackIcon aria-hidden="true" />
            </button>
            <div className="min-w-0 flex-1">
                <h2 className="font-medium text-ink truncate">{peerTitle}</h2>
                <PresenceIndicator userId={null} size="sm" showLabel />
            </div>
            <ThreadSearch
                onSearch={(q) => dispatch(searchMessages(activeId, q, SCOPE))}
                peerLabel="Support"
                viewerRole={VIEWER_ROLE}
            />
            {closed && (
                // Contrast (WCAG 1.4.3): text-ink-soft (~8.9:1 on bg-surface-muted)
                // replaces text-ink-muted (4.43:1, fails AA). a11y handoff.
                <span className="text-[10px] font-semibold tracking-wide rounded px-2 py-0.5 border uppercase whitespace-nowrap text-ink-soft bg-surface-muted border-surface-border">
                    Closed
                </span>
            )}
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
            replyingTo={replyingTo}
            replyAuthorLabel={replyingTo && replyingTo.senderRole === VIEWER_ROLE ? 'your message' : 'Support'}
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
            <MetaData title="Live Chat" />
            <MinCategory />
            <main className="w-full mt-12 sm:mt-0">
                <div className="max-w-5xl mx-auto px-3 sm:px-0 py-6 sm:py-10 mb-7 animate-fade-in motion-reduce:animate-none">
                    <div
                        className="bg-white shadow-card rounded-xl overflow-hidden flex"
                        style={{ height: CHAT_SHELL_HEIGHT }}
                    >
                        {/* left: conversations */}
                        <aside ref={listPaneRef} className={`w-full sm:w-80 sm:border-r border-surface-border flex flex-col ${activeId ? 'hidden sm:flex' : 'flex'}`}>
                            <ConversationList
                                conversations={conversations}
                                activeId={activeId}
                                onSelect={(id) => dispatch(setActiveConversation(id))}
                                search={search}
                                onSearchChange={(v) => dispatch(setChatSearch(v))}
                                showStatusFilter={false}
                                loading={listLoading}
                                appending={listAppending}
                                hasMore={listHasMore}
                                onLoadMore={() => dispatch(loadMoreConversations({ search, status: statusFilter, cursor: listCursor }, SCOPE))}
                                scope={SCOPE}
                                title="Live Chat"
                                emptyHint="Start a new chat to message support."
                                onConversationAction={handleConversationAction}
                                headerAction={(
                                    <button
                                        type="button"
                                        onClick={handleStartNew}
                                        disabled={creating}
                                        className="flex items-center gap-1 text-sm font-medium text-brand-600 hover:text-brand-800 transition-colors disabled:opacity-50"
                                    >
                                        <AddCommentOutlinedIcon sx={{ fontSize: 18 }} aria-hidden="true" /> {creating ? 'Starting…' : 'New'}
                                    </button>
                                )}
                            />
                        </aside>

                        {/* right: thread */}
                        <section ref={threadPaneRef} className={`flex-1 min-w-0 flex flex-col ${activeId ? 'flex' : 'hidden sm:flex'}`}>
                            {activeId ? (
                                <MessageThread
                                    messages={messages}
                                    viewerRole={VIEWER_ROLE}
                                    peerLabel="Support"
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
                                    header={threadHeader}
                                    footer={threadFooter}
                                />
                            ) : (
                                <div className="flex-1 hidden sm:flex flex-col items-center justify-center gap-2 text-center px-8">
                                    <ChatBubbleOutlineIcon className="text-brand-200" style={{ fontSize: 64 }} />
                                    <p className="text-ink-soft font-medium">Select a chat to view the conversation</p>
                                    <p className="text-sm text-ink-muted">or start a new chat with support.</p>
                                </div>
                            )}
                        </section>
                    </div>
                </div>
            </main>

            <ForwardDialog
                open={!!forwardMsg}
                conversations={forwardCandidates}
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

export default CustomerChat;
