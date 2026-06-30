const sendEmail = require('./sendEmail');
const presence = require('../realtime/presenceTracker');
const User = require('../models/userModel');

// F9 P1-B — OFFLINE email notification for a new chat message. POST-COMMIT and STRICTLY
// BEST-EFFORT: the send controller calls this AFTER the DB write + the live SSE publish,
// and it NEVER throws into the caller (a notify failure must not fail or slow the send —
// same post-commit-hint discipline as realtime/chatEvents.js).
//
// Direction & gating (realtime §3.3-B reachability, P1-D mute):
//   • support -> customer: email the customer IFF they are OFFLINE (no live chat/notif SSE
//     stream — they would otherwise receive the message live) AND have not muted the
//     conversation (P1-D notificationsMuted). The customer has a real inbox.
//   • customer -> support: the shared-Support identity has no personal inbox, so this is
//     emailed to a configured distribution address (CHAT_SUPPORT_NOTIFY_EMAIL) only when
//     set AND no agent is currently online (isSupportOnline()).
// In all cases email is skipped when SendGrid is not configured for chat (no template id).

const PREVIEW_LEN = 140;

// A short, channel-safe preview. Attachment-only messages have an empty body, so fall back
// to a kind label off `type` (mirrors the frontend previewText / lastMessage rendering).
function messagePreview(message) {
    if (message.body) return message.body.slice(0, PREVIEW_LEN);
    if (message.type === 'image') return '📷 Photo';
    if (message.type === 'file') return '📎 Attachment';
    return 'New message';
}

async function emailCustomerIfOffline(conversation, message) {
    const customerId = conversation.customer;
    if (!customerId) return;
    if (await presence.isOnline(customerId)) return; // reachable live → no email
    const customerParty = (conversation.participants || []).find((p) => p.role === 'customer');
    if (customerParty && customerParty.notificationsMuted) return; // muted (P1-D)

    const templateId = process.env.CHAT_NOTIFY_TEMPLATE_ID;
    if (!templateId) return; // chat email notifications not configured for this deploy

    const user = await User.findById(customerId).select('name email');
    if (!user || !user.email) return;

    await sendEmail({
        email: user.email,
        templateId,
        data: {
            name: user.name || 'there',
            preview: messagePreview(message),
            link: `${process.env.FRONTEND_URL || ''}/chat`,
        },
    });
}

async function emailSupportIfOffline(conversation, message) {
    const to = process.env.CHAT_SUPPORT_NOTIFY_EMAIL;
    if (!to) return;                       // no support distribution configured
    if (await presence.isSupportOnline()) return; // an agent is staffing support → no email
    const templateId = process.env.CHAT_NOTIFY_TEMPLATE_ID;
    if (!templateId) return;

    await sendEmail({
        email: to,
        templateId,
        data: {
            name: 'Support',
            preview: messagePreview(message),
            link: `${process.env.FRONTEND_URL || ''}/admin/chat`,
        },
    });
}

// Entry point — fire-and-forget from the send controllers. Routes by sender direction and
// swallows everything (a notify failure is invisible to the send).
async function notifyOnNewMessage(conversation, message) {
    try {
        if (message.senderRole === 'support') {
            await emailCustomerIfOffline(conversation, message);
        } else if (message.senderRole === 'customer') {
            await emailSupportIfOffline(conversation, message);
        }
    } catch (err) {
        // best-effort: a notification failure must never affect the send path.
    }
}

module.exports = { notifyOnNewMessage, messagePreview };
