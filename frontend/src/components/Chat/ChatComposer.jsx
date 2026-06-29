import { useState } from 'react';
import TextField from '@mui/material/TextField';
import SendIcon from '@mui/icons-material/Send';
import BlockIcon from '@mui/icons-material/Block';
import LockOutlinedIcon from '@mui/icons-material/LockOutlined';

// Message composer. Self-contained text state; talks to its surface via callbacks:
//   onSend(text)       — surface dispatches the optimistic sendMessage thunk
//   onTyping(isTyping) — surface dispatches sendTyping (the thunk owns the ~3s throttle)
//
// Disabled/blocked states (api §3.5 preconditions):
//   blocked === true  → composer is replaced by a "conversation blocked" banner
//   closed === true   → input disabled with a closed hint
//   sending           → input + send disabled while a send is in flight
//
// Enter sends; Shift+Enter inserts a newline.
const ChatComposer = ({
    onSend,
    onTyping,
    blocked = false,
    closed = false,
    sending = false,
    placeholder = 'Type a message…',
    closedHint = 'This conversation is closed.',
    blockedHint = 'This conversation has been blocked. Messaging is disabled.',
}) => {
    const [text, setText] = useState('');

    if (blocked) {
        // A11y (WCAG 4.1.3 Status Messages): when the composer is swapped for the
        // blocked banner, role="status" (an implicit polite live region) announces
        // the change to SR users without moving focus. The icon is decorative.
        return (
            <div role="status" className="flex items-center gap-2 border-t border-surface-border p-4 bg-surface-muted/60">
                <BlockIcon className="text-red-400" sx={{ fontSize: 20 }} aria-hidden="true" />
                <p className="text-sm text-ink-soft">{blockedHint}</p>
            </div>
        );
    }

    const disabled = closed || sending;

    const submit = () => {
        const body = text.trim();
        if (!body || disabled) return;
        onSend?.(body);
        setText('');
        onTyping?.(false);
    };

    const handleChange = (e) => {
        const v = e.target.value;
        setText(v);
        if (v.trim() && !disabled) onTyping?.(true);
    };

    const handleKeyDown = (e) => {
        if (e.key === 'Enter' && !e.shiftKey) {
            e.preventDefault();
            submit();
        }
    };

    return (
        <form
            onSubmit={(e) => { e.preventDefault(); submit(); }}
            className="flex items-end gap-2 border-t border-surface-border p-3 sm:p-4"
        >
            {closed ? (
                <div role="status" className="flex items-center gap-2 flex-1 px-1 py-2 text-sm text-ink-muted">
                    <LockOutlinedIcon sx={{ fontSize: 18 }} aria-hidden="true" />
                    <span>{closedHint}</span>
                </div>
            ) : (
                <TextField
                    value={text}
                    onChange={handleChange}
                    onKeyDown={handleKeyDown}
                    onBlur={() => onTyping?.(false)}
                    fullWidth
                    size="small"
                    placeholder={placeholder}
                    multiline
                    maxRows={4}
                    disabled={disabled}
                    // aria-label must go on the underlying <textarea> via inputProps —
                    // placing it on <TextField> lands it on the wrapper div, so neither
                    // screen readers nor RTL's getByLabelText reach the actual input.
                    inputProps={{ 'aria-label': 'Message' }}
                />
            )}
            <button
                type="submit"
                disabled={disabled || !text.trim()}
                className="bg-accent-gradient h-10 w-10 shrink-0 flex items-center justify-center text-white rounded-full shadow-soft hover:shadow-accent-glow transition-shadow disabled:opacity-50"
                aria-label="Send message"
            >
                <SendIcon sx={{ fontSize: 18 }} aria-hidden="true" />
            </button>
        </form>
    );
};

export default ChatComposer;
