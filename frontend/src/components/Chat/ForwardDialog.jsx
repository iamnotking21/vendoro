import Dialog from '@mui/material/Dialog';
import DialogTitle from '@mui/material/DialogTitle';
import DialogContent from '@mui/material/DialogContent';
import CloseIcon from '@mui/icons-material/Close';
import { cid, conversationTitle, previewText, fmtTime } from './chatUtils';

// P2-C forward picker. Callback-only (store-agnostic): the surface passes the candidate
// `conversations` (already filtered to the SAME customer's OTHER threads — the privacy
// scope the server also enforces) and `onForward(toConversationId)`. Choosing a target
// fires the forward and closes. No candidates → an explanatory empty state.
const ForwardDialog = ({ open, conversations = [], scope = 'customer', onForward, onClose }) => (
    <Dialog open={open} onClose={onClose} maxWidth="xs" fullWidth aria-labelledby="forward-dialog-title">
        <DialogTitle id="forward-dialog-title" className="flex items-center justify-between">
            <span className="font-display font-semibold text-ink">Forward to…</span>
            <button
                type="button"
                onClick={onClose}
                aria-label="Close"
                className="h-8 w-8 flex items-center justify-center rounded-full text-ink-muted hover:bg-surface-muted focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-400"
            >
                <CloseIcon sx={{ fontSize: 18 }} aria-hidden="true" />
            </button>
        </DialogTitle>
        <DialogContent dividers className="!p-0">
            {conversations.length === 0 ? (
                <p className="px-4 py-8 text-center text-sm text-ink-muted">
                    No other conversations to forward to.
                </p>
            ) : (
                <ul className="divide-y divide-surface-border">
                    {conversations.map((c) => (
                        <li key={cid(c)}>
                            <button
                                type="button"
                                onClick={() => { onForward?.(cid(c)); onClose?.(); }}
                                className="w-full text-left px-4 py-3 hover:bg-brand-50/60 transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-400"
                            >
                                <div className="flex items-center justify-between gap-2">
                                    <span className="text-sm font-medium text-ink truncate">{conversationTitle(c, scope)}</span>
                                    <span className="text-[10px] text-ink-muted whitespace-nowrap">{fmtTime(c.lastMessageAt)}</span>
                                </div>
                                <p className="text-xs text-ink-muted truncate">{previewText(c)}</p>
                            </button>
                        </li>
                    ))}
                </ul>
            )}
        </DialogContent>
    </Dialog>
);

export default ForwardDialog;
