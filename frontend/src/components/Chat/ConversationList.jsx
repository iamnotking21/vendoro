import FormControl from '@mui/material/FormControl';
import InputLabel from '@mui/material/InputLabel';
import Select from '@mui/material/Select';
import MenuItem from '@mui/material/MenuItem';
import TextField from '@mui/material/TextField';
import InputAdornment from '@mui/material/InputAdornment';
import SearchIcon from '@mui/icons-material/Search';
import ChatBubbleOutlineIcon from '@mui/icons-material/ChatBubbleOutline';
import BlockIcon from '@mui/icons-material/Block';
import Loader from '../Layouts/Loader';
import PresenceIndicator from './PresenceIndicator';
import { cid, conversationTitle, previewText, fmtTime } from './chatUtils';

// Reusable conversation list (PRIMITIVE-LEVEL, store-agnostic via props).
// Rows are expected pre-sorted by lastMessageAt desc (the slice's selector does
// this). The surface owns the data + the debounced search dispatch; this
// component just renders + raises events.
//
// Presence dot per row:
//   scope='customer' → peer is the shared Support desk  → <PresenceIndicator userId={null} />
//   scope='admin'    → peer is the row's customer        → <PresenceIndicator userId={conv.customer} />
//
// A11y decision (WCAG 2.1.1 Keyboard, 4.1.2 Name/Role/Value): rows stay native
// <button>s rather than adopting listbox/option + roving tabindex. Each row is an
// independent navigation/activation action (open this conversation), not a
// single-select value within a widget, so the native button already gives us
// individual Tab focus, Enter/Space activation and a computed accessible name for
// free — listbox semantics would be heavier and would have to re-implement all of
// that. aria-current marks the open row; the accessible name is composed from the
// presence text (PresenceIndicator sr-only), title, unread count and timestamp.
const ConversationList = ({
    conversations = [],
    activeId,
    onSelect,
    search = '',
    onSearchChange,
    statusFilter = '',
    onStatusFilterChange,
    showStatusFilter = true,
    loading = false,
    appending = false,
    hasMore = false,
    onLoadMore,
    scope = 'customer',
    title = 'Chats',
    headerAction = null,
    emptyHint = 'No conversations yet.',
}) => {
    // Near-bottom scroll → fetch the next cursor page (support inbox infinite scroll).
    const handleScroll = (e) => {
        if (!hasMore || appending || !onLoadMore) return;
        const el = e.currentTarget;
        if (el.scrollHeight - el.scrollTop - el.clientHeight < 48) onLoadMore();
    };

    return (
        <div className="flex flex-col h-full min-h-0">
            {/* header */}
            <div className="flex items-center justify-between px-4 py-4 border-b border-surface-border shrink-0">
                <h2 className="font-display font-semibold text-lg text-ink">{title}</h2>
                {headerAction}
            </div>

            {/* search + filter */}
            <div className="flex flex-col gap-2 px-3 py-3 border-b border-surface-border shrink-0">
                <TextField
                    value={search}
                    onChange={(e) => onSearchChange?.(e.target.value)}
                    fullWidth
                    size="small"
                    placeholder="Search conversations"
                    aria-label="Search conversations"
                    InputProps={{
                        startAdornment: (
                            <InputAdornment position="start">
                                <SearchIcon sx={{ fontSize: 18 }} className="text-ink-muted" />
                            </InputAdornment>
                        ),
                    }}
                />
                {showStatusFilter && (
                    <FormControl size="small" fullWidth>
                        <InputLabel id="chat-status-filter">Status</InputLabel>
                        <Select
                            labelId="chat-status-filter"
                            value={statusFilter}
                            label="Status"
                            onChange={(e) => onStatusFilterChange?.(e.target.value)}
                        >
                            <MenuItem value="">All</MenuItem>
                            <MenuItem value="open">Open</MenuItem>
                            <MenuItem value="closed">Closed</MenuItem>
                        </Select>
                    </FormControl>
                )}
            </div>

            {/* rows */}
            <div className="flex-1 min-h-0 overflow-y-auto" onScroll={handleScroll}>
                {loading && conversations.length === 0 ? (
                    <Loader />
                ) : conversations.length === 0 ? (
                    <div className="flex flex-col items-center gap-2 py-16 px-6 text-center">
                        <ChatBubbleOutlineIcon className="text-brand-300" style={{ fontSize: 48 }} />
                        <p className="text-ink-soft font-medium">No conversations</p>
                        <p className="text-sm text-ink-muted">{emptyHint}</p>
                    </div>
                ) : (
                    <>
                        {conversations.map((conv) => {
                            const id = cid(conv);
                            const isActive = id === activeId;
                            const unread = conv.unreadCount || 0;
                            const peerUserId = scope === 'admin' ? conv.customer : null;
                            return (
                                <button
                                    key={id}
                                    type="button"
                                    data-conversation-id={id}
                                    aria-current={isActive ? 'true' : undefined}
                                    onClick={() => onSelect?.(id)}
                                    className={`w-full text-left px-4 py-3 border-b border-surface-border hover:bg-brand-50/60 transition-colors ${isActive ? 'bg-brand-50' : ''}`}
                                >
                                    <div className="flex items-center gap-2">
                                        <PresenceIndicator userId={peerUserId} size="sm" />
                                        <span className={`flex-1 min-w-0 truncate text-sm ${unread ? 'font-semibold text-ink' : 'font-medium text-ink'}`}>
                                            {conversationTitle(conv, scope)}
                                        </span>
                                        {conv.blocked && (
                                            <>
                                                <BlockIcon className="text-red-400 shrink-0" sx={{ fontSize: 15 }} aria-hidden="true" />
                                                <span className="sr-only">Blocked</span>
                                            </>
                                        )}
                                        {conv.status === 'closed' && (
                                            // Contrast (WCAG 1.4.3): text-ink-soft (#3c4658 ≈ 8.9:1 on
                                            // bg-surface-muted) replaces text-ink-muted (4.43:1, fails AA
                                            // for this small uppercase text). a11y handoff.
                                            <span className="text-[9px] font-semibold tracking-wide rounded px-1.5 py-0.5 border uppercase whitespace-nowrap text-ink-soft bg-surface-muted border-surface-border">
                                                Closed
                                            </span>
                                        )}
                                    </div>
                                    <div className="flex items-center justify-between gap-2 mt-1">
                                        <span className={`text-xs truncate ${unread ? 'text-ink-soft' : 'text-ink-muted'}`}>
                                            {previewText(conv)}
                                        </span>
                                        <div className="flex items-center gap-2 shrink-0">
                                            {unread > 0 && (
                                                <span className="min-w-[18px] h-[18px] px-1 inline-flex items-center justify-center text-[10px] font-bold text-white bg-brand-600 rounded-full">
                                                    {unread > 99 ? '99+' : unread}
                                                    <span className="sr-only"> unread messages</span>
                                                </span>
                                            )}
                                            <span className="text-[10px] text-ink-muted whitespace-nowrap">
                                                {fmtTime(conv.lastMessageAt)}
                                            </span>
                                        </div>
                                    </div>
                                </button>
                            );
                        })}
                        {appending && (
                            <div className="py-3 text-center text-xs text-ink-muted">Loading more…</div>
                        )}
                        {hasMore && !appending && (
                            <button
                                type="button"
                                onClick={() => onLoadMore?.()}
                                className="w-full py-3 text-center text-xs font-medium text-brand-600 hover:text-brand-800 transition-colors"
                            >
                                Load more
                            </button>
                        )}
                    </>
                )}
            </div>
        </div>
    );
};

export default ConversationList;
