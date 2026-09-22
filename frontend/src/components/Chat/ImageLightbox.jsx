import Dialog from '@mui/material/Dialog';
import CloseIcon from '@mui/icons-material/Close';
import ChevronLeftIcon from '@mui/icons-material/ChevronLeft';
import ChevronRightIcon from '@mui/icons-material/ChevronRight';

// Full-size image viewer for a sent image attachment (api §P1-A; P2-D gallery nav).
// Built on MUI Dialog deliberately: it supplies the focus trap, initial focus,
// Escape-to-close (onClose) and focus-return-to-trigger for free — the same
// house pattern the report dialog in AdminChatInbox relies on (WCAG 2.4.3 /
// 2.1.2 / 4.1.2). We add an accessible name, a labelled close control, and
// (when `onPrev`/`onNext` are supplied) prev/next gallery controls + arrow-key nav.
//
// The <img> src is the same-origin serve url; the auth cookie rides automatically
// (never a token in JS). `hasPrev`/`hasNext` gate the arrow controls so it degrades
// to the single-image case (P1-A) when no navigation is provided.
const ImageLightbox = ({ open, attachment, onClose, onPrev, onNext, hasPrev = false, hasNext = false }) => {
    if (!attachment) return null;

    const onKeyDown = (e) => {
        if (e.key === 'ArrowLeft' && hasPrev) { e.preventDefault(); onPrev?.(); }
        else if (e.key === 'ArrowRight' && hasNext) { e.preventDefault(); onNext?.(); }
    };

    return (
        <Dialog
            open={open}
            onClose={onClose}
            onKeyDown={onKeyDown}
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

                {hasPrev && (
                    <button
                        type="button"
                        onClick={onPrev}
                        aria-label="Previous image"
                        className="absolute top-1/2 -translate-y-1/2 -left-3 z-10 h-10 w-10 flex items-center justify-center rounded-full bg-surface text-ink shadow-soft hover:bg-surface-muted transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-400"
                    >
                        <ChevronLeftIcon aria-hidden="true" />
                    </button>
                )}
                {hasNext && (
                    <button
                        type="button"
                        onClick={onNext}
                        aria-label="Next image"
                        className="absolute top-1/2 -translate-y-1/2 -right-3 z-10 h-10 w-10 flex items-center justify-center rounded-full bg-surface text-ink shadow-soft hover:bg-surface-muted transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-400"
                    >
                        <ChevronRightIcon aria-hidden="true" />
                    </button>
                )}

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
