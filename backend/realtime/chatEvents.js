const { publish } = require('./bus');

// F9 real-time chat — domain wrapper over the real-time bus for the LIVE chat
// surface (sibling of supportEvents.js / notificationEvents.js). Controllers call
// these publishers AFTER the DB write has committed; every publish here is a
// post-commit hint and NEVER a gate — a publish failure must not roll anything back
// or fail the REST response (schema decisions #4/#5; realtime §3).
//
// CHANNEL TOPOLOGY (realtime contract §1). Three logical channels ride the SAME
// bus.publish + {event,data} envelope the rest of the app uses:
//   user:<customerId>  -> the customer's own SSE stream(s)
//   support:inbox      -> EVERY connected support/admin stream (shared Support identity)
// (presence:support is presence-only and owned by realtime-engineer's presenceTracker
//  (WAVE 2) — NOT published from here.)
//
// THE ONE PLACE the `user:null ⇒ support:inbox` rule lives (realtime R1): every
// publisher below resolves the customer-vs-support channel from the conversation's
// `customer` id and the actor/typer role, so no controller ever touches a channel
// string. The emitted `data` is byte-identical to the api/realtime frame contracts.
//
// WAVE 2 (realtime-engineer): the per-(party, conversation) TYPING COLLAPSE is now
// implemented here as a thin layer wrapping the raw emit (see publishTyping below).
// The export signature is unchanged, so the chatController typing endpoints call it
// exactly as before. Presence frames are still NOT published from this module — they
// live in presenceTracker.js.

const SUPPORT_INBOX = 'support:inbox';

// Resolve the OTHER party's channel for a given actor/typer role. customer's
// counterpart is the shared Support inbox; support's counterpart is the customer's
// own per-user channel.
const otherPartyChannel = (conversation, actorRole) =>
    actorRole === 'customer'
        ? SUPPORT_INBOX
        : `user:${conversation.customer.toString()}`;

// §3.5 / §4.4 send — a new message was persisted. Emits the `message` frame to BOTH
// party channels (recipient gets live delivery; the sender's OTHER tabs get the echo).
// `data` is the exact Message.serialize() object — byte-identical to the REST 201
// `message` body (the "one shape" guarantee). `message` is the Message mongoose doc.
function publishMessage(conversation, message) {
    const data = message.serialize();
    publish(`user:${conversation.customer.toString()}`, { event: 'message', data });
    publish(SUPPORT_INBOX, { event: 'message', data });
}

// P2 — an EXISTING message changed in place (reactions now; edit / delete-for-everyone
// later). Emits a DISTINCT `message_update` frame (NOT `message`) to both party channels
// carrying the full Message.serialize() shape. The client merges it into the open thread by
// id and does NOT bump the conversation list / unread (a reaction is not new activity) —
// that separation is exactly why this is its own event and not a `message` re-publish.
function publishMessageUpdate(conversation, message) {
    const data = message.serialize();
    publish(`user:${conversation.customer.toString()}`, { event: 'message_update', data });
    publish(SUPPORT_INBOX, { event: 'message_update', data });
}

// §3.6 / §4.5 mark-read — a single read watermark frame to the SENDER's channel (the
// OTHER party from the actor who marked read). `messageId` is the actor's
// lastReadMessageId watermark — the SAME value the REST response returns (realtime R4).
// `actorRole` is the role that just marked read ('customer' | 'support').
function publishReceipt(conversation, { messageId, status, actorRole }) {
    const data = {
        conversationId: conversation._id.toString(),
        messageId: messageId ? messageId.toString() : null,
        status,
    };
    publish(otherPartyChannel(conversation, actorRole), { event: 'receipt', data });
}

// ---- Typing collapse (realtime §4 server throttle) --------------------------------
// publishTyping fires on every (already client-debounced) typing POST, but multiple
// tabs / an aggressive client can still produce a burst. This layer COALESCES repeat
// `isTyping:true` pings for the SAME (conversation, senderRole) party down to at most
// ONE bus publish per ~2.5s window. Within that window further `true` pings publish
// NOTHING — the receiver's ~6s client-side TTL keeps the indicator alive between
// refreshes, so ~1 publish / 2-3s is enough to hold it.
//
// `isTyping:false` ALWAYS passes through immediately (clears the indicator promptly)
// AND drops the window so the next `true` re-publishes without delay. State is a
// bounded in-memory timestamp map keyed per active typing party; stale entries are
// swept on each refreshing publish, so a typer who drops mid-type (no `false` ever
// arrives) leaks nothing — the server holds NO per-typing timer and NO typing state
// beyond these timestamps (realtime §4: a dropped client leaks nothing).
const TYPING_WINDOW_MS = 2500;
const typingThrottle = new Map(); // `${conversationId}:${senderRole}` -> last true-publish ms

const sweepTypingThrottle = (now) => {
    for (const [key, ts] of typingThrottle) {
        if (now - ts > TYPING_WINDOW_MS) typingThrottle.delete(key);
    }
};

// Raw emit — the unconditional frame the WAVE-1 publisher used to send directly.
// §3.7 / §4.6: ephemeral indicator to the OTHER party's channel only (never echoed
// to the typer). `userId` is derived here (the customer's id, or null for the shared
// Support party) so the frame carries zero client-supplied identity (realtime R8).
const emitTyping = (conversation, senderRole, isTyping) => {
    const data = {
        conversationId: conversation._id.toString(),
        userId: senderRole === 'customer' ? conversation.customer.toString() : null,
        senderRole,
        isTyping,
    };
    publish(otherPartyChannel(conversation, senderRole), { event: 'typing', data });
};

function publishTyping(conversation, { senderRole, isTyping }) {
    const typing = !!isTyping;
    const key = `${conversation._id.toString()}:${senderRole}`;
    const now = Date.now();

    if (!typing) {
        // Indicator clear: always immediate, and reset the window.
        typingThrottle.delete(key);
        emitTyping(conversation, senderRole, false);
        return;
    }

    const last = typingThrottle.get(key);
    if (last !== undefined && now - last < TYPING_WINDOW_MS) {
        return; // inside the collapse window — coalesce, publish nothing.
    }
    typingThrottle.set(key, now);
    sweepTypingThrottle(now);
    emitTyping(conversation, senderRole, true);
}

module.exports = {
    publishMessage,
    publishMessageUpdate,
    publishReceipt,
    publishTyping,
};
