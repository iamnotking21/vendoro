import React from 'react';
import '@testing-library/jest-dom';
import { render, screen, fireEvent } from '@testing-library/react';
import MessageBubble from './MessageBubble';

// P2 edit + delete-for-everyone affordances on a bubble (prop-only, no Redux).

const msg = (over = {}) => ({
    id: 'm1', conversation: 'c1', senderRole: 'customer', senderUser: 'u1',
    type: 'text', body: 'hello', status: 'sent', createdAt: '2026-06-30T10:00:00.000Z',
    attachments: [], replyPreview: null, reactions: [], editedAt: null, deletedForEveryone: false, ...over,
});

describe('MessageBubble — delete-for-everyone tombstone', () => {
    it('renders a tombstone with no content or actions when deletedForEveryone', () => {
        render(<MessageBubble message={msg({ deletedForEveryone: true, body: '' })} mine viewerRole="customer" onEdit={jest.fn()} onDelete={jest.fn()} onReact={jest.fn()} />);
        expect(screen.getByText(/this message was deleted/i)).toBeInTheDocument();
        expect(screen.queryByRole('button', { name: /edit message/i })).not.toBeInTheDocument();
        expect(screen.queryByRole('button', { name: /delete message/i })).not.toBeInTheDocument();
        expect(screen.queryByRole('button', { name: /add reaction/i })).not.toBeInTheDocument();
    });
});

describe('MessageBubble — edited marker', () => {
    it('shows an "edited" marker when editedAt is set', () => {
        render(<MessageBubble message={msg({ editedAt: '2026-06-30T10:05:00.000Z' })} mine viewerRole="customer" />);
        expect(screen.getByText(/edited/i)).toBeInTheDocument();
    });
});

describe('MessageBubble — edit', () => {
    it('opens an inline editor and saves the new body via onEdit', () => {
        const onEdit = jest.fn();
        const message = msg();
        render(<MessageBubble message={message} mine viewerRole="customer" onEdit={onEdit} />);

        fireEvent.click(screen.getByRole('button', { name: /edit message/i }));
        const box = screen.getByLabelText('Edit message');
        fireEvent.change(box, { target: { value: 'hello edited' } });
        fireEvent.click(screen.getByText('Save'));
        expect(onEdit).toHaveBeenCalledWith(message, 'hello edited');
    });

    it('does not call onEdit when the body is unchanged', () => {
        const onEdit = jest.fn();
        render(<MessageBubble message={msg()} mine viewerRole="customer" onEdit={onEdit} />);
        fireEvent.click(screen.getByRole('button', { name: /edit message/i }));
        fireEvent.click(screen.getByText('Save')); // unchanged
        expect(onEdit).not.toHaveBeenCalled();
    });

    it('offers no Edit on a peer message', () => {
        render(<MessageBubble message={msg({ senderRole: 'support', senderUser: null })} mine={false} viewerRole="customer" onEdit={jest.fn()} />);
        expect(screen.queryByRole('button', { name: /edit message/i })).not.toBeInTheDocument();
    });
});

describe('MessageBubble — forward', () => {
    it('raises onForward for a settled message (own or peer)', () => {
        const onForward = jest.fn();
        const peer = msg({ senderRole: 'support', senderUser: null });
        render(<MessageBubble message={peer} mine={false} viewerRole="customer" onForward={onForward} />);
        fireEvent.click(screen.getByRole('button', { name: /forward message/i }));
        expect(onForward).toHaveBeenCalledWith(peer);
    });

    it('renders a "Forwarded" marker on a forwarded message', () => {
        render(<MessageBubble message={msg({ forwarded: true })} mine viewerRole="customer" />);
        expect(screen.getByText(/forwarded/i)).toBeInTheDocument();
    });

    it('offers no forward on a pending row', () => {
        render(<MessageBubble message={msg({ pending: true })} mine viewerRole="customer" onForward={jest.fn()} />);
        expect(screen.queryByRole('button', { name: /forward message/i })).not.toBeInTheDocument();
    });
});

describe('MessageBubble — delete', () => {
    it('raises onDelete for an own message', () => {
        const onDelete = jest.fn();
        const message = msg();
        render(<MessageBubble message={message} mine viewerRole="customer" onDelete={onDelete} />);
        fireEvent.click(screen.getByRole('button', { name: /delete message for everyone/i }));
        expect(onDelete).toHaveBeenCalledWith(message);
    });

    it('offers delete on a peer message only when canModerate is set', () => {
        const peer = msg({ senderRole: 'customer', senderUser: 'u9' });
        const { rerender } = render(<MessageBubble message={peer} mine={false} viewerRole="support" onDelete={jest.fn()} />);
        expect(screen.queryByRole('button', { name: /delete message for everyone/i })).not.toBeInTheDocument();
        rerender(<MessageBubble message={peer} mine={false} viewerRole="support" onDelete={jest.fn()} canModerate />);
        expect(screen.getByRole('button', { name: /delete message for everyone/i })).toBeInTheDocument();
    });
});
