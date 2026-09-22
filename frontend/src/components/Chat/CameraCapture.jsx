import { useEffect, useRef, useState } from 'react';
import Dialog from '@mui/material/Dialog';
import CameraAltIcon from '@mui/icons-material/CameraAlt';

// P2-D camera capture. Opens the device camera via getUserMedia, shows a live preview, and
// on Capture draws the current frame to a canvas → PNG Blob → File, handing it to
// onCapture(file) so it rides the SAME upload pipeline as a picked image. The stream is
// always stopped on close/unmount (no dangling camera light). Permission/availability
// failures degrade to an inline message — never throw. The composer only mounts this when
// navigator.mediaDevices.getUserMedia exists, so this component assumes support when open.
const CameraCapture = ({ open, onCapture, onClose }) => {
    const videoRef = useRef(null);
    const streamRef = useRef(null);
    const [error, setError] = useState('');

    useEffect(() => {
        if (!open) return undefined;
        let cancelled = false;
        setError('');
        (async () => {
            try {
                const stream = await navigator.mediaDevices.getUserMedia({
                    video: { facingMode: 'environment' },
                    audio: false,
                });
                if (cancelled) { stream.getTracks().forEach((t) => t.stop()); return; }
                streamRef.current = stream;
                if (videoRef.current) videoRef.current.srcObject = stream;
            } catch (_) {
                if (!cancelled) setError('Camera unavailable or permission denied.');
            }
        })();
        return () => {
            cancelled = true;
            if (streamRef.current) {
                streamRef.current.getTracks().forEach((t) => t.stop());
                streamRef.current = null;
            }
        };
    }, [open]);

    const capture = () => {
        const v = videoRef.current;
        if (!v) return;
        const canvas = document.createElement('canvas');
        canvas.width = v.videoWidth || 640;
        canvas.height = v.videoHeight || 480;
        const ctx = canvas.getContext('2d');
        if (!ctx) return;
        ctx.drawImage(v, 0, 0, canvas.width, canvas.height);
        canvas.toBlob((blob) => {
            if (!blob) return;
            const file = new File([blob], `photo-${Date.now()}.png`, { type: 'image/png' });
            onCapture?.(file);
            onClose?.();
        }, 'image/png');
    };

    return (
        <Dialog open={open} onClose={onClose} maxWidth="sm" fullWidth aria-label="Take a photo">
            <div className="p-3 flex flex-col gap-3">
                {error ? (
                    <p role="alert" className="text-sm text-red-600 py-6 text-center">{error}</p>
                ) : (
                    // eslint-disable-next-line jsx-a11y/media-has-caption
                    <video ref={videoRef} autoPlay playsInline aria-label="Camera preview" className="w-full rounded-lg bg-black" />
                )}
                <div className="flex justify-end gap-2">
                    <button
                        type="button"
                        onClick={onClose}
                        className="px-4 py-2 text-sm font-medium text-ink-soft hover:text-ink transition-colors"
                    >
                        Cancel
                    </button>
                    <button
                        type="button"
                        onClick={capture}
                        disabled={!!error}
                        className="inline-flex items-center gap-1.5 bg-accent-gradient px-5 py-2 text-sm font-semibold text-white rounded-md shadow-soft hover:shadow-accent-glow transition-shadow disabled:opacity-50"
                    >
                        <CameraAltIcon sx={{ fontSize: 18 }} aria-hidden="true" /> Capture
                    </button>
                </div>
            </div>
        </Dialog>
    );
};

export default CameraCapture;
