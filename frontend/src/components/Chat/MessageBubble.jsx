import { useState } from 'react';
import ReplyIcon from '@mui/icons-material/Reply';
import AddReactionOutlinedIcon from '@mui/icons-material/AddReactionOutlined';
import DeliveryTicks from './DeliveryTicks';
import MessageAttachments from './MessageAttachments';
import { fmtClock, replyQuoteText, replyQuoteAuthor, REACTION_EMOJIS, aggregateReactions } from './chatUtils';

// One chat bubble. Alignment is driven by `mine` (computed by the thread from
// message.senderRole === viewerRole), matching the legacy MyChats bubble look:
// own messages = brand fill, right; peer = neutral surface, left.
// A failed optimistic row ({ failed:true }) surfaces retry/discard affordances.
//
// Attachments (api §P1-A) render ABOVE the text bubble via MessageAttachments
// (image thumbnails / file download chips). An attachment-only message has an
// empty body, so the colored text bubble is omitted entirely — no empty bubble —
// while the meta row (sender · time · ticks) is preserved.
const MessageBubble = ({ message, mine, peerLabel = 'Support', viewerRole, onRetry, onDiscard, onReply, onReact }) => {
    const { body, type, status, pending, failed, createdAt, attachments, replyPreview, reactions } = message;
    const [reactOpen, setReactOpen] = useState(false);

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

    const hasAttachments = Array.isArray(attachments) && attachments.length > 0;
    const hasBody = !!body;
    const hasReply = !!(replyPreview && replyPreview.senderRole);
    // Reply / react are offered only on a real, settled message (not an in-flight optimistic
    // row or a failed send — neither has a server id to act on).
    const canReply = !!onReply && !pending && !failed;
    const canReact = !!onReact && !pending && !failed;
    const reactionChips = aggregateReactions(reactions, viewerRole);

    const react = (emoji) => {
        setReactOpen(false);
        onReact?.(message, emoji);
    };

    return (
        <div className={`flex flex-col max-w-[82%] gap-1.5 ${mine ? 'self-end items-end' : 'self-start items-start'} group`}>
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

            {hasBody && (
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

            <span className="flex items-center gap-1 text-[10px] text-ink-muted px-1">
                <span>{mine ? 'You' : peerLabel}</span>
                {createdAt && <span aria-hidden="true">·</span>}
                {createdAt && <span>{fmtClock(createdAt)}</span>}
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
