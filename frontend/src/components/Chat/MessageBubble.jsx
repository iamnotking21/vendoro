import { useState } from 'react';
import ReplyIcon from '@mui/icons-material/Reply';
import AddReactionOutlinedIcon from '@mui/icons-material/AddReactionOutlined';
import EditOutlinedIcon from '@mui/icons-material/EditOutlined';
import DeleteOutlineIcon from '@mui/icons-material/DeleteOutline';
import ForwardOutlinedIcon from '@mui/icons-material/ForwardOutlined';
import ShortcutIcon from '@mui/icons-material/Shortcut';
import DoNotDisturbAltIcon from '@mui/icons-material/DoNotDisturbAlt';
import DeliveryTicks from './DeliveryTicks';
import MessageAttachments from './MessageAttachments';
import LinkPreview from './LinkPreview';
import { fmtClock, replyQuoteText, replyQuoteAuthor, REACTION_EMOJIS, aggregateReactions, extractFirstUrl } from './chatUtils';

// One chat bubble. Alignment is driven by `mine` (computed by the thread from
// message.senderRole === viewerRole), matching the legacy MyChats bubble look:
// own messages = brand fill, right; peer = neutral surface, left.
// A failed optimistic row ({ failed:true }) surfaces retry/discard affordances.
//
// Attachments (api §P1-A) render ABOVE the text bubble via MessageAttachments
// (image thumbnails / file download chips). An attachment-only message has an
// empty body, so the colored text bubble is omitted entirely — no empty bubble —
// while the meta row (sender · time · ticks) is preserved.
const MessageBubble = ({
    message, mine, peerLabel = 'Support', viewerRole,
    onRetry, onDiscard, onReply, onReact, onEdit, onDelete, onForward, onLinkPreview, canModerate = false,
}) => {
    const {
        body, type, status, pending, failed, createdAt,
        attachments, replyPreview, reactions, editedAt, deletedForEveryone, forwarded,
    } = message;
    const [reactOpen, setReactOpen] = useState(false);
    const [editing, setEditing] = useState(false);
    const [draft, setDraft] = useState(body || '');

    // System notes (type:'system') render centered + muted, never as a party bubble.
    if (type === 'system') {
        return (
            <div className="self-center max-w-[80%] text-center">
                <span className="inline-block text-[11px] text-ink-muted bg-surface-muted border border-surface-border rounded-full px-3 py-1">
                    {body}
                </span>
            </div>
        );
    }

    // P2 delete-for-everyone TOMBSTONE — a muted, italic placeholder with the meta row only.
    // No content, attachments, reactions or actions (the server masks the payload too).
    if (deletedForEveryone) {
        return (
            <div className={`flex flex-col max-w-[82%] gap-1 ${mine ? 'self-end items-end' : 'self-start items-start'}`}>
                <div className="inline-flex items-center gap-1.5 rounded-2xl px-3.5 py-2 text-sm italic text-ink-muted bg-surface-muted border border-surface-border">
                    <DoNotDisturbAltIcon sx={{ fontSize: 15 }} aria-hidden="true" />
                    <span>This message was deleted</span>
                </div>
                <span className="flex items-center gap-1 text-[10px] text-ink-muted px-1">
                    <span>{mine ? 'You' : peerLabel}</span>
                    {createdAt && <span aria-hidden="true">·</span>}
                    {createdAt && <span>{fmtClock(createdAt)}</span>}
                </span>
            </div>
        );
    }

    const hasAttachments = Array.isArray(attachments) && attachments.length > 0;
    const hasBody = !!body;
    const hasReply = !!(replyPreview && replyPreview.senderRole);
    // Reply / react are offered only on a real, settled message (not an in-flight optimistic
    // row or a failed send — neither has a server id to act on).
    const canReply = !!onReply && !pending && !failed;
    const canReact = !!onReact && !pending && !failed;
    // Edit: own text-bearing message only. Delete-for-everyone: own message, or any when the
    // viewer can moderate (admin). The server is the final authority on both.
    const canEdit = !!onEdit && mine && hasBody && !pending && !failed;
    const canDelete = !!onDelete && (mine || canModerate) && !pending && !failed;
    // Forward any settled message (own or peer) into another of the customer's threads.
    const canForward = !!onForward && !pending && !failed;
    // P3 link preview: the first URL in a settled text body (rendered as a card below it).
    const previewUrl = onLinkPreview && hasBody && !pending && !failed && !editing
        ? extractFirstUrl(body) : null;
    const reactionChips = aggregateReactions(reactions, viewerRole);

    const react = (emoji) => {
        setReactOpen(false);
        onReact?.(message, emoji);
    };
    const startEdit = () => { setDraft(body || ''); setEditing(true); };
    const saveEdit = () => {
        const next = draft.trim();
        if (next && next !== body) onEdit?.(message, next);
        setEditing(false);
    };
    const onEditKeyDown = (e) => {
        if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); saveEdit(); }
        else if (e.key === 'Escape') { e.preventDefault(); setEditing(false); }
    };

    return (
        <div className={`flex flex-col max-w-[82%] gap-1.5 ${mine ? 'self-end items-end' : 'self-start items-start'} group`}>
            {forwarded && (
                <span className="inline-flex items-center gap-1 text-[10px] italic text-ink-muted px-1">
                    <ShortcutIcon sx={{ fontSize: 12 }} aria-hidden="true" />
                    Forwarded
                </span>
            )}
            {hasReply && (
                // Quoted preview of the message this one replies to (P1-C). A muted, left-bordered
                // strip above the bubble; the snippet is derived from the denormalized replyPreview
                // so it renders without resolving the original against loaded history.
                <div
                    className={`max-w-full rounded-lg border-l-2 px-2.5 py-1 text-[11px] leading-snug ${
                        mine ? 'border-white/50 bg-brand-600/10' : 'border-brand-300 bg-surface-muted'
                    }`}
                >
                    <span className="font-semibold text-ink-soft">
                        {replyQuoteAuthor(replyPreview, viewerRole, peerLabel)}
                    </span>
                    <span className="block text-ink-muted truncate max-w-[16rem]">
                        {replyQuoteText(replyPreview)}
                    </span>
                </div>
            )}

            {hasAttachments && (
                <MessageAttachments attachments={attachments} mine={mine} dimmed={pending} />
            )}

            {editing ? (
                <div className="flex flex-col gap-1 w-full max-w-sm">
                    <textarea
                        value={draft}
                        onChange={(e) => setDraft(e.target.value)}
                        onKeyDown={onEditKeyDown}
                        // eslint-disable-next-line jsx-a11y/no-autofocus
                        autoFocus
                        rows={2}
                        aria-label="Edit message"
                        className="w-full rounded-xl border border-surface-border bg-surface px-3 py-2 text-sm text-ink focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-400 resize-none"
                    />
                    <div className="flex items-center gap-2 text-[11px] self-end">
                        <button type="button" onClick={() => setEditing(false)} className="text-ink-muted hover:underline">Cancel</button>
                        <button type="button" onClick={saveEdit} className="text-brand-600 font-semibold hover:underline">Save</button>
                    </div>
                </div>
            ) : hasBody && (
                <div
                    className={`rounded-2xl px-4 py-2.5 text-sm leading-relaxed whitespace-pre-wrap break-words ${
                        mine
                            ? `bg-brand-600 text-white rounded-br-sm ${pending ? 'opacity-80' : ''} ${failed ? 'ring-1 ring-red-300' : ''}`
                            : 'bg-surface-muted text-ink rounded-bl-sm border border-surface-border'
                    }`}
                >
                    {body}
                </div>
            )}

            {previewUrl && <LinkPreview url={previewUrl} onFetch={onLinkPreview} />}

            <span className="flex items-center gap-1 text-[10px] text-ink-muted px-1">
                <span>{mine ? 'You' : peerLabel}</span>
                {createdAt && <span aria-hidden="true">·</span>}
                {createdAt && <span>{fmtClock(createdAt)}</span>}
                {editedAt && <span className="italic">· edited</span>}
                {mine && !failed && (
                    <span className="inline-flex items-center ml-0.5">
                        {/* ticks render on the muted meta row, not on the brand fill */}
                        <DeliveryTicks status={status} pending={pending} onBrand={false} />
                    </span>
                )}
                {canReply && (
                    // Hidden until hover/focus (sm+) to keep the meta row clean; always
                    // reachable by keyboard. The accessible name carries the author so a
                    // SR user knows which message they are quoting.
                    <button
                        type="button"
                        onClick={() => onReply(message)}
                        aria-label={`Reply to ${mine ? 'your message' : peerLabel}`}
                        className="ml-0.5 inline-flex items-center gap-0.5 text-brand-600 hover:text-brand-800 opacity-100 sm:opacity-0 sm:group-hover:opacity-100 focus:opacity-100 transition-opacity focus:outline-none focus-visible:ring-1 focus-visible:ring-brand-400 rounded"
                    >
                        <ReplyIcon sx={{ fontSize: 13 }} aria-hidden="true" />
                        <span>Reply</span>
                    </button>
                )}
                {canReact && (
                    <span className="relative inline-flex">
                        <button
                            type="button"
                            onClick={() => setReactOpen((o) => !o)}
                            aria-label="Add reaction"
                            aria-haspopup="true"
                            aria-expanded={reactOpen}
                            className="inline-flex items-center text-ink-muted hover:text-brand-600 opacity-100 sm:opacity-0 sm:group-hover:opacity-100 focus:opacity-100 transition-opacity focus:outline-none focus-visible:ring-1 focus-visible:ring-brand-400 rounded"
                        >
                            <AddReactionOutlinedIcon sx={{ fontSize: 14 }} aria-hidden="true" />
                        </button>
                        {reactOpen && (
                            <span
                                role="menu"
                                aria-label="React"
                                className={`absolute bottom-5 z-10 flex gap-0.5 p-1 bg-surface border border-surface-border rounded-full shadow-card ${mine ? 'right-0' : 'left-0'}`}
                            >
                                {REACTION_EMOJIS.map((emoji) => (
                                    <button
                                        key={emoji}
                                        type="button"
                                        role="menuitem"
                                        onClick={() => react(emoji)}
                                        aria-label={`React ${emoji}`}
                                        className="h-6 w-6 flex items-center justify-center text-base rounded-full hover:bg-surface-muted focus:outline-none focus-visible:ring-1 focus-visible:ring-brand-400"
                                    >
                                        {emoji}
                                    </button>
                                ))}
                            </span>
                        )}
                    </span>
                )}
                {canEdit && !editing && (
                    <button
                        type="button"
                        onClick={startEdit}
                        aria-label="Edit message"
                        className="inline-flex items-center text-ink-muted hover:text-brand-600 opacity-100 sm:opacity-0 sm:group-hover:opacity-100 focus:opacity-100 transition-opacity focus:outline-none focus-visible:ring-1 focus-visible:ring-brand-400 rounded"
                    >
                        <EditOutlinedIcon sx={{ fontSize: 13 }} aria-hidden="true" />
                    </button>
                )}
                {canForward && !editing && (
                    <button
                        type="button"
                        onClick={() => onForward(message)}
                        aria-label="Forward message"
                        className="inline-flex items-center text-ink-muted hover:text-brand-600 opacity-100 sm:opacity-0 sm:group-hover:opacity-100 focus:opacity-100 transition-opacity focus:outline-none focus-visible:ring-1 focus-visible:ring-brand-400 rounded"
                    >
                        <ForwardOutlinedIcon sx={{ fontSize: 13 }} aria-hidden="true" />
                    </button>
                )}
                {canDelete && !editing && (
                    <button
                        type="button"
                        onClick={() => onDelete(message)}
                        aria-label="Delete message for everyone"
                        className="inline-flex items-center text-ink-muted hover:text-red-600 opacity-100 sm:opacity-0 sm:group-hover:opacity-100 focus:opacity-100 transition-opacity focus:outline-none focus-visible:ring-1 focus-visible:ring-red-400 rounded"
                    >
                        <DeleteOutlineIcon sx={{ fontSize: 13 }} aria-hidden="true" />
                    </button>
                )}
            </span>

            {reactionChips.length > 0 && (
                <div className={`flex flex-wrap gap-1 ${mine ? 'justify-end' : 'justify-start'}`}>
                    {reactionChips.map((chip) => (
                        <button
                            key={chip.emoji}
                            type="button"
                            onClick={() => onReact?.(message, chip.emoji)}
                            disabled={!onReact}
                            aria-pressed={chip.mine}
                            aria-label={`${chip.emoji} ${chip.count}${chip.mine ? ', your reaction' : ''}`}
                            className={`inline-flex items-center gap-1 h-6 px-2 rounded-full text-[11px] border transition-colors ${
                                chip.mine
                                    ? 'bg-brand-50 border-brand-300 text-brand-700'
                                    : 'bg-surface-muted border-surface-border text-ink-soft hover:bg-surface'
                            } ${onReact ? '' : 'cursor-default'}`}
                        >
                            <span aria-hidden="true">{chip.emoji}</span>
                            <span>{chip.count}</span>
                        </button>
                    ))}
                </div>
            )}

            {failed && (
                <div className="flex items-center gap-2 px-1 text-[11px]">
                    {/* text-red-500 (3.76:1 on white) → text-red-600 (~4.83:1) to pass WCAG 1.4.3 AA */}
                    <span className="text-red-600 font-medium">Not delivered</span>
                    <button type="button" onClick={onRetry} className="text-brand-600 font-semibold hover:underline">
                        Retry
                    </button>
                    <button type="button" onClick={onDiscard} className="text-ink-muted hover:underline">
                        Discard
                    </button>
                </div>
            )}
        </div>
    );
};

export default MessageBubble;
