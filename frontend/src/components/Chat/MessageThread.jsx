import { useEffect, useLayoutEffect, useRef } from 'react';
import Loader from '../Layouts/Loader';
import MessageBubble from './MessageBubble';
import TypingIndicator from './TypingIndicator';
import { cid } from './chatUtils';

// Scrollable message thread. Renders selectMessages rows oldest→newest (the slice
// stores them in render order already), shows a typing indicator, and triggers
// onLoadOlder when the user scrolls near the top (cursor pagination).
//
// Composition slots:
//   header  — node above the scroll region (presence/last-seen, admin actions)
//   footer  — node below (the ChatComposer)
// `messages` is derived in the parent via useMemo (see surface PERF note) so this
// list only re-maps when the bucket actually changes — not on typing/presence frames.
const MessageThread = ({
    messages = [],
    viewerRole,
    peerLabel = 'Support',
    loading = false,
    loadingOlder = false,
    hasMore = false,
    typingLabel = null,
    onLoadOlder,
    onRetry,
    onDiscard,
    onReply,
    onReact,
    onEdit,
    onDelete,
    onForward,
    onLinkPreview,
    canModerate = false,
    header = null,
    footer = null,
}) => {
    const scrollRef = useRef(null);
    const endRef = useRef(null);
    const lastIdRef = useRef(null);
    // Anchor captured the instant we ask for an older page: { height, top } of the
    // scroll container *before* the prepend. Consumed by the layout effect below to
    // restore the user's reading position. Set only by handleScroll → it is never
    // truthy for an ordinary bottom append.
    const prependRef = useRef(null);
    const loadingOlderRef = useRef(loadingOlder);

    const lastMsg = messages[messages.length - 1];
    const lastId = lastMsg ? cid(lastMsg) : null;

    // Auto-scroll to newest when a message is appended at the bottom (own send or
    // incoming). Prepended older pages don't change the last id, so they don't yank
    // the view. Honors prefers-reduced-motion: the global index.css block forces CSS
    // scroll-behavior to auto, but scrollIntoView({behavior:'smooth'}) is a JS API
    // that bypasses that, so we branch the behavior explicitly here (a11y handoff).
    useEffect(() => {
        if (lastId && lastId !== lastIdRef.current) {
            const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
            endRef.current?.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth' });
            lastIdRef.current = lastId;
        }
    }, [lastId]);

    // Scroll-anchor preservation on prepend. When an older page is inserted at the
    // top, the browser keeps scrollTop numerically fixed, so the viewport visually
    // jumps down by the height of the newly inserted rows. We counter that by
    // restoring scrollTop to the equivalent position: oldTop + (newHeight - oldHeight).
    // useLayoutEffect runs before paint, so the correction is invisible (no flicker).
    // The accessibility-engineer keeps aria-busy true during the prepend so AT stays
    // quiet while this runs.
    useLayoutEffect(() => {
        const el = scrollRef.current;
        const anchor = prependRef.current;
        if (!el || !anchor) return;
        el.scrollTop = anchor.top + (el.scrollHeight - anchor.height);
        prependRef.current = null;
    }, [messages]);

    // If an older-page request settles without actually prepending (e.g. the page
    // came back empty), drop the stale anchor so a later bottom append is not
    // mistaken for a prepend. Runs after the layout effect above, so a real prepend
    // has already consumed the anchor by the time this fires.
    useEffect(() => {
        if (loadingOlderRef.current && !loadingOlder) {
            prependRef.current = null;
        }
        loadingOlderRef.current = loadingOlder;
    }, [loadingOlder]);

    const handleScroll = (e) => {
        if (!hasMore || loadingOlder || !onLoadOlder) return;
        if (e.currentTarget.scrollTop < 40) {
            // Capture the pre-prepend geometry so the layout effect can restore the
            // reading position once the older page renders.
            prependRef.current = {
                height: e.currentTarget.scrollHeight,
                top: e.currentTarget.scrollTop,
            };
            onLoadOlder();
        }
    };

    return (
        <div className="flex-1 min-w-0 flex flex-col min-h-0">
            {header}

            {/*
              A11y (WCAG 4.1.2 Name/Role/Value, 4.1.3 Status Messages):
              role="log" is the correct semantic for an append-ordered, mostly-additive
              message stream — chosen over a bare aria-live region because it tells AT
              this is a chronological log (giving SR users a "log" rotor stop) and its
              implicit aria-relevant is "additions", so optimistic→sent status edits on
              existing bubbles are NOT re-announced.
              - aria-live="polite": new messages are queued behind the user's current
                speech instead of interrupting them.
              - aria-relevant="additions": only NEW message nodes are spoken (not the
                meta/tick text mutating in place).
              - aria-busy={loading || loadingOlder}: while the initial history loads OR
                an older page is being prepended (cursor pagination), the region is
                marked busy so AT does not spam the user with the whole back-buffer; it
                resumes announcing single new arrivals once the batch settles. (This is
                why a history-page load doesn't read out dozens of old messages.)
              tabIndex={-1} + data-chat-log: programmatic focus target so the surfaces
              can move focus into the thread when a conversation is opened (WCAG 2.4.3).
            */}
            <div
                ref={scrollRef}
                onScroll={handleScroll}
                role="log"
                aria-live="polite"
                aria-relevant="additions"
                aria-busy={loading || loadingOlder}
                aria-label={`Messages, conversation with ${peerLabel}`}
                tabIndex={-1}
                data-chat-log
                className="flex-1 min-h-0 overflow-y-auto px-4 sm:px-6 py-5 flex flex-col gap-4 bg-surface-muted/40 focus:outline-none"
            >
                {loadingOlder && (
                    <div className="text-center text-[11px] text-ink-muted">Loading earlier messages…</div>
                )}

                {loading && messages.length === 0 ? (
                    <Loader />
                ) : messages.length === 0 ? (
                    <div className="flex-1 flex flex-col items-center justify-center text-center gap-1">
                        <p className="text-ink-soft font-medium">No messages yet</p>
                        <p className="text-sm text-ink-muted">Send a message to start the conversation.</p>
                    </div>
                ) : (
                    messages.map((m) => (
                        <MessageBubble
                            key={cid(m)}
                            message={m}
                            mine={m.senderRole === viewerRole}
                            viewerRole={viewerRole}
                            peerLabel={peerLabel}
                            onRetry={() => onRetry?.(m)}
                            onDiscard={() => onDiscard?.(m)}
                            onReply={onReply ? () => onReply(m) : undefined}
                            onReact={onReact}
                            onEdit={onEdit}
                            onDelete={onDelete}
                            onForward={onForward}
                            onLinkPreview={onLinkPreview}
                            canModerate={canModerate}
                        />
                    ))
                )}

                {typingLabel && <TypingIndicator label={typingLabel} />}

                <div ref={endRef} />
            </div>

            {footer}
        </div>
    );
};

export default MessageThread;
