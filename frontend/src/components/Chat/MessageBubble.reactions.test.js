import React from 'react';
import '@testing-library/jest-dom';
import { render, screen, fireEvent } from '@testing-library/react';
import MessageBubble from './MessageBubble';

// P2 reactions rendering. Prop-only (no Redux). The bubble aggregates message.reactions[]
// into chips, exposes a quick-react picker, and raises onReact(message, emoji).

const msg = (over = {}) => ({
    id: 'm1', conversation: 'c1', senderRole: 'support', senderUser: null,
    type: 'text', body: 'hello', status: 'sent', createdAt: '2026-06-30T10:00:00.000Z',
    attachments: [], replyPreview: null, reactions: [], ...over,
});

describe('MessageBubble — reaction chips', () => {
    it('aggregates reactions into per-emoji chips with counts', () => {
        const message = msg({
            reactions: [
                { role: 'customer', user: 'u1', emoji: '👍' },
                { role: 'support', user: null, emoji: '👍' },
                { role: 'support', user: null, emoji: '❤️' },
            ],
        });
        render(<MessageBubble message={message} mine viewerRole="support" peerLabel="Customer" onReact={jest.fn()} />);
        // 👍 has 2, ❤️ has 1
        expect(screen.getByRole('button', { name: /👍 2/ })).toBeInTheDocument();
        expect(screen.getByRole('button', { name: /❤️ 1/ })).toBeInTheDocument();
    });

    it('marks the viewer’s own reaction chip as pressed', () => {
        const message = msg({ reactions: [{ role: 'customer', user: 'u1', emoji: '👍' }] });
        render(<MessageBubble message={message} mine={false} viewerRole="customer" peerLabel="Support" onReact={jest.fn()} />);
        expect(screen.getByRole('button', { name: /👍 1, your reaction/ })).toHaveAttribute('aria-pressed', 'true');
    });

    it('clicking a chip toggles that emoji via onReact', () => {
        const onReact = jest.fn();
        const message = msg({ reactions: [{ role: 'support', user: null, emoji: '👍' }] });
        render(<MessageBubble message={message} mine viewerRole="support" peerLabel="Customer" onReact={onReact} />);
        fireEvent.click(screen.getByRole('button', { name: /👍 1/ }));
        expect(onReact).toHaveBeenCalledWith(message, '👍');
    });
});

describe('MessageBubble — quick-react picker', () => {
    it('opens the picker and raises onReact for the chosen emoji', () => {
        const onReact = jest.fn();
        const message = msg();
        render(<MessageBubble message={message} mine={false} viewerRole="customer" peerLabel="Support" onReact={onReact} />);

        fireEvent.click(screen.getByRole('button', { name: /add reaction/i }));
        expect(screen.getByRole('menu', { name: /react/i })).toBeInTheDocument();
        fireEvent.click(screen.getByRole('menuitem', { name: 'React 😂' }));
        expect(onReact).toHaveBeenCalledWith(message, '😂');
    });

    it('offers no react affordance on a pending or failed row, or without onReact', () => {
        const { rerender } = render(<MessageBubble message={msg({ pending: true })} mine viewerRole="customer" onReact={jest.fn()} />);
        expect(screen.queryByRole('button', { name: /add reaction/i })).not.toBeInTheDocument();
        rerender(<MessageBubble message={msg({ failed: true })} mine viewerRole="customer" onReact={jest.fn()} />);
        expect(screen.queryByRole('button', { name: /add reaction/i })).not.toBeInTheDocument();
        rerender(<MessageBubble message={msg()} mine viewerRole="customer" />);
        expect(screen.queryByRole('button', { name: /add reaction/i })).not.toBeInTheDocument();
    });
});
