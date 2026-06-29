// Typing indicator — a left-aligned neutral bubble with three bouncing dots.
// Driven by selectTyping(convId) at the call site (which already honors the TTL),
// so this component is purely presentational. `label` defaults sensibly per peer.
//
// Motion: the bouncing dots are decorative. `motion-reduce:animate-none` stops them
// for users who opt out (WCAG 2.3.3) — defense-in-depth alongside the global
// prefers-reduced-motion block in index.css. The text label still conveys state.
const TypingIndicator = ({ label = 'typing' }) => (
    <div className="flex flex-col self-start items-start max-w-[82%]" aria-live="polite">
        <div className="flex items-center gap-1 bg-surface-muted border border-surface-border rounded-2xl rounded-bl-sm px-4 py-3">
            {[0, 1, 2].map((i) => (
                <span
                    key={i}
                    className="w-1.5 h-1.5 rounded-full bg-ink-muted animate-bounce motion-reduce:animate-none"
                    style={{ animationDelay: `${i * 150}ms` }}
                />
            ))}
        </div>
        <span className="text-[10px] text-ink-muted mt-1 px-1">{label}…</span>
    </div>
);

export default TypingIndicator;
