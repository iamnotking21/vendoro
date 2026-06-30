import Dialog from '@mui/material/Dialog';
import CloseIcon from '@mui/icons-material/Close';

// Full-size image viewer for a sent image attachment (api §P1-A).
// Built on MUI Dialog deliberately: it supplies the focus trap, initial focus,
// Escape-to-close (onClose) and focus-return-to-trigger for free — the same
// house pattern the report dialog in AdminChatInbox relies on (WCAG 2.4.3 /
// 2.1.2 / 4.1.2). We only add an accessible name + a labelled close control.
//
// The <img> src is the same-origin serve url; the auth cookie rides automatically
// (never a token in JS). Image-only scope for P1-A — no carousel, no zoom (P2).
const ImageLightbox = ({ open, attachment, onClose }) => {
    if (!attachment) return null;
    return (
        <Dialog
            open={open}
            onClose={onClose}
            maxWidth="lg"
            aria-label={`Image preview: ${attachment.filename || 'attachment'}`}
            PaperProps={{ sx: { backgroundColor: 'transparent', boxShadow: 'none', m: 2, overflow: 'visible' } }}
        >
            <div className="relative inline-flex">
                <button
                    type="button"
                    onClick={onClose}
                    aria-label="Close image preview"
                    className="absolute -top-3 -right-3 z-10 h-9 w-9 flex items-center justify-center rounded-full bg-surface text-ink shadow-soft hover:bg-surface-muted transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-400"
                >
                    <CloseIcon sx={{ fontSize: 20 }} aria-hidden="true" />
                </button>
                <img
                    src={attachment.url}
                    alt={attachment.filename || 'Image attachment'}
                    className="max-w-[90vw] max-h-[85vh] w-auto h-auto object-contain rounded-lg shadow-card bg-surface"
                />
            </div>
        </Dialog>
    );
};

export default ImageLightbox;
