import { useEffect, useRef, useState } from 'react';
import MicNoneOutlinedIcon from '@mui/icons-material/MicNoneOutlined';
import StopCircleOutlinedIcon from '@mui/icons-material/StopCircleOutlined';
import DeleteOutlineIcon from '@mui/icons-material/DeleteOutline';

// P3 voice messages. Records mic audio via MediaRecorder → an audio Blob → File, handed to
// onCapture(file) so it rides the SAME upload pipeline as any attachment (server validates
// it as type:'audio'). Self-gating: renders NOTHING when getUserMedia/MediaRecorder is
// unavailable (so the composer needn't know). The stream is always stopped on stop/cancel/
// unmount. Best-effort — a permission/record failure quietly resets, never throws.
const isVoiceSupported = () => typeof navigator !== 'undefined'
    && !!navigator.mediaDevices && typeof navigator.mediaDevices.getUserMedia === 'function'
    && typeof window !== 'undefined' && typeof window.MediaRecorder !== 'undefined';

const mmss = (s) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;

const VoiceRecorder = ({ onCapture, disabled = false }) => {
    const [recording, setRecording] = useState(false);
    const [seconds, setSeconds] = useState(0);
    const recorderRef = useRef(null);
    const chunksRef = useRef([]);
    const streamRef = useRef(null);
    const timerRef = useRef(null);

    const cleanup = () => {
        if (timerRef.current) { clearInterval(timerRef.current); timerRef.current = null; }
        if (streamRef.current) { streamRef.current.getTracks().forEach((t) => t.stop()); streamRef.current = null; }
    };
    useEffect(() => cleanup, []);

    if (!isVoiceSupported()) return null;

    const start = async () => {
        try {
            const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
            streamRef.current = stream;
            const preferred = window.MediaRecorder.isTypeSupported
                && window.MediaRecorder.isTypeSupported('audio/webm') ? { mimeType: 'audio/webm' } : undefined;
            const rec = new window.MediaRecorder(stream, preferred);
            chunksRef.current = [];
            rec.ondataavailable = (e) => { if (e.data && e.data.size) chunksRef.current.push(e.data); };
            rec.onstop = () => {
                const type = rec.mimeType || 'audio/webm';
                const blob = new Blob(chunksRef.current, { type });
                const ext = type.includes('ogg') ? 'ogg' : 'webm';
                cleanup();
                setRecording(false);
                if (blob.size > 0) onCapture?.(new File([blob], `voice-${Date.now()}.${ext}`, { type }));
            };
            recorderRef.current = rec;
            rec.start();
            setSeconds(0);
            setRecording(true);
            timerRef.current = setInterval(() => setSeconds((s) => s + 1), 1000);
        } catch (_) {
            cleanup();
            setRecording(false);
        }
    };

    const finish = (save) => {
        if (timerRef.current) { clearInterval(timerRef.current); timerRef.current = null; }
        const rec = recorderRef.current;
        if (rec && rec.state !== 'inactive') {
            if (!save) rec.onstop = () => { cleanup(); setRecording(false); }; // discard
            rec.stop();
        } else {
            cleanup();
            setRecording(false);
        }
    };

    if (recording) {
        return (
            <div className="flex items-center gap-1.5 shrink-0 rounded-full bg-red-50 border border-red-200 px-2 h-10">
                <span className="h-2 w-2 rounded-full bg-red-500 animate-pulse" aria-hidden="true" />
                <span aria-live="polite" className="text-xs font-medium text-red-700 tabular-nums">{mmss(seconds)}</span>
                <button
                    type="button"
                    onClick={() => finish(false)}
                    aria-label="Cancel recording"
                    className="h-7 w-7 flex items-center justify-center rounded-full text-ink-muted hover:text-red-600 focus:outline-none focus-visible:ring-2 focus-visible:ring-red-400"
                >
                    <DeleteOutlineIcon sx={{ fontSize: 18 }} aria-hidden="true" />
                </button>
                <button
                    type="button"
                    onClick={() => finish(true)}
                    aria-label="Stop and attach voice message"
                    className="h-7 w-7 flex items-center justify-center rounded-full text-brand-600 hover:text-brand-800 focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-400"
                >
                    <StopCircleOutlinedIcon sx={{ fontSize: 20 }} aria-hidden="true" />
                </button>
            </div>
        );
    }

    return (
        <button
            type="button"
            onClick={start}
            disabled={disabled}
            aria-label="Record a voice message"
            className="h-10 w-10 shrink-0 flex items-center justify-center text-ink-soft hover:text-brand-600 hover:bg-surface-muted rounded-full transition-colors disabled:opacity-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-400"
        >
            <MicNoneOutlinedIcon sx={{ fontSize: 20 }} aria-hidden="true" />
        </button>
    );
};

export default VoiceRecorder;
