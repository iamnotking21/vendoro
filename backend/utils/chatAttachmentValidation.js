const ErrorHandler = require('./errorHandler');

// F9 P1-A — attachment content validation (api §P1-A.5). Validation is by MAGIC-BYTE
// SNIFF of the ACTUAL bytes, never the client-declared Content-Type header or the
// filename extension (those are advisory; a mismatch is a 415). The validated mimeType
// returned here is what gets STORED on ChatAttachment.mimeType and later served back as
// the Content-Type — so an attacker-influenced header never reaches the browser.
//
// Pure module: no DB, no req. Throws ErrorHandler(415|413) the same way the chat
// controller's other validators throw 400 (the codebase throws ErrorHandler from helpers).

// --- size caps (api §P1-A.5; env-overridable) --------------------------------------
const IMAGE_MAX_BYTES = parseInt(process.env.CHAT_ATTACH_IMAGE_MAX_BYTES, 10) || 10 * 1024 * 1024; // 10 MB
const FILE_MAX_BYTES = parseInt(process.env.CHAT_ATTACH_FILE_MAX_BYTES, 10) || 25 * 1024 * 1024;   // 25 MB
const VIDEO_MAX_BYTES = parseInt(process.env.CHAT_ATTACH_VIDEO_MAX_BYTES, 10) || 50 * 1024 * 1024; // 50 MB (P2-D)
const AUDIO_MAX_BYTES = parseInt(process.env.CHAT_ATTACH_AUDIO_MAX_BYTES, 10) || 25 * 1024 * 1024; // 25 MB (P3 voice)
// The route-level multipart parser ceiling (busboy fileSize) is the LARGEST class cap, so a
// legitimately-large video isn't truncated before enforceSizeCap can apply the per-class cap.
const UPLOAD_MAX_BYTES = Math.max(IMAGE_MAX_BYTES, FILE_MAX_BYTES, VIDEO_MAX_BYTES, AUDIO_MAX_BYTES);

// --- allowlist (api §P1-A.5) -------------------------------------------------------
// Images are FULLY determined by magic bytes -> the declared header is ignored entirely.
const IMAGE_MIME = {
    png: 'image/png',
    jpeg: 'image/jpeg',
    gif: 'image/gif',
    webp: 'image/webp',
};
// Container formats (zip/OLE) share a signature with several office types; the magic
// bytes confirm the CONTAINER, the specific subtype is taken from the declared header
// only IF it is itself allowlisted (else a safe default / 415).
const ZIP_FAMILY = [
    'application/zip',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document', // .docx
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',       // .xlsx
];
const OLE_FAMILY = [
    'application/msword',          // .doc
    'application/vnd.ms-excel',    // .xls
];
const TEXT_ALLOWED = ['text/plain', 'text/csv'];

// --- magic-byte signatures ---------------------------------------------------------
const startsWith = (buf, bytes, offset = 0) => {
    if (buf.length < offset + bytes.length) return false;
    for (let i = 0; i < bytes.length; i++) {
        if (buf[offset + i] !== bytes[i]) return false;
    }
    return true;
};

const SIG = {
    png: [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a],
    jpeg: [0xff, 0xd8, 0xff],
    gif87: [0x47, 0x49, 0x46, 0x38, 0x37, 0x61], // GIF87a
    gif89: [0x47, 0x49, 0x46, 0x38, 0x39, 0x61], // GIF89a
    pdf: [0x25, 0x50, 0x44, 0x46, 0x2d],         // %PDF-
    zipLocal: [0x50, 0x4b, 0x03, 0x04],          // PK\x03\x04
    zipEmpty: [0x50, 0x4b, 0x05, 0x06],
    zipSpan: [0x50, 0x4b, 0x07, 0x08],
    ole: [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1], // legacy office (CFB)
    riff: [0x52, 0x49, 0x46, 0x46],              // RIFF
    webp: [0x57, 0x45, 0x42, 0x50],              // WEBP (at offset 8)
    ftyp: [0x66, 0x74, 0x79, 0x70],              // 'ftyp' (ISO-BMFF / MP4, at offset 4) — P2-D
    ebml: [0x1a, 0x45, 0xdf, 0xa3],              // EBML header (WebM/Matroska) — P2-D
    ogg: [0x4f, 0x67, 0x67, 0x53],               // 'OggS' (Ogg container) — P3 audio
    id3: [0x49, 0x44, 0x33],                     // 'ID3' (MP3 with ID3v2 tag) — P3 audio
};

// MP3 MPEG-audio frame sync (no ID3 tag): 0xFF followed by a frame-sync second byte.
const isMp3FrameSync = (buf) => buf.length >= 2 && buf[0] === 0xff && [0xfb, 0xf3, 0xf2, 0xfa].includes(buf[1]);

// Returns a coarse container token from the bytes, or null when nothing matches.
function detect(buf) {
    if (startsWith(buf, SIG.png)) return 'png';
    if (startsWith(buf, SIG.jpeg)) return 'jpeg';
    if (startsWith(buf, SIG.gif87) || startsWith(buf, SIG.gif89)) return 'gif';
    if (startsWith(buf, SIG.riff) && startsWith(buf, SIG.webp, 8)) return 'webp';
    if (startsWith(buf, SIG.pdf)) return 'pdf';
    if (startsWith(buf, SIG.zipLocal) || startsWith(buf, SIG.zipEmpty) || startsWith(buf, SIG.zipSpan)) return 'zip';
    if (startsWith(buf, SIG.ole)) return 'ole';
    // Audio (P3): Ogg + MP3 have distinct signatures. (WebM/Matroska EBML is shared with
    // video; the audio-vs-video split for EBML is by the allowlisted declared subtype below,
    // mirroring the zip/OOXML container handling.)
    if (startsWith(buf, SIG.ogg)) return 'ogg';
    if (startsWith(buf, SIG.id3) || isMp3FrameSync(buf)) return 'mp3';
    // Video (P2-D): MP4/ISO-BMFF carries 'ftyp' at offset 4; WebM/Matroska starts with EBML.
    if (startsWith(buf, SIG.ftyp, 4)) return 'mp4';
    if (startsWith(buf, SIG.ebml)) return 'webm';
    return null;
}

// Reject the explicitly-excluded markup/script formats (api §P1-A.5: svg/html/xhtml/js).
// These carry no binary signature, so a spoofed `image/png` whose body is really an SVG
// or HTML document lands here and is 415'd (the stored-XSS vector).
function looksLikeMarkup(buf) {
    // strip leading whitespace + a possible UTF-8 BOM (EF BB BF) before sniffing
    const s = buf.slice(0, 512).toString('latin1').replace(/^[\s\x00-\x20ï»¿]+/, '').toLowerCase();
    return (
        s.startsWith('<?xml')
        || s.startsWith('<svg')
        || s.startsWith('<html')
        || s.startsWith('<!doctype html')
        || s.startsWith('<!doctype svg')
        || /<svg[\s/>]/.test(s)
        || /<html[\s/>]/.test(s)
        || /<script[\s/>]/.test(s)
    );
}

// Heuristic "is this plausibly UTF-8/ASCII text" — text/plain & text/csv have NO magic
// bytes, so they are accepted only when the content scans as text AND the declared type
// is in the text allowlist. A NUL byte or stray control char => binary (not text).
function isProbablyText(buf) {
    const len = Math.min(buf.length, 8192);
    if (len === 0) return false;
    for (let i = 0; i < len; i++) {
        const b = buf[i];
        if (b === 0) return false;                 // NUL => binary
        if (b < 0x09) return false;                // control char below \t
        if (b > 0x0d && b < 0x20) return false;    // control char (allow \t\n\v\f\r)
        // >= 0x20 printable, and >= 0x80 permitted as UTF-8 continuation/lead bytes
    }
    return true;
}

const normalizeDeclared = (declaredMime) =>
    String(declaredMime || '').toLowerCase().split(';')[0].trim();

// MAIN entry: sniff + allowlist. Returns { type: 'image'|'file', mimeType } or throws
// ErrorHandler(415). The returned mimeType is the SERVER-VALIDATED one to persist.
function validateUpload(buffer, declaredMime) {
    const declared = normalizeDeclared(declaredMime);
    const det = detect(buffer);

    if (det && IMAGE_MIME[det]) {
        // Image type is authoritative from the bytes; declared header ignored.
        return { type: 'image', mimeType: IMAGE_MIME[det] };
    }
    if (det === 'pdf') {
        return { type: 'file', mimeType: 'application/pdf' };
    }
    // Audio (P3) — Ogg + MP3 are authoritative from the bytes.
    if (det === 'ogg') {
        return { type: 'audio', mimeType: 'audio/ogg' };
    }
    if (det === 'mp3') {
        return { type: 'audio', mimeType: 'audio/mpeg' };
    }
    // Video (P2-D) — authoritative from the bytes; declared header ignored.
    if (det === 'mp4') {
        return { type: 'video', mimeType: 'video/mp4' };
    }
    if (det === 'webm') {
        // EBML container confirmed; the audio-vs-video split is the allowlisted declared
        // subtype (the player element is sandboxed either way — nosniff + stored mimeType).
        // MediaRecorder voice notes arrive as audio/webm; everything else stays video/webm.
        if (declared === 'audio/webm') {
            return { type: 'audio', mimeType: 'audio/webm' };
        }
        return { type: 'video', mimeType: 'video/webm' };
    }
    if (det === 'zip') {
        // Confirmed a zip container; trust the declared OOXML subtype iff allowlisted.
        const mimeType = ZIP_FAMILY.includes(declared) ? declared : 'application/zip';
        return { type: 'file', mimeType };
    }
    if (det === 'ole') {
        if (OLE_FAMILY.includes(declared)) {
            return { type: 'file', mimeType: declared };
        }
        throw new ErrorHandler('This file type is not allowed', 415);
    }

    // No binary signature. First close the markup/script vector, then allow text.
    if (looksLikeMarkup(buffer)) {
        throw new ErrorHandler('This file type is not allowed', 415);
    }
    if (isProbablyText(buffer)) {
        if (TEXT_ALLOWED.includes(declared)) {
            return { type: 'file', mimeType: declared };
        }
        // Text bytes declared as a non-text/image type is a header/content MISMATCH.
        if (!declared || declared === 'application/octet-stream') {
            return { type: 'file', mimeType: 'text/plain' };
        }
        throw new ErrorHandler('This file type is not allowed', 415);
    }

    // Unknown binary with no allowlisted signature.
    throw new ErrorHandler('This file type is not allowed', 415);
}

// Per-class size cap (api §P1-A.5). Run AFTER validateUpload so the class is known.
const CLASS_CAP = {
    image: IMAGE_MAX_BYTES,
    video: VIDEO_MAX_BYTES,
    audio: AUDIO_MAX_BYTES,
    file: FILE_MAX_BYTES,
};
function enforceSizeCap(type, size) {
    const cap = CLASS_CAP[type] || FILE_MAX_BYTES;
    if (size > cap) {
        throw new ErrorHandler('Attachment is too large', 413);
    }
}

// Sanitize the client filename to a safe display basename (api §P1-A.0 / schema §3B):
// basename only, path separators & control chars stripped, <= 255 chars.
function sanitizeFilename(name) {
    const base = String(name || 'file').replace(/^.*[\\/]/, ''); // drop any path prefix
    const cleaned = base
        .replace(/[\x00-\x1f\x7f]/g, '') // control chars
        .replace(/[\\/]/g, '')           // residual separators
        .replace(/"/g, '')               // quotes (Content-Disposition safety)
        .trim();
    return (cleaned || 'file').slice(0, 255);
}

// Image dimension probe. Uses `image-size` (pure JS) IFF it is installed; otherwise
// returns nulls (api note: do NOT add a heavy dep like sharp). Optional require so the
// module loads whether or not the dependency is present.
let sizeOf = null;
let imageSizeAvailable = false;
try {
    /* eslint-disable global-require */
    sizeOf = require('image-size');
    imageSizeAvailable = true;
} catch (err) {
    sizeOf = null;
    imageSizeAvailable = false;
}

function probeDimensions(buffer) {
    if (!sizeOf) return { width: null, height: null };
    try {
        const d = sizeOf(buffer);
        return {
            width: d && Number.isFinite(d.width) ? d.width : null,
            height: d && Number.isFinite(d.height) ? d.height : null,
        };
    } catch (err) {
        return { width: null, height: null };
    }
}

module.exports = {
    validateUpload,
    enforceSizeCap,
    sanitizeFilename,
    probeDimensions,
    imageSizeAvailable,
    IMAGE_MAX_BYTES,
    FILE_MAX_BYTES,
    VIDEO_MAX_BYTES,
    AUDIO_MAX_BYTES,
    UPLOAD_MAX_BYTES,
};
