import React from 'react';
import '@testing-library/jest-dom';
import { render, screen, fireEvent } from '@testing-library/react';
import MessageBubble from './MessageBubble';

// P1-C quote-reply rendering on a bubble. Prop-only (no Redux): the bubble renders the
// denormalized `replyPreview` quoted line and offers a Reply affordance that calls back
// with the message. The quoted author is attributed from the viewer's vantage.

const msg = (over = {}) => ({
    id: 'm1', conversation: 'c1', senderRole: 'support', senderUser: null,
    type: 'text', body: 'Here is your label', status: 'sent',
    createdAt: '2026-06-30T10:00:00.000Z', attachments: [], replyPreview: null, ...over,
});

describe('MessageBubble — quoted reply preview', () => {
    it('renders the quoted line (author + snippet) when replyPreview is present', () => {
        const message = msg({
            replyPreview: { senderRole: 'customer', type: 'text', body: 'Where is my order?' },
        });
        render(<MessageBubble message={message} mine viewerRole="support" peerLabel="Customer" />);

        // The quoted message was sent by the customer; from the support viewer it is "Customer".
        expect(screen.getByText('Customer')).toBeInTheDocument();
        expect(screen.getByText('Where is my order?')).toBeInTheDocument();
    });

    it('attributes a self-quote as "You"', () => {
        const message = msg({
            senderRole: 'customer',
            replyPreview: { senderRole: 'customer', type: 'text', body: 'my earlier note' },
        });
        render(<MessageBubble message={message} mine viewerRole="customer" peerLabel="Support" />);
        // "You" appears in BOTH the quoted-author line and the meta row (own message).
        expect(screen.getAllByText('You').length).toBeGreaterThanOrEqual(2);
        expect(screen.getByText('my earlier note')).toBeInTheDocument();
    });

    it('shows a kind label for an attachment-only quoted message (empty body)', () => {
        const message = msg({
            replyPreview: { senderRole: 'customer', type: 'image', body: '' },
        });
        render(<MessageBubble message={message} mine viewerRole="support" peerLabel="Customer" />);
        expect(screen.getByText('📷 Photo')).toBeInTheDocument();
    });

    it('renders no quoted line when the message is not a reply', () => {
        render(<MessageBubble message={msg()} mine={false} viewerRole="customer" peerLabel="Support" />);
        // Only the body text; no quoted strip.
        expect(screen.getByText('Here is your label')).toBeInTheDocument();
    });
});

describe('MessageBubble — Reply affordance', () => {
    it('calls onReply with the message when Reply is activated', () => {
        const onReply = jest.fn();
        const message = msg();
        render(<MessageBubble message={message} mine={false} viewerRole="customer" peerLabel="Support" onReply={onReply} />);

        fireEvent.click(screen.getByRole('button', { name: /reply to support/i }));
        expect(onReply).toHaveBeenCalledTimes(1);
        expect(onReply).toHaveBeenCalledWith(message);
    });

    it('does NOT offer Reply on an in-flight optimistic row', () => {
        render(<MessageBubble message={msg({ pending: true })} mine viewerRole="customer" peerLabel="Support" onReply={jest.fn()} />);
        expect(screen.queryByRole('button', { name: /reply/i })).not.toBeInTheDocument();
    });

    it('does NOT offer Reply on a failed send', () => {
        render(<MessageBubble message={msg({ failed: true })} mine viewerRole="customer" peerLabel="Support" onReply={jest.fn()} />);
        expect(screen.queryByRole('button', { name: /^reply to/i })).not.toBeInTheDocument();
    });

    it('renders no Reply button when onReply is not provided', () => {
        render(<MessageBubble message={msg()} mine={false} viewerRole="customer" peerLabel="Support" />);
        expect(screen.queryByRole('button', { name: /reply/i })).not.toBeInTheDocument();
    });
});
