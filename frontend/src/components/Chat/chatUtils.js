// Shared formatting + constants for the F9 live-chat component set.
// Pure helpers only — no Redux, no React. Keeps the visual layer token-driven
// and free of magic strings (the report enum is frozen by the schema contract).

export const cid = (c) => c && (c.id || c._id);

// Short clock for message bubbles ("10:30 AM").
export const fmtClock = (iso) => {
    if (!iso) return '';
    const d = new Date(iso);
    return Number.isNaN(d.getTime())
        ? ''
        : d.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' });
};

// Day + clock for list rows / headers ("12 Jun, 10:30 AM") — mirrors MyChats.
export const fmtTime = (iso) => {
    if (!iso) return '';
    const d = new Date(iso);
    return Number.isNaN(d.getTime())
        ? ''
        : d.toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
};

// Human presence/last-seen label from a selectPresence() row (or null).
export const presenceLabel = (presence) => {
    if (!presence) return 'Offline';
    if (presence.state === 'online') return 'Online';
    if (presence.state === 'away') return 'Away';
    if (presence.lastSeen) return `Last seen ${fmtTime(presence.lastSeen)}`;
    return 'Offline';
};

// One-line preview of the most recent message for a conversation row.
export const previewText = (conv) => {
    const lm = conv?.lastMessage;
    // P2: a retracted (delete-for-everyone) last message shows a tombstone, never content.
    if (lm?.deleted) return '🚫 This message was deleted';
    const body = lm?.body;
    if (body) return body;
    // Attachment-only messages carry an empty lastMessage.body but a non-text
    // lastMessage.type (api §P1-A.3 #7) — surface a paperclip affordance instead.
    const type = lm?.type;
    if (type === 'image') return '📷 Photo';
    if (type === 'video') return '🎥 Video';
    if (type === 'audio') return '🎤 Voice message';
    if (type === 'file') return '📎 Attachment';
    return 'No messages yet';
};

// P1-C quote-reply. Build the optimistic `replyPreview` snapshot the surface attaches to
// a send (mirrors the server's denormalized preview — schema replyPreviewSchema). `body`
// is clamped so the embedded snippet never balloons a message row.
export const REPLY_PREVIEW_LEN = 160;
export const buildReplyPreview = (message) => {
    if (!message) return null;
    return {
        senderRole: message.senderRole,
        type: message.type || 'text',
        body: (message.body || '').slice(0, REPLY_PREVIEW_LEN),
    };
};

// One-line text for the quoted line of a reply (in the bubble and the composer banner).
// Attachment-only quotes have an empty body, so fall back to a kind label off `type`.
export const replyQuoteText = (preview) => {
    if (!preview) return '';
    if (preview.body) return preview.body;
    if (preview.type === 'image') return '📷 Photo';
    if (preview.type === 'file') return '📎 Attachment';
    return 'Message';
};

// Who the quoted line attributes the original message to, from the viewer's vantage.
// `mine` = the quoted message was sent by the viewer.
export const replyQuoteAuthor = (preview, viewerRole, peerLabel = 'Support') => {
    if (!preview) return '';
    return preview.senderRole === viewerRole ? 'You' : peerLabel;
};

// P1-E emoji picker. A small curated set of common support-chat emoji — FE-only sugar
// (the server stores whatever UTF-8 the body contains, no schema change). Kept short and
// dependency-free (no emoji-mart) so it stays light and the popover renders one grid.
export const CHAT_EMOJIS = [
    '😀', '😄', '😊', '🙂', '😉', '😍', '😘', '😎',
    '🤔', '😐', '😕', '🙁', '😢', '😭', '😅', '😬',
    '👍', '👎', '🙏', '👏', '🙌', '👌', '🤝', '💪',
    '❤️', '🔥', '🎉', '✅', '❌', '⭐', '💯', '⚡',
    '📦', '🚚', '🛒', '💳', '🧾', '📷', '📎', '⏰',
];

// P2 reactions allowlist — MUST match the backend REACTION_EMOJIS (api: a reaction is a
// constrained signal, not free text). The quick-react picker offers exactly these.
export const REACTION_EMOJIS = ['👍', '❤️', '😂', '😮', '😢', '🙏'];

// Aggregate a message's flat reactions[] into render chips: one per distinct emoji with a
// count and whether the viewer's party reacted with it (drives the "active" chip styling
// and lets a click toggle the viewer's own reaction). `viewerRole` is 'customer'|'support'.
export const aggregateReactions = (reactions, viewerRole) => {
    const order = [];
    const map = new Map();
    for (const r of reactions || []) {
        if (!map.has(r.emoji)) {
            map.set(r.emoji, { emoji: r.emoji, count: 0, mine: false });
            order.push(r.emoji);
        }
        const agg = map.get(r.emoji);
        agg.count += 1;
        if (r.role === viewerRole) agg.mine = true;
    }
    return order.map((e) => map.get(e));
};

// P3 link preview — the first http(s) URL in a message body (or null). Trailing sentence
// punctuation is trimmed so "see https://x.com." yields "https://x.com".
export const extractFirstUrl = (text) => {
    if (!text) return null;
    const m = String(text).match(/https?:\/\/[^\s<>"']+/i);
    if (!m) return null;
    return m[0].replace(/[.,;:!?)\]]+$/, '');
};

// FROZEN report reason enum (schema §1 / api §3.8). Do NOT extend client-side.
export const REPORT_REASONS = [
    { value: 'spam', label: 'Spam' },
    { value: 'abuse', label: 'Abuse' },
    { value: 'harassment', label: 'Harassment' },
    { value: 'other', label: 'Other' },
];

/* ----------------------------------------------------------------------------
 *  Attachments (api §P1-A). The serialized Attachment shape we render is
 *  { id, type:'image'|'file', url, filename, mimeType, size, width|null, height|null }
 *  where url = /api/v1/chat/attachments/<id> (same-origin; the <img>/<a> carries
 *  the auth cookie automatically). These helpers are pure — no React, no MIME
 *  sniffing (the server validates by magic-bytes; the client allowlist below is
 *  advisory UX only, mirroring api §P1-A.5).
 * -------------------------------------------------------------------------- */

// Human-readable byte size ("0 B", "512 B", "1.4 MB", "23 MB").
export const fmtBytes = (bytes) => {
    if (bytes == null || Number.isNaN(Number(bytes))) return '';
    const n = Number(bytes);
    if (n < 1024) return `${n} B`;
    const units = ['KB', 'MB', 'GB'];
    let v = n / 1024;
    let i = 0;
    while (v >= 1024 && i < units.length - 1) {
        v /= 1024;
        i += 1;
    }
    // whole number for KB and for values ≥ 10; one decimal otherwise
    const dp = i === 0 || v >= 10 ? 0 : 1;
    return `${v.toFixed(dp)} ${units[i]}`;
};

// FROZEN allowlist (api §P1-A.5). The server is authoritative (magic-byte sniff);
// these drive the file-picker `accept` filter + the optimistic image/file split.
export const ATTACHMENT_IMAGE_MIME = ['image/png', 'image/jpeg', 'image/webp', 'image/gif'];
export const ATTACHMENT_VIDEO_MIME = ['video/mp4', 'video/webm']; // P2-D
export const ATTACHMENT_AUDIO_MIME = ['audio/webm', 'audio/ogg', 'audio/mpeg']; // P3 voice
export const ATTACHMENT_FILE_MIME = [
    'application/pdf',
    'application/msword', // .doc
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document', // .docx
    'application/vnd.ms-excel', // .xls
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', // .xlsx
    'text/plain', // .txt
    'text/csv', // .csv
    'application/zip', // .zip
];
export const ATTACHMENT_ALLOWED_MIME = [
    ...ATTACHMENT_IMAGE_MIME,
    ...ATTACHMENT_VIDEO_MIME,
    ...ATTACHMENT_AUDIO_MIME,
    ...ATTACHMENT_FILE_MIME,
];

// `accept` attribute for <input type="file"> — extensions (best cross-browser UX)
// plus MIME types. Advisory only; a bypassed pick is caught server-side (415).
export const ATTACHMENT_ACCEPT = [
    '.png', '.jpg', '.jpeg', '.webp', '.gif',
    '.mp4', '.webm',
    '.mp3', '.ogg',
    '.pdf', '.doc', '.docx', '.xls', '.xlsx', '.txt', '.csv', '.zip',
    ...ATTACHMENT_ALLOWED_MIME,
].join(',');

// Max attachments per message (api §P1-A.3 #3) — enforced client-side too.
export const MAX_ATTACHMENTS = 10;

// Coarse category for picking a file-chip icon (the component maps category→icon
// so this stays React-free). Images are handled separately as thumbnails.
export const fileCategory = (mimeType = '') => {
    if (mimeType === 'application/pdf') return 'pdf';
    if (mimeType === 'application/zip') return 'zip';
    if (mimeType.includes('word')) return 'doc';
    if (mimeType.includes('excel') || mimeType.includes('spreadsheet')) return 'sheet';
    if (mimeType === 'text/plain' || mimeType === 'text/csv') return 'text';
    return 'file';
};

// A short, human title for a conversation row given the viewer's scope.
//   customer view → the peer is always the shared Support desk.
//   admin view    → the peer is the customer; fall back to subject / short id.
export const conversationTitle = (conv, scope) => {
    if (!conv) return '';
    if (conv.subject) return conv.subject;
    if (scope === 'admin') {
        const short = String(cid(conv) || '').slice(-6);
        return short ? `Customer · #${short}` : 'Customer chat';
    }
    return 'Flipkart Support';
};
