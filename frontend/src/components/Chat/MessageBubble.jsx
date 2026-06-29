import DeliveryTicks from './DeliveryTicks';
import { fmtClock } from './chatUtils';

// One chat bubble. Alignment is driven by `mine` (computed by the thread from
// message.senderRole === viewerRole), matching the legacy MyChats bubble look:
// own messages = brand fill, right; peer = neutral surface, left.
// A failed optimistic row ({ failed:true }) surfaces retry/discard affordances.
const MessageBubble = ({ message, mine, peerLabel = 'Support', onRetry, onDiscard }) => {
    const { body, type, status, pending, failed, createdAt } = message;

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

    return (
        <div className={`flex flex-col max-w-[82%] ${mine ? 'self-end items-end' : 'self-start items-start'}`}>
            <div
                className={`rounded-2xl px-4 py-2.5 text-sm leading-relaxed whitespace-pre-wrap break-words ${
                    mine
                        ? `bg-brand-600 text-white rounded-br-sm ${pending ? 'opacity-80' : ''} ${failed ? 'ring-1 ring-red-300' : ''}`
                        : 'bg-surface-muted text-ink rounded-bl-sm border border-surface-border'
                }`}
            >
                {body}
            </div>

            <span className="flex items-center gap-1 text-[10px] text-ink-muted mt-1 px-1">
                <span>{mine ? 'You' : peerLabel}</span>
                {createdAt && <span aria-hidden="true">·</span>}
                {createdAt && <span>{fmtClock(createdAt)}</span>}
                {mine && !failed && (
                    <span className="inline-flex items-center ml-0.5">
                        {/* ticks render on the muted meta row, not on the brand fill */}
                        <DeliveryTicks status={status} pending={pending} onBrand={false} />
                    </span>
                )}
            </span>

            {failed && (
                <div className="flex items-center gap-2 mt-1 px-1 text-[11px]">
                    <span className="text-red-500 font-medium">Not delivered</span>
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
