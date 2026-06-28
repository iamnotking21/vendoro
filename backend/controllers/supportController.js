const mongoose = require('mongoose');
const SupportTicket = require('../models/supportTicketModel');
const Order = require('../models/orderModel');
const asyncErrorHandler = require('../middlewares/asyncErrorHandler');
const ErrorHandler = require('../utils/errorHandler');
const { publishTicketUpdate } = require('../realtime/supportEvents');
const { createNotification } = require('../services/notificationService');

// Resolve the owner's stringified id from a ticket whose `user` may be a
// populated doc (admin reads) or a bare ObjectId (owner reads).
const ownerIdOf = (t) =>
    t.user && t.user._id ? t.user._id.toString() : t.user.toString();

const TICKET_CATEGORIES = ['order', 'payment', 'product', 'account', 'other'];
const TICKET_STATUSES = ['open', 'in_progress', 'resolved', 'closed'];
const MAX_REPLIES = 100;       // thread cap — see schema design note (16MB ceiling guard)
const MAX_MESSAGE_LEN = 2000;  // mirrors ticketReplySchema.message maxlength

// Coerce ONLY genuine strings; arrays/objects become '' (injection guard).
const str = (v) => (typeof v === 'string' ? v.trim() : '');

// One embedded reply -> public shape.
const serializeReply = (r) => ({
    author: r.author,
    message: r.message,
    at: r.at,
});

// Detail shape: the full thread (initial message + every reply).
const serializeTicket = (t) => ({
    id: t._id,
    subject: t.subject,
    category: t.category,
    orderId: t.orderId,
    message: t.message,
    status: t.status,
    priority: t.priority,
    replies: (t.replies || []).map(serializeReply),
    createdAt: t.createdAt,
    updatedAt: t.updatedAt,
});

// List/summary shape: head fields + messageCount, replies omitted for payload size.
// messageCount counts the initial message (1) plus each appended reply.
const serializeTicketSummary = (t) => ({
    id: t._id,
    subject: t.subject,
    category: t.category,
    orderId: t.orderId,
    status: t.status,
    priority: t.priority,
    messageCount: 1 + (t.replies ? t.replies.length : 0),
    createdAt: t.createdAt,
    updatedAt: t.updatedAt,
});

// Admin shapes include the requester (name/email) since admins triage across
// users. `user` may be a populated doc or a bare ObjectId — handle both.
const serializeUserRef = (u) =>
    u && u._id ? { id: u._id, name: u.name, email: u.email } : u;

const serializeTicketAdminSummary = (t) => ({
    ...serializeTicketSummary(t),
    user: serializeUserRef(t.user),
});

const serializeTicketAdmin = (t) => ({
    ...serializeTicket(t),
    user: serializeUserRef(t.user),
});

// POST /api/v1/support/tickets  (auth required)
exports.createTicket = asyncErrorHandler(async (req, res, next) => {
    const subject = str(req.body.subject);
    const category = str(req.body.category);
    const message = str(req.body.message);

    if (!subject || !category || !message) {
        return next(new ErrorHandler('Please provide subject, category and message', 400));
    }
    if (!TICKET_CATEGORIES.includes(category)) {
        return next(new ErrorHandler(
            `category must be one of: ${TICKET_CATEGORIES.join(', ')}`, 400));
    }
    if (message.length > MAX_MESSAGE_LEN) {
        return next(new ErrorHandler(`Message cannot exceed ${MAX_MESSAGE_LEN} characters`, 400));
    }

    // Optional orderId: only a string id is accepted, must be a valid ObjectId AND
    // must belong to the authenticated user (never link a foreign order).
    let orderId = null;
    if (req.body.orderId !== undefined && req.body.orderId !== null && req.body.orderId !== '') {
        const candidate = str(req.body.orderId);
        if (!mongoose.isValidObjectId(candidate)) {
            return next(new ErrorHandler('Invalid orderId', 400));
        }
        const order = await Order.findOne({ _id: candidate, user: req.user._id });
        if (!order) {
            return next(new ErrorHandler('Order not found', 404));
        }
        orderId = order._id;
    }

    // OWNERSHIP: user is taken ONLY from the verified token; any body.user is ignored.
    const ticket = await SupportTicket.create({
        user: req.user._id,
        subject,
        category,
        message,
        orderId,
    });

    res.status(201).json({
        success: true,
        ticket: serializeTicket(ticket),
    });
});

// GET /api/v1/support/tickets  (auth required) — summary list, scoped to owner.
exports.getMyTickets = asyncErrorHandler(async (req, res) => {
    const tickets = await SupportTicket
        .find({ user: req.user._id })
        .sort({ updatedAt: -1 });

    res.status(200).json({
        success: true,
        count: tickets.length,
        tickets: tickets.map(serializeTicketSummary),
    });
});

// GET /api/v1/support/tickets/:id  (auth required, OWNER-ONLY)
exports.getTicket = asyncErrorHandler(async (req, res, next) => {
    // An invalid id is treated as "not found" (404) rather than a 400/500, keeping
    // the same no-existence-leak response as a foreign id.
    if (!mongoose.isValidObjectId(req.params.id)) {
        return next(new ErrorHandler('Ticket not found', 404));
    }

    // Scoped lookup: a ticket owned by someone else simply does not match and
    // returns 404 (NOT 403) so existence is never leaked.
    const ticket = await SupportTicket.findOne({
        _id: req.params.id,
        user: req.user._id,
    });
    if (!ticket) {
        return next(new ErrorHandler('Ticket not found', 404));
    }

    res.status(200).json({
        success: true,
        ticket: serializeTicket(ticket),
    });
});

// POST /api/v1/support/tickets/:id/reply  (auth required, OWNER-ONLY)
exports.replyToTicket = asyncErrorHandler(async (req, res, next) => {
    const message = str(req.body.message);
    if (!message) {
        return next(new ErrorHandler('Please enter a message', 400));
    }
    if (message.length > MAX_MESSAGE_LEN) {
        return next(new ErrorHandler(`Message cannot exceed ${MAX_MESSAGE_LEN} characters`, 400));
    }

    if (!mongoose.isValidObjectId(req.params.id)) {
        return next(new ErrorHandler('Ticket not found', 404));
    }

    // Owner-scoped lookup: foreign/missing -> 404 (no existence leak).
    const ticket = await SupportTicket.findOne({
        _id: req.params.id,
        user: req.user._id,
    });
    if (!ticket) {
        return next(new ErrorHandler('Ticket not found', 404));
    }

    // A closed ticket is terminal — replies are rejected with a genuine conflict.
    if (ticket.status === 'closed') {
        return next(new ErrorHandler('This ticket is closed', 409));
    }

    // Thread cap: protect against the unbounded-array / 16MB-document risk.
    if (ticket.replies.length >= MAX_REPLIES) {
        return next(new ErrorHandler(
            `This thread has reached its ${MAX_REPLIES}-message limit; please open a new ticket`, 409));
    }

    ticket.replies.push({ author: 'user', message, at: Date.now() });
    // Surface renewed activity to the agent queue while it is being worked.
    if (ticket.status === 'open') {
        ticket.status = 'in_progress';
    }
    await ticket.save(); // timestamps:true bumps updatedAt for "sort by last activity"

    res.status(200).json({
        success: true,
        ticket: serializeTicket(ticket),
    });
});

// ----------------------------------------------------------------------------
// ADMIN — support-ticket inbox (authorizeRoles('admin') enforced at the route).
// ----------------------------------------------------------------------------

// GET /api/v1/admin/support/tickets  — every ticket, newest-activity first,
// with an optional ?status= filter. Summary shape (no reply bodies).
exports.getAllTickets = asyncErrorHandler(async (req, res, next) => {
    const filter = {};
    if (req.query.status !== undefined && req.query.status !== '') {
        const status = str(req.query.status);
        if (!TICKET_STATUSES.includes(status)) {
            return next(new ErrorHandler('Invalid status filter', 400));
        }
        filter.status = status;
    }

    const tickets = await SupportTicket
        .find(filter)
        .populate('user', 'name email')
        .sort({ updatedAt: -1 });

    res.status(200).json({
        success: true,
        count: tickets.length,
        tickets: tickets.map(serializeTicketAdminSummary),
    });
});

// GET /api/v1/admin/support/tickets/:id  — full thread for any ticket.
exports.getTicketAdmin = asyncErrorHandler(async (req, res, next) => {
    if (!mongoose.isValidObjectId(req.params.id)) {
        return next(new ErrorHandler('Ticket not found', 404));
    }

    const ticket = await SupportTicket
        .findById(req.params.id)
        .populate('user', 'name email');
    if (!ticket) {
        return next(new ErrorHandler('Ticket not found', 404));
    }

    res.status(200).json({
        success: true,
        ticket: serializeTicketAdmin(ticket),
    });
});

// PATCH /api/v1/admin/support/tickets/:id  — update ticket status.
exports.updateTicketStatus = asyncErrorHandler(async (req, res, next) => {
    const status = str(req.body.status);
    if (!TICKET_STATUSES.includes(status)) {
        return next(new ErrorHandler(
            `status must be one of: ${TICKET_STATUSES.join(', ')}`, 400));
    }

    if (!mongoose.isValidObjectId(req.params.id)) {
        return next(new ErrorHandler('Ticket not found', 404));
    }

    const ticket = await SupportTicket
        .findById(req.params.id)
        .populate('user', 'name email');
    if (!ticket) {
        return next(new ErrorHandler('Ticket not found', 404));
    }

    ticket.status = status;
    await ticket.save();

    // Live "My Chats" update for the owner (best-effort; never gates the write).
    const ownerId = ownerIdOf(ticket);
    publishTicketUpdate(ownerId, serializeTicket(ticket));
    // Ping the bell only on terminal transitions the user cares about.
    if (status === 'resolved' || status === 'closed') {
        await createNotification({
            user: ownerId,
            type: 'generic',
            title: status === 'resolved' ? 'Your support ticket was resolved' : 'Your support ticket was closed',
            message: ticket.subject,
            link: '/account/chats',
            meta: { ticketId: ticket._id.toString() },
        });
    }

    res.status(200).json({
        success: true,
        ticket: serializeTicketAdmin(ticket),
    });
});

// POST /api/v1/admin/support/tickets/:id/reply  — agent reply (author 'support').
exports.adminReplyToTicket = asyncErrorHandler(async (req, res, next) => {
    const message = str(req.body.message);
    if (!message) {
        return next(new ErrorHandler('Please enter a message', 400));
    }
    if (message.length > MAX_MESSAGE_LEN) {
        return next(new ErrorHandler(`Message cannot exceed ${MAX_MESSAGE_LEN} characters`, 400));
    }

    if (!mongoose.isValidObjectId(req.params.id)) {
        return next(new ErrorHandler('Ticket not found', 404));
    }

    const ticket = await SupportTicket
        .findById(req.params.id)
        .populate('user', 'name email');
    if (!ticket) {
        return next(new ErrorHandler('Ticket not found', 404));
    }

    // A closed ticket is terminal — reopen it explicitly via status update first.
    if (ticket.status === 'closed') {
        return next(new ErrorHandler('This ticket is closed', 409));
    }

    if (ticket.replies.length >= MAX_REPLIES) {
        return next(new ErrorHandler(
            `This thread has reached its ${MAX_REPLIES}-message limit`, 409));
    }

    ticket.replies.push({ author: 'support', message, at: Date.now() });
    // An agent reply moves a brand-new ticket into the active queue.
    if (ticket.status === 'open') {
        ticket.status = 'in_progress';
    }
    await ticket.save();

    // Push the updated thread to the owner's My Chats live, and ping their bell.
    // Both are best-effort accessories to the reply — neither gates the write.
    const ownerId = ownerIdOf(ticket);
    publishTicketUpdate(ownerId, serializeTicket(ticket));
    await createNotification({
        user: ownerId,
        type: 'generic',
        title: 'Support replied to your ticket',
        message: ticket.subject,
        link: '/account/chats',
        meta: { ticketId: ticket._id.toString() },
    });

    res.status(200).json({
        success: true,
        ticket: serializeTicketAdmin(ticket),
    });
});
