// F9 — Live Chat redux constants.
// Binds to the FROZEN contracts:
//   docs/F9-chat-api-contract.md        (16 REST endpoints)
//   docs/F9-chat-realtime-contract.md   (SSE frames: message/receipt/typing/presence)
//   docs/F9-chat-schema-contract.md      (Message.serialize() / Conversation.serialize())
// Naming mirrors constants/supportConstants.js.

// --- Conversation list (+ search / status filter / cursor pagination) -------
export const CHAT_LIST_REQUEST = "CHAT_LIST_REQUEST";
export const CHAT_LIST_SUCCESS = "CHAT_LIST_SUCCESS";
export const CHAT_LIST_FAIL = "CHAT_LIST_FAIL";

// Append the next cursor page onto the existing list (support inbox scroll).
export const CHAT_LIST_MORE_REQUEST = "CHAT_LIST_MORE_REQUEST";
export const CHAT_LIST_MORE_SUCCESS = "CHAT_LIST_MORE_SUCCESS";
export const CHAT_LIST_MORE_FAIL = "CHAT_LIST_MORE_FAIL";

export const CHAT_SET_SEARCH = "CHAT_SET_SEARCH";
export const CHAT_SET_STATUS_FILTER = "CHAT_SET_STATUS_FILTER";

// --- Find-or-create my open conversation (customer, §3.1) -------------------
export const CHAT_CREATE_REQUEST = "CHAT_CREATE_REQUEST";
export const CHAT_CREATE_SUCCESS = "CHAT_CREATE_SUCCESS";
export const CHAT_CREATE_FAIL = "CHAT_CREATE_FAIL";

// --- Single conversation (open / detail) ------------------------------------
export const CHAT_CONVERSATION_REQUEST = "CHAT_CONVERSATION_REQUEST";
export const CHAT_CONVERSATION_SUCCESS = "CHAT_CONVERSATION_SUCCESS";
export const CHAT_CONVERSATION_FAIL = "CHAT_CONVERSATION_FAIL";
export const CHAT_SET_ACTIVE = "CHAT_SET_ACTIVE";
export const CHAT_CLEAR_ACTIVE = "CHAT_CLEAR_ACTIVE";

// --- Message history (cursor pagination, newest-first → reversed to render) -
export const CHAT_MESSAGES_REQUEST = "CHAT_MESSAGES_REQUEST";
export const CHAT_MESSAGES_SUCCESS = "CHAT_MESSAGES_SUCCESS";
export const CHAT_MESSAGES_FAIL = "CHAT_MESSAGES_FAIL";

// Prepend an OLDER page (passing back nextCursor).
export const CHAT_MESSAGES_OLDER_REQUEST = "CHAT_MESSAGES_OLDER_REQUEST";
export const CHAT_MESSAGES_OLDER_SUCCESS = "CHAT_MESSAGES_OLDER_SUCCESS";
export const CHAT_MESSAGES_OLDER_FAIL = "CHAT_MESSAGES_OLDER_FAIL";

// --- Send (optimistic add → reconcile on 201) -------------------------------
export const CHAT_MESSAGE_OPTIMISTIC = "CHAT_MESSAGE_OPTIMISTIC";
export const CHAT_SEND_SUCCESS = "CHAT_SEND_SUCCESS";
export const CHAT_SEND_FAIL = "CHAT_SEND_FAIL";
export const CHAT_MESSAGE_REMOVE = "CHAT_MESSAGE_REMOVE"; // discard a failed optimistic row

// --- Mark read (§3.6 / §4.5) ------------------------------------------------
export const CHAT_READ_SUCCESS = "CHAT_READ_SUCCESS";
export const CHAT_READ_FAIL = "CHAT_READ_FAIL";

// --- Admin close / reopen / block / unblock (§4.7) --------------------------
export const CHAT_UPDATE_REQUEST = "CHAT_UPDATE_REQUEST";
export const CHAT_UPDATE_SUCCESS = "CHAT_UPDATE_SUCCESS";
export const CHAT_UPDATE_FAIL = "CHAT_UPDATE_FAIL";

// --- P1-D conversation management (pin / archive / mute / delete-for-me) ----
export const CHAT_STATE_SUCCESS = "CHAT_STATE_SUCCESS";          // pin/archive/mute → upsert or drop
export const CHAT_REMOVE_CONVERSATION = "CHAT_REMOVE_CONVERSATION"; // delete-for-me / archive → drop row

// --- Report (§3.8 / §4.8) ---------------------------------------------------
export const CHAT_REPORT_REQUEST = "CHAT_REPORT_REQUEST";
export const CHAT_REPORT_SUCCESS = "CHAT_REPORT_SUCCESS";
export const CHAT_REPORT_FAIL = "CHAT_REPORT_FAIL";

// --- Live SSE frames (dispatched from useChatStream) ------------------------
export const CHAT_LIVE_MESSAGE = "CHAT_LIVE_MESSAGE";   // `message`  frame
export const CHAT_LIVE_MESSAGE_UPDATE = "CHAT_LIVE_MESSAGE_UPDATE"; // `message_update` frame (P2 reactions/edit/delete) — in-place, no list bump
export const CHAT_LIVE_RECEIPT = "CHAT_LIVE_RECEIPT";   // `receipt`  frame
export const CHAT_LIVE_TYPING = "CHAT_LIVE_TYPING";     // `typing`   frame
export const CHAT_LIVE_PRESENCE = "CHAT_LIVE_PRESENCE"; // `presence` frame (+ ready snapshot)

export const CLEAR_CHAT_ERRORS = "CLEAR_CHAT_ERRORS";
