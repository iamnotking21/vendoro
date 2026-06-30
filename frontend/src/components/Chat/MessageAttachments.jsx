import { useState } from 'react';
import PictureAsPdfOutlinedIcon from '@mui/icons-material/PictureAsPdfOutlined';
import DescriptionOutlinedIcon from '@mui/icons-material/DescriptionOutlined';
import TableChartOutlinedIcon from '@mui/icons-material/TableChartOutlined';
import FolderZipOutlinedIcon from '@mui/icons-material/FolderZipOutlined';
import ArticleOutlinedIcon from '@mui/icons-material/ArticleOutlined';
import InsertDriveFileOutlinedIcon from '@mui/icons-material/InsertDriveFileOutlined';
import DownloadOutlinedIcon from '@mui/icons-material/DownloadOutlined';
import { fmtBytes, fileCategory } from './chatUtils';
import ImageLightbox from './ImageLightbox';

// Renders a sent message's attachments[] (api §P1-A serialized shape:
// { id, type, url, filename, mimeType, size, width|null, height|null }).
//   • image → constrained, lazy-loaded thumbnail; click/Enter opens the lightbox
//   • file  → a download chip (icon + filename + human size), <a href download>
// Same-origin urls — the <img>/<a> carry the auth cookie automatically; no token
// in JS. Rendered OUTSIDE the colored text bubble so images need no brand fill
// and file chips stay legible for both parties (own/peer).
//
// Responsive: the size caps live on the chip/thumbnail CONTAINER
// (max-w-[16rem] sm:max-w-[18rem]); the <img> is max-w-full so it can never
// exceed its container — at 320px the bubble's max-w-[82%] wins and a very wide
// image shrinks to fit instead of forcing horizontal page scroll (WCAG 1.4.10).
// max-h-[18rem] caps tall/portrait images; the lightbox (90vw/85vh, object-contain)
// stays viewport-relative so it fits both the customer split-pane and the admin shell.
const FileIcon = ({ category }) => {
    const cls = 'shrink-0 text-ink-soft';
    const sx = { fontSize: 22 };
    switch (category) {
        case 'pdf':
            return <PictureAsPdfOutlinedIcon className={cls} sx={sx} aria-hidden="true" />;
        case 'doc':
            return <DescriptionOutlinedIcon className={cls} sx={sx} aria-hidden="true" />;
        case 'sheet':
            return <TableChartOutlinedIcon className={cls} sx={sx} aria-hidden="true" />;
        case 'zip':
            return <FolderZipOutlinedIcon className={cls} sx={sx} aria-hidden="true" />;
        case 'text':
            return <ArticleOutlinedIcon className={cls} sx={sx} aria-hidden="true" />;
        default:
            return <InsertDriveFileOutlinedIcon className={cls} sx={sx} aria-hidden="true" />;
    }
};

// Human file-type word for the download link's accessible name (WCAG 2.4.4 /
// 2.5.3). Derived from the existing fileCategory() so we add no new tokens/strings
// beyond a label map; the visible filename + size stay in the name (Label in Name).
const FILE_TYPE_LABEL = {
    pdf: 'PDF document',
    doc: 'Word document',
    sheet: 'Spreadsheet',
    zip: 'ZIP archive',
    text: 'Text file',
    file: 'File',
};

const MessageAttachments = ({ attachments = [], mine = false, dimmed = false }) => {
    // Gallery index into the message's IMAGE attachments (null = lightbox closed). Lets the
    // lightbox step prev/next across all images in this message (P2-D image gallery).
    const [galleryIndex, setGalleryIndex] = useState(null);

    if (!Array.isArray(attachments) || attachments.length === 0) return null;

    const images = attachments.filter((a) => a.type === 'image');

    return (
        <>
            <div className={`flex flex-col gap-1.5 ${dimmed ? 'opacity-80' : ''} ${mine ? 'items-end' : 'items-start'}`}>
                {attachments.map((att) => {
                    if (att.type === 'video') {
                        // Inline player (P2-D). Same-origin url; the cookie rides automatically.
                        // nosniff + the validated video/* content-type let the element stream it.
                        return (
                            <video
                                key={att.id}
                                src={att.url}
                                controls
                                preload="metadata"
                                aria-label={`Video attachment ${att.filename || ''}`}
                                className="block max-w-[16rem] sm:max-w-[18rem] max-h-[18rem] rounded-xl border border-surface-border bg-black"
                            />
                        );
                    }
                    if (att.type === 'audio') {
                        // Inline audio / voice-message player (P3). Same-origin url + nosniff.
                        return (
                            // eslint-disable-next-line jsx-a11y/media-has-caption
                            <audio
                                key={att.id}
                                src={att.url}
                                controls
                                preload="metadata"
                                aria-label={`Voice message ${att.filename || ''}`}
                                className="block max-w-[16rem] sm:max-w-[18rem]"
                            />
                        );
                    }
                    if (att.type === 'image') {
                        // Reserve intrinsic aspect when known (avoids layout shift).
                        const ratioStyle =
                            att.width && att.height
                                ? { aspectRatio: `${att.width} / ${att.height}` }
                                : undefined;
                        return (
                            <button
                                key={att.id}
                                type="button"
                                onClick={() => setGalleryIndex(images.indexOf(att))}
                                aria-label={`Open image ${att.filename || ''} full size`}
                                className="block max-w-[16rem] sm:max-w-[18rem] rounded-xl overflow-hidden border border-surface-border bg-surface-muted focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-400 hover:opacity-95 transition-opacity"
                            >
                                <img
                                    src={att.url}
                                    alt={att.filename || 'Image attachment'}
                                    loading="lazy"
                                    width={att.width || undefined}
                                    height={att.height || undefined}
                                    style={ratioStyle}
                                    className="block max-w-full max-h-[18rem] w-auto h-auto object-cover"
                                />
                            </button>
                        );
                    }
                    // file chip → download link. Accessible name spells out the action
                    // ("Download"), the human file type and the size so SR users get the
                    // same affordance the icon conveys visually (WCAG 2.4.4 / 1.1.1).
                    const typeLabel = FILE_TYPE_LABEL[fileCategory(att.mimeType)] || 'File';
                    const sizeLabel = fmtBytes(att.size);
                    const fileName = att.filename || 'attachment';
                    return (
                        <a
                            key={att.id}
                            href={att.url}
                            download={att.filename || true}
                            aria-label={`Download ${fileName}, ${typeLabel}${sizeLabel ? `, ${sizeLabel}` : ''}`}
                            className="group flex items-center gap-3 max-w-[16rem] sm:max-w-[18rem] rounded-xl border border-surface-border bg-surface px-3 py-2.5 shadow-soft hover:bg-surface-muted transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-400"
                        >
                            <FileIcon category={fileCategory(att.mimeType)} />
                            <span className="min-w-0 flex-1">
                                <span className="block text-sm font-medium text-ink truncate">{att.filename || 'Attachment'}</span>
                                <span className="block text-[11px] text-ink-muted">{fmtBytes(att.size)}</span>
                            </span>
                            <DownloadOutlinedIcon
                                className="shrink-0 text-ink-muted group-hover:text-brand-600 transition-colors"
                                sx={{ fontSize: 18 }}
                                aria-hidden="true"
                            />
                        </a>
                    );
                })}
            </div>

            <ImageLightbox
                open={galleryIndex !== null}
                attachment={galleryIndex !== null ? images[galleryIndex] : null}
                onClose={() => setGalleryIndex(null)}
                hasPrev={galleryIndex !== null && galleryIndex > 0}
                hasNext={galleryIndex !== null && galleryIndex < images.length - 1}
                onPrev={() => setGalleryIndex((i) => Math.max(0, i - 1))}
                onNext={() => setGalleryIndex((i) => Math.min(images.length - 1, i + 1))}
            />
        </>
    );
};

export default MessageAttachments;
