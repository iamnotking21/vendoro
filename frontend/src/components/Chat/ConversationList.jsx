import { useState } from 'react';
import FormControl from '@mui/material/FormControl';
import InputLabel from '@mui/material/InputLabel';
import Select from '@mui/material/Select';
import MenuItem from '@mui/material/MenuItem';
import Menu from '@mui/material/Menu';
import ListItemIcon from '@mui/material/ListItemIcon';
import IconButton from '@mui/material/IconButton';
import TextField from '@mui/material/TextField';
import InputAdornment from '@mui/material/InputAdornment';
import SearchIcon from '@mui/icons-material/Search';
import ChatBubbleOutlineIcon from '@mui/icons-material/ChatBubbleOutline';
import BlockIcon from '@mui/icons-material/Block';
import MoreVertIcon from '@mui/icons-material/MoreVert';
import PushPinIcon from '@mui/icons-material/PushPin';
import PushPinOutlinedIcon from '@mui/icons-material/PushPinOutlined';
import NotificationsOffOutlinedIcon from '@mui/icons-material/NotificationsOffOutlined';
import ArchiveOutlinedIcon from '@mui/icons-material/ArchiveOutlined';
import DeleteOutlineIcon from '@mui/icons-material/DeleteOutline';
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
    // P1-D: when provided, each row gets a kebab menu raising
    // onConversationAction(id, 'pin'|'unpin'|'mute'|'unmute'|'archive'|'delete').
    // Omitted (e.g. the shared-support inbox) → no per-row management UI.
    onConversationAction,
    // Which management actions the menu offers (customer gets all; the admin inbox gets
    // 'pin'+'archive' only — mute/delete don't apply to a shared, team-visible thread).
    actions = ['pin', 'mute', 'archive', 'delete'],
}) => {
    // Near-bottom scroll → fetch the next cursor page (support inbox infinite scroll).
    const handleScroll = (e) => {
        if (!hasMore || appending || !onLoadMore) return;
        const el = e.currentTarget;
        if (el.scrollHeight - el.scrollTop - el.clientHeight < 48) onLoadMore();
    };

    // Per-row management menu (single shared MUI Menu anchored to the open row's kebab).
    const [menu, setMenu] = useState({ anchor: null, conv: null });
    const closeMenu = () => setMenu({ anchor: null, conv: null });
    const runAction = (action) => {
        const c = menu.conv;
        closeMenu();
        if (c) onConversationAction?.(cid(c), action);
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
                                <div key={id} className="relative group">
                                <button
                                    type="button"
                                    data-conversation-id={id}
                                    aria-current={isActive ? 'true' : undefined}
                                    onClick={() => onSelect?.(id)}
                                    className={`w-full text-left px-4 py-3 border-b border-surface-border hover:bg-brand-50/60 transition-colors ${isActive ? 'bg-brand-50' : ''} ${onConversationAction ? 'pr-9' : ''}`}
                                >
                                    <div className="flex items-center gap-2">
                                        <PresenceIndicator userId={peerUserId} size="sm" />
                                        {conv.pinned && (
                                            <>
                                                <PushPinIcon className="text-brand-500 shrink-0" sx={{ fontSize: 14 }} aria-hidden="true" />
                                                <span className="sr-only">Pinned</span>
                                            </>
                                        )}
                                        <span className={`flex-1 min-w-0 truncate text-sm ${unread ? 'font-semibold text-ink' : 'font-medium text-ink'}`}>
                                            {conversationTitle(conv, scope)}
                                        </span>
                                        {conv.muted && (
                                            <>
                                                <NotificationsOffOutlinedIcon className="text-ink-muted shrink-0" sx={{ fontSize: 14 }} aria-hidden="true" />
                                                <span className="sr-only">Muted</span>
                                            </>
                                        )}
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
                                {onConversationAction && (
                                    <IconButton
                                        size="small"
                                        onClick={(e) => { e.stopPropagation(); setMenu({ anchor: e.currentTarget, conv }); }}
                                        aria-label={`Options for ${conversationTitle(conv, scope)}`}
                                        className="!absolute top-2 right-1.5 opacity-100 sm:opacity-0 sm:group-hover:opacity-100 focus:opacity-100 transition-opacity"
                                    >
                                        <MoreVertIcon sx={{ fontSize: 18 }} />
                                    </IconButton>
                                )}
                                </div>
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

            {/* P1-D per-row management menu (single instance; anchored to the open kebab). */}
            {onConversationAction && (
                <Menu
                    anchorEl={menu.anchor}
                    open={!!menu.anchor}
                    onClose={closeMenu}
                    anchorOrigin={{ vertical: 'bottom', horizontal: 'right' }}
                    transformOrigin={{ vertical: 'top', horizontal: 'right' }}
                >
                    {actions.includes('pin') && (
                        <MenuItem onClick={() => runAction(menu.conv?.pinned ? 'unpin' : 'pin')}>
                            <ListItemIcon>
                                {menu.conv?.pinned
                                    ? <PushPinOutlinedIcon fontSize="small" />
                                    : <PushPinIcon fontSize="small" />}
                            </ListItemIcon>
                            {menu.conv?.pinned ? 'Unpin' : 'Pin'}
                        </MenuItem>
                    )}
                    {actions.includes('mute') && (
                        <MenuItem onClick={() => runAction(menu.conv?.muted ? 'unmute' : 'mute')}>
                            <ListItemIcon><NotificationsOffOutlinedIcon fontSize="small" /></ListItemIcon>
                            {menu.conv?.muted ? 'Unmute' : 'Mute'}
                        </MenuItem>
                    )}
                    {actions.includes('archive') && (
                        <MenuItem onClick={() => runAction(menu.conv?.archived ? 'unarchive' : 'archive')}>
                            <ListItemIcon><ArchiveOutlinedIcon fontSize="small" /></ListItemIcon>
                            {menu.conv?.archived ? 'Unarchive' : 'Archive'}
                        </MenuItem>
                    )}
                    {actions.includes('delete') && (
                        <MenuItem onClick={() => runAction('delete')} className="!text-red-600">
                            <ListItemIcon><DeleteOutlineIcon fontSize="small" className="text-red-600" /></ListItemIcon>
                            Delete for me
                        </MenuItem>
                    )}
                </Menu>
            )}
        </div>
    );
};

export default ConversationList;
