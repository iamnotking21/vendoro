import React from 'react';
import '@testing-library/jest-dom';
import { render, screen, fireEvent } from '@testing-library/react';
import ForwardDialog from './ForwardDialog';

// P2-C forward picker (callback-only). Lists candidate conversations; choosing one fires
// onForward(id) and closes.

const conv = (id, subject) => ({ id, customer: 'u1', subject, status: 'open', lastMessageAt: '2026-06-30T10:00:00Z', lastMessage: { body: `hi from ${id}` } });

describe('ForwardDialog', () => {
    it('lists candidate conversations and forwards to the chosen one', () => {
        const onForward = jest.fn();
        const onClose = jest.fn();
        render(<ForwardDialog open conversations={[conv('c2', 'Order #2'), conv('c3', 'Order #3')]} onForward={onForward} onClose={onClose} />);

        expect(screen.getByText('Order #2')).toBeInTheDocument();
        fireEvent.click(screen.getByText('Order #3'));
        expect(onForward).toHaveBeenCalledWith('c3');
        expect(onClose).toHaveBeenCalled();
    });

    it('shows an empty state when there are no candidates', () => {
        render(<ForwardDialog open conversations={[]} onForward={jest.fn()} onClose={jest.fn()} />);
        expect(screen.getByText(/no other conversations to forward to/i)).toBeInTheDocument();
    });
});
