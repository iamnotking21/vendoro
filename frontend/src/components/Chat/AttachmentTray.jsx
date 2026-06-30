import CloseIcon from '@mui/icons-material/Close';
import ReplayIcon from '@mui/icons-material/Replay';
import ErrorOutlineIcon from '@mui/icons-material/ErrorOutline';
import PictureAsPdfOutlinedIcon from '@mui/icons-material/PictureAsPdfOutlined';
import DescriptionOutlinedIcon from '@mui/icons-material/DescriptionOutlined';
import TableChartOutlinedIcon from '@mui/icons-material/TableChartOutlined';
import FolderZipOutlinedIcon from '@mui/icons-material/FolderZipOutlined';
import ArticleOutlinedIcon from '@mui/icons-material/ArticleOutlined';
import InsertDriveFileOutlinedIcon from '@mui/icons-material/InsertDriveFileOutlined';
import { fmtBytes, fileCategory } from './chatUtils';

// Composer-local preview tray for PENDING uploads (not yet sent). Each item:
//   { tempId, file, status:'uploading'|'done'|'error', progress, attachment?,
//     error?, previewUrl?, isImage }
// Purely presentational — upload/remove/retry are owned by ChatComposer.
//
// A11y: the tray is a labelled group; per-file progress + error transitions are
// announced via a single coherent role="status" summary (WCAG 4.1.3) — the
// summary text is count-based (not %-based) so it does NOT storm on every
// progress tick. Per-file progress is exposed non-visually via role="progressbar"
// + aria-valuenow (WCAG 1.4.1 / 4.1.2), and the uploading row carries aria-busy.
// The remove and retry controls carry filename-specific labels.
//
// Responsive: chips wrap (flex-wrap) rather than horizontally scroll, so the tray
// reflows to one column at 320px with no horizontal scroll (WCAG 1.4.10). A
// bounded max-height + vertical scroll keeps a large pending-upload set from
// pushing the composer input off-screen on short / <360px viewports; overflow-x
// is pinned hidden so the wrap never degrades into a horizontal scrollbar.
const TrayFileIcon = ({ category }) => {
    const cls = 'shrink-0 text-ink-soft';
    const sx = { fontSize: 20 };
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

const AttachmentTray = ({ items = [], error = '', onRemove, onRetry }) => {
    if (items.length === 0 && !error) return null;

    // A concise live-region summary of overall progress/errors for SR users.
    const uploading = items.filter((i) => i.status === 'uploading').length;
    const failed = items.filter((i) => i.status === 'error').length;
    const liveSummary = [
        items.length ? `${items.length} attachment${items.length === 1 ? '' : 's'} ready` : '',
        uploading ? `${uploading} uploading` : '',
        failed ? `${failed} failed to upload` : '',
    ]
        .filter(Boolean)
        .join(', ');

    return (
        <div
            role="group"
            aria-label="Attachments to send"
            className="px-3 sm:px-4 pt-3 flex flex-col gap-2"
        >
            {/* aria-atomic so the whole summary is re-read as one coherent unit on each
                state change (uploading→done→error), never a partial fragment. */}
            <p className="sr-only" role="status" aria-atomic="true">{liveSummary}</p>
            {error && (
                <p role="status" aria-atomic="true" className="flex items-center gap-1.5 text-[12px] text-red-600">
                    <ErrorOutlineIcon sx={{ fontSize: 16 }} aria-hidden="true" />
                    {error}
                </p>
            )}

            <ul className="flex flex-wrap gap-2 list-none m-0 p-0 max-h-[10rem] overflow-y-auto overflow-x-hidden">
                {items.map((item) => {
                    const { tempId, file, status, progress, attachment, isImage, previewUrl } = item;
                    const name = attachment?.filename || file?.name || 'Attachment';
                    const size = attachment?.size ?? file?.size;
                    const isError = status === 'error';
                    const isUploading = status === 'uploading';

                    return (
                        <li
                            key={tempId}
                            aria-busy={isUploading}
                            className={`relative flex items-center gap-2 rounded-xl border bg-surface pl-2 pr-7 py-2 shadow-soft ${
                                isError ? 'border-red-300' : 'border-surface-border'
                            }`}
                        >
                            {/* thumbnail (image) or file icon */}
                            {isImage && previewUrl ? (
                                <span className="relative h-10 w-10 shrink-0 rounded-lg overflow-hidden bg-surface-muted">
                                    <img src={previewUrl} alt="" aria-hidden="true" className="h-full w-full object-cover" />
                                    {isUploading && (
                                        <span
                                            role="progressbar"
                                            aria-valuenow={progress}
                                            aria-valuemin={0}
                                            aria-valuemax={100}
                                            aria-label={`Uploading ${name}`}
                                            // Scrim bumped ink/40 → ink/70: white % text now clears 4.5:1
                                            // (~5.9:1 worst case over a pure-white photo) per WCAG 1.4.3 /
                                            // 1.4.11. role="progressbar" already conveys this non-visually.
                                            className="absolute inset-0 bg-ink/70 flex items-center justify-center text-[10px] font-semibold text-white"
                                        >
                                            {progress}%
                                        </span>
                                    )}
                                </span>
                            ) : (
                                <span className="h-10 w-10 shrink-0 rounded-lg bg-surface-muted flex items-center justify-center">
                                    <TrayFileIcon category={fileCategory(attachment?.mimeType || file?.type)} />
                                </span>
                            )}

                            <span className="min-w-0 max-w-[8.5rem]">
                                <span className="block text-[12px] font-medium text-ink truncate">{name}</span>
                                <span className="block text-[10px] text-ink-muted">
                                    {isError ? (
                                        <span className="text-red-600">{item.error || 'Upload failed'}</span>
                                    ) : isUploading ? (
                                        `Uploading… ${progress}%`
                                    ) : (
                                        fmtBytes(size)
                                    )}
                                </span>
                                {/* slim progress bar for the file (non-image) case */}
                                {isUploading && !isImage && (
                                    <span
                                        role="progressbar"
                                        aria-valuenow={progress}
                                        aria-valuemin={0}
                                        aria-valuemax={100}
                                        aria-label={`Uploading ${name}`}
                                        className="mt-1 block h-1 w-full rounded-full bg-surface-muted overflow-hidden"
                                    >
                                        <span
                                            aria-hidden="true"
                                            className="block h-full bg-accent-gradient transition-[width] duration-150"
                                            style={{ width: `${progress}%` }}
                                        />
                                    </span>
                                )}
                            </span>

                            {isError && (
                                <button
                                    type="button"
                                    onClick={() => onRetry?.(tempId)}
                                    aria-label={`Retry uploading ${name}`}
                                    className="shrink-0 text-brand-600 hover:text-brand-800 transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-400 rounded"
                                >
                                    <ReplayIcon sx={{ fontSize: 18 }} aria-hidden="true" />
                                </button>
                            )}

                            {/* remove (×) — top-right corner */}
                            <button
                                type="button"
                                onClick={() => onRemove?.(tempId)}
                                aria-label={`Remove ${name}`}
                                className="absolute top-1 right-1 h-5 w-5 flex items-center justify-center rounded-full bg-surface-muted text-ink-soft hover:bg-surface-border hover:text-ink transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-400"
                            >
                                <CloseIcon sx={{ fontSize: 14 }} aria-hidden="true" />
                            </button>
                        </li>
                    );
                })}
            </ul>
        </div>
    );
};

export default AttachmentTray;
