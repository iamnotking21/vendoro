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
    const body = conv?.lastMessage?.body;
    if (!body) return 'No messages yet';
    return body;
};

// FROZEN report reason enum (schema §1 / api §3.8). Do NOT extend client-side.
export const REPORT_REASONS = [
    { value: 'spam', label: 'Spam' },
    { value: 'abuse', label: 'Abuse' },
    { value: 'harassment', label: 'Harassment' },
    { value: 'other', label: 'Other' },
];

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
