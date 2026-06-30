import { useState, useRef, useEffect } from 'react';
import TextField from '@mui/material/TextField';
import SendIcon from '@mui/icons-material/Send';
import BlockIcon from '@mui/icons-material/Block';
import LockOutlinedIcon from '@mui/icons-material/LockOutlined';
import AttachFileIcon from '@mui/icons-material/AttachFile';
import ReplyIcon from '@mui/icons-material/Reply';
import CloseIcon from '@mui/icons-material/Close';
import EmojiEmotionsOutlinedIcon from '@mui/icons-material/EmojiEmotionsOutlined';
import PhotoCameraOutlinedIcon from '@mui/icons-material/PhotoCameraOutlined';
import AttachmentTray from './AttachmentTray';
import CameraCapture from './CameraCapture';
import VoiceRecorder from './VoiceRecorder';
import { ATTACHMENT_ACCEPT, MAX_ATTACHMENTS, replyQuoteText, CHAT_EMOJIS } from './chatUtils';

// P2-D: the device camera is only offered where the API exists (https/localhost + a camera).
// Evaluated at render (not module load) so it reflects the live environment.
const isCameraSupported = () => typeof navigator !== 'undefined'
    && !!navigator.mediaDevices && typeof navigator.mediaDevices.getUserMedia === 'function';

// Message composer. Self-contained text + pending-attachment state; talks to its
// surface via callbacks:
//   onSend(text)                  — text-only send (FROZEN single-arg call, unchanged)
//   onSend(text, attachments)     — send with ≥1 uploaded attachment (api §P1-A);
//                                   `attachments` are serialized §P1-A.0 objects
//   onTyping(isTyping)            — surface dispatches sendTyping (~3s throttle owned by the thunk)
//   onUpload(file, onProgress)    — surface dispatches uploadAttachment(scope,…);
//                                   resolves the serialized attachment or throws a
//                                   mapped Error. When omitted, the attach UI is
//                                   hidden (keeps the component callback-only/testable).
//
// Pending-upload state is COMPOSER-LOCAL (useState): it is draft-scoped UI that
// should die with the composer / when the active conversation changes — it never
// needs to survive unmount, so it stays out of the redux slice (the simpler
// correct option per the slice's documented state contract). `conversationId` is
// used only to reset the tray on a thread switch.
//
// Disabled/blocked states (api §3.5 preconditions):
//   blocked === true  → composer is replaced by a "conversation blocked" banner
//   closed === true   → input + attach disabled with a closed hint
//   sending           → input + send disabled while a send is in flight
//
// Enter sends; Shift+Enter inserts a newline. Send is enabled when there is text
// OR ≥1 finished upload (api §P1-A.3 #1 allows an empty body with attachments).
//
// Composer row layout: the attach + send buttons are h-10 w-10 shrink-0 and the
// textarea (maxRows={4}) is min-w-0 so it shrinks between them. At 320px the row
// is two 40px buttons + two 8px gaps + the textarea, all inside p-3 sm:p-4 — no
// overflow and no wrap that would break the padding rhythm (WCAG 1.4.10).
let trayUid = 0;
const nextTrayId = () => `up-${Date.now()}-${(trayUid += 1)}`;

const ChatComposer = ({
    onSend,
    onTyping,
    onUpload,
    conversationId = null,
    blocked = false,
    closed = false,
    sending = false,
    replyingTo = null,
    onCancelReply,
    replyAuthorLabel = 'a message',
    placeholder = 'Type a message…',
    closedHint = 'This conversation is closed.',
    blockedHint = 'This conversation has been blocked. Messaging is disabled.',
}) => {
    const [text, setText] = useState('');
    const [items, setItems] = useState([]); // pending uploads (see header note)
    const [trayError, setTrayError] = useState('');
    const [emojiOpen, setEmojiOpen] = useState(false);
    const [cameraOpen, setCameraOpen] = useState(false);
    const fileInputRef = useRef(null);
    const inputElRef = useRef(null);  // the underlying <textarea> (for emoji cursor insert)
    const emojiWrapRef = useRef(null); // popover + toggle wrapper (outside-click close)

    // Keep a ref to the latest items so the unmount cleanup revokes object URLs
    // without re-subscribing the effect on every change.
    const itemsRef = useRef(items);
    itemsRef.current = items;
    const revokeAll = (list) => list.forEach((i) => i.previewUrl && URL.revokeObjectURL(i.previewUrl));

    // Reset the tray when the active conversation changes (don't leak an upload
    // from thread A into thread B). Skips the initial mount.
    const prevConvRef = useRef(conversationId);
    useEffect(() => {
        if (prevConvRef.current !== conversationId) {
            revokeAll(itemsRef.current);
            setItems([]);
            setTrayError('');
            prevConvRef.current = conversationId;
        }
    }, [conversationId]);

    // Revoke any outstanding object URLs on unmount.
    useEffect(() => () => revokeAll(itemsRef.current), []);

    // Close the emoji popover on an outside click (pointerdown so it beats focus moves).
    useEffect(() => {
        if (!emojiOpen) return undefined;
        const onDocDown = (e) => {
            if (emojiWrapRef.current && !emojiWrapRef.current.contains(e.target)) setEmojiOpen(false);
        };
        document.addEventListener('mousedown', onDocDown);
        return () => document.removeEventListener('mousedown', onDocDown);
    }, [emojiOpen]);

    // Reset the emoji popover when the active conversation changes.
    useEffect(() => { setEmojiOpen(false); }, [conversationId]);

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
    const showAttach = !!onUpload && !closed;
    const showCamera = showAttach && isCameraSupported();
    const showEmoji = !closed;
    const doneAttachments = items.filter((i) => i.status === 'done').map((i) => i.attachment);
    const anyUploading = items.some((i) => i.status === 'uploading');
    const canSend = !disabled && !anyUploading && (!!text.trim() || doneAttachments.length > 0);

    const clearTray = () => {
        revokeAll(itemsRef.current);
        setItems([]);
        setTrayError('');
    };

    const submit = () => {
        const body = text.trim();
        if (disabled || anyUploading) return;
        if (!body && doneAttachments.length === 0) return;
        // Preserve the FROZEN single-arg call for text-only sends (api §3.5);
        // only widen to the two-arg form when attachments are present (§P1-A.3).
        if (doneAttachments.length > 0) onSend?.(body, doneAttachments);
        else onSend?.(body);
        setText('');
        clearTray();
        onTyping?.(false);
    };

    const handleChange = (e) => {
        const v = e.target.value;
        setText(v);
        if (v.trim() && !disabled) onTyping?.(true);
    };

    // Insert an emoji at the textarea caret (or append when the caret is unknown), then
    // restore focus + caret after the inserted glyph. Keeps the popover open so a user can
    // pick several in a row (it closes on outside click / Escape / select-and-blur).
    const insertEmoji = (emoji) => {
        if (disabled) return;
        const el = inputElRef.current;
        const start = el && el.selectionStart != null ? el.selectionStart : text.length;
        const end = el && el.selectionEnd != null ? el.selectionEnd : text.length;
        const next = text.slice(0, start) + emoji + text.slice(end);
        setText(next);
        if (next.trim() && !disabled) onTyping?.(true);
        requestAnimationFrame(() => {
            if (!el) return;
            el.focus();
            const pos = start + emoji.length;
            try { el.setSelectionRange(pos, pos); } catch (_) { /* unsupported in jsdom edge cases */ }
        });
    };

    const handleKeyDown = (e) => {
        if (e.key === 'Enter' && !e.shiftKey) {
            e.preventDefault();
            submit();
        } else if (e.key === 'Escape' && emojiOpen) {
            // Esc closes the emoji popover first (before cancelling any reply).
            e.preventDefault();
            setEmojiOpen(false);
        } else if (e.key === 'Escape' && replyingTo) {
            // Esc dismisses the active reply context (does not clear the draft text).
            e.preventDefault();
            onCancelReply?.();
        }
    };

    // --- uploads ------------------------------------------------------------
    const startUpload = (file, tempId) => {
        onUpload(file, (pct) =>
            setItems((prev) => prev.map((it) => (it.tempId === tempId ? { ...it, progress: pct } : it)))
        )
            .then((attachment) =>
                setItems((prev) =>
                    prev.map((it) =>
                        it.tempId === tempId ? { ...it, status: 'done', progress: 100, attachment } : it
                    )
                )
            )
            .catch((err) =>
                setItems((prev) =>
                    prev.map((it) =>
                        it.tempId === tempId
                            ? { ...it, status: 'error', error: err?.message || 'Upload failed' }
                            : it
                    )
                )
            );
    };

    const addFiles = (fileList) => {
        const picked = Array.from(fileList || []);
        if (picked.length === 0) return;
        const room = MAX_ATTACHMENTS - items.length;
        if (room <= 0) {
            setTrayError(`You can attach up to ${MAX_ATTACHMENTS} files per message.`);
            return;
        }
        const toAdd = picked.slice(0, room);
        setTrayError(
            picked.length > room ? `You can attach up to ${MAX_ATTACHMENTS} files per message.` : ''
        );
        const newItems = toAdd.map((file) => {
            const tempId = nextTrayId();
            const isImage = (file.type || '').startsWith('image/');
            const previewUrl = isImage ? URL.createObjectURL(file) : null;
            return { tempId, file, status: 'uploading', progress: 0, isImage, previewUrl };
        });
        setItems((prev) => [...prev, ...newItems]);
        newItems.forEach((it) => startUpload(it.file, it.tempId));
    };

    const handleFileChange = (e) => {
        addFiles(e.target.files);
        e.target.value = ''; // allow re-selecting the same file
    };

    const removeItem = (tempId) => {
        setItems((prev) => {
            const hit = prev.find((i) => i.tempId === tempId);
            if (hit?.previewUrl) URL.revokeObjectURL(hit.previewUrl);
            return prev.filter((i) => i.tempId !== tempId);
        });
        setTrayError('');
    };

    const retryItem = (tempId) => {
        setItems((prev) =>
            prev.map((it) => (it.tempId === tempId ? { ...it, status: 'uploading', progress: 0, error: undefined } : it))
        );
        const hit = itemsRef.current.find((i) => i.tempId === tempId);
        if (hit) startUpload(hit.file, tempId);
    };

    return (
        <div className="border-t border-surface-border">
            {replyingTo && (
                // Active quote-reply context (P1-C). role="status" announces the reply
                // target to SR users; the labelled close control (and Esc in the input)
                // cancels it. The composer carries only the display banner — the surface
                // owns `replyingTo` and injects `replyTo` into the send.
                <div
                    role="status"
                    className="flex items-start gap-2 px-3 sm:px-4 pt-3 pb-1"
                >
                    <ReplyIcon className="text-brand-500 mt-0.5" sx={{ fontSize: 16 }} aria-hidden="true" />
                    <div className="min-w-0 flex-1 border-l-2 border-brand-300 pl-2">
                        <p className="text-[11px] font-semibold text-ink-soft">Replying to {replyAuthorLabel}</p>
                        <p className="text-xs text-ink-muted truncate">{replyQuoteText(replyingTo)}</p>
                    </div>
                    <button
                        type="button"
                        onClick={() => onCancelReply?.()}
                        aria-label="Cancel reply"
                        className="shrink-0 h-6 w-6 flex items-center justify-center rounded-full text-ink-muted hover:text-ink hover:bg-surface-muted transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-400"
                    >
                        <CloseIcon sx={{ fontSize: 16 }} aria-hidden="true" />
                    </button>
                </div>
            )}

            {showAttach && (
                <AttachmentTray items={items} error={trayError} onRemove={removeItem} onRetry={retryItem} />
            )}

            <form
                onSubmit={(e) => {
                    e.preventDefault();
                    submit();
                }}
                className="flex items-end gap-2 p-3 sm:p-4"
            >
                {showEmoji && (
                    <div ref={emojiWrapRef} className="relative shrink-0">
                        <button
                            type="button"
                            onClick={() => setEmojiOpen((o) => !o)}
                            disabled={disabled}
                            className="h-10 w-10 flex items-center justify-center text-ink-soft hover:text-brand-600 hover:bg-surface-muted rounded-full transition-colors disabled:opacity-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-400"
                            aria-label="Add emoji"
                            aria-haspopup="true"
                            aria-expanded={emojiOpen}
                        >
                            <EmojiEmotionsOutlinedIcon sx={{ fontSize: 20 }} aria-hidden="true" />
                        </button>
                        {emojiOpen && (
                            <div
                                role="menu"
                                aria-label="Emoji"
                                className="absolute bottom-12 left-0 z-20 w-64 max-h-48 overflow-y-auto p-2 grid grid-cols-8 gap-0.5 bg-surface border border-surface-border rounded-xl shadow-card"
                            >
                                {CHAT_EMOJIS.map((emoji) => (
                                    <button
                                        key={emoji}
                                        type="button"
                                        role="menuitem"
                                        onClick={() => insertEmoji(emoji)}
                                        className="h-7 w-7 flex items-center justify-center text-lg rounded hover:bg-surface-muted focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-400"
                                        aria-label={`Insert ${emoji} emoji`}
                                    >
                                        {emoji}
                                    </button>
                                ))}
                            </div>
                        )}
                    </div>
                )}

                {showAttach && (
                    <>
                        <input
                            ref={fileInputRef}
                            type="file"
                            accept={ATTACHMENT_ACCEPT}
                            multiple
                            onChange={handleFileChange}
                            className="hidden"
                            tabIndex={-1}
                            aria-hidden="true"
                        />
                        <button
                            type="button"
                            onClick={() => fileInputRef.current?.click()}
                            disabled={disabled}
                            className="h-10 w-10 shrink-0 flex items-center justify-center text-ink-soft hover:text-brand-600 hover:bg-surface-muted rounded-full transition-colors disabled:opacity-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-400"
                            aria-label="Attach a file"
                        >
                            <AttachFileIcon sx={{ fontSize: 20 }} aria-hidden="true" />
                        </button>
                    </>
                )}

                {showCamera && (
                    <button
                        type="button"
                        onClick={() => setCameraOpen(true)}
                        disabled={disabled}
                        className="h-10 w-10 shrink-0 flex items-center justify-center text-ink-soft hover:text-brand-600 hover:bg-surface-muted rounded-full transition-colors disabled:opacity-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-400"
                        aria-label="Take a photo"
                    >
                        <PhotoCameraOutlinedIcon sx={{ fontSize: 20 }} aria-hidden="true" />
                    </button>
                )}

                {/* P3 voice messages — VoiceRecorder self-gates on MediaRecorder support. */}
                {showAttach && (
                    <VoiceRecorder onCapture={(file) => addFiles([file])} disabled={disabled} />
                )}

                {closed ? (
                    <div role="status" className="flex items-center gap-2 flex-1 min-w-0 px-1 py-2 text-sm text-ink-muted">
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
                        // min-w-0 lets the fullWidth root shrink below its content-min between
                        // the two shrink-0 buttons so the row never overflows at 320px.
                        className="min-w-0"
                        size="small"
                        placeholder={placeholder}
                        multiline
                        maxRows={4}
                        disabled={disabled}
                        // inputRef captures the underlying <textarea> so the emoji picker can
                        // insert at the caret and restore focus/selection.
                        inputRef={inputElRef}
                        // aria-label must go on the underlying <textarea> via inputProps —
                        // placing it on <TextField> lands it on the wrapper div, so neither
                        // screen readers nor RTL's getByLabelText reach the actual input.
                        inputProps={{ 'aria-label': 'Message' }}
                    />
                )}
                <button
                    type="submit"
                    disabled={!canSend}
                    className="bg-accent-gradient h-10 w-10 shrink-0 flex items-center justify-center text-white rounded-full shadow-soft hover:shadow-accent-glow transition-shadow disabled:opacity-50"
                    aria-label="Send message"
                >
                    <SendIcon sx={{ fontSize: 18 }} aria-hidden="true" />
                </button>
            </form>

            {showCamera && (
                <CameraCapture
                    open={cameraOpen}
                    onCapture={(file) => addFiles([file])}
                    onClose={() => setCameraOpen(false)}
                />
            )}
        </div>
    );
};

export default ChatComposer;
