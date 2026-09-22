import React from 'react';
import '@testing-library/jest-dom';
import { render, screen, fireEvent } from '@testing-library/react';
import ChatComposer from './ChatComposer';

// P1-C reply banner. ChatComposer stays callback-only (no Provider). When `replyingTo`
// is set it shows a dismissable banner; the surface owns the target and injects `replyTo`
// into the send, so the composer only renders the banner + routes cancel back.

const replyTarget = (over = {}) => ({
    id: 'm1', senderRole: 'support', type: 'text', body: 'Did you get the refund?', ...over,
});

describe('ChatComposer — quote-reply banner', () => {
    it('renders no banner when replyingTo is null', () => {
        render(<ChatComposer onSend={jest.fn()} />);
        expect(screen.queryByText(/replying to/i)).not.toBeInTheDocument();
        expect(screen.queryByRole('button', { name: /cancel reply/i })).not.toBeInTheDocument();
    });

    it('shows the banner with the author label and a snippet of the quoted message', () => {
        render(
            <ChatComposer onSend={jest.fn()} replyingTo={replyTarget()} replyAuthorLabel="Support" onCancelReply={jest.fn()} />,
        );
        expect(screen.getByText(/replying to support/i)).toBeInTheDocument();
        expect(screen.getByText('Did you get the refund?')).toBeInTheDocument();
    });

    it('shows a kind label for an attachment-only quoted target', () => {
        render(
            <ChatComposer onSend={jest.fn()} replyingTo={replyTarget({ type: 'file', body: '' })} onCancelReply={jest.fn()} />,
        );
        expect(screen.getByText('📎 Attachment')).toBeInTheDocument();
    });

    it('calls onCancelReply when the close control is clicked', () => {
        const onCancelReply = jest.fn();
        render(<ChatComposer onSend={jest.fn()} replyingTo={replyTarget()} onCancelReply={onCancelReply} />);
        fireEvent.click(screen.getByRole('button', { name: /cancel reply/i }));
        expect(onCancelReply).toHaveBeenCalledTimes(1);
    });

    it('cancels the reply on Escape in the message input (without sending)', () => {
        const onCancelReply = jest.fn();
        const onSend = jest.fn();
        render(<ChatComposer onSend={onSend} replyingTo={replyTarget()} onCancelReply={onCancelReply} />);

        fireEvent.keyDown(screen.getByLabelText('Message'), { key: 'Escape' });
        expect(onCancelReply).toHaveBeenCalledTimes(1);
        expect(onSend).not.toHaveBeenCalled();
    });

    it('still sends on Enter while a reply is active (banner does not block send)', () => {
        const onSend = jest.fn();
        render(<ChatComposer onSend={onSend} replyingTo={replyTarget()} onCancelReply={jest.fn()} />);

        const input = screen.getByLabelText('Message');
        fireEvent.change(input, { target: { value: 'yes thanks' } });
        fireEvent.keyDown(input, { key: 'Enter' });
        expect(onSend).toHaveBeenCalledWith('yes thanks');
    });
});
