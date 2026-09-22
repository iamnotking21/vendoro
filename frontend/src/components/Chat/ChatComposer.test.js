import React from 'react';
import '@testing-library/jest-dom';
import { render, screen, fireEvent } from '@testing-library/react';
import ChatComposer from './ChatComposer';

// ChatComposer is store-agnostic (callbacks only), so these are pure render/interaction
// tests of the api §3.5 precondition UI: blocked → banner, closed → disabled, Enter sends.

describe('ChatComposer', () => {
    it('renders the blocked banner (role="status") and hides the input when blocked', () => {
        render(<ChatComposer blocked onSend={jest.fn()} />);
        expect(screen.getByRole('status')).toHaveTextContent(/blocked/i);
        expect(screen.queryByLabelText('Message')).not.toBeInTheDocument();
        expect(screen.queryByLabelText('Send message')).not.toBeInTheDocument();
    });

    it('disables sending and shows the closed hint when the conversation is closed', () => {
        render(<ChatComposer closed onSend={jest.fn()} />);
        expect(screen.getByText(/this conversation is closed/i)).toBeInTheDocument();
        expect(screen.getByLabelText('Send message')).toBeDisabled();
    });

    it('disables the send button while a send is in flight', () => {
        render(<ChatComposer sending onSend={jest.fn()} />);
        expect(screen.getByLabelText('Send message')).toBeDisabled();
    });

    it('sends the trimmed text on Enter and clears typing', () => {
        const onSend = jest.fn();
        const onTyping = jest.fn();
        render(<ChatComposer onSend={onSend} onTyping={onTyping} />);

        const input = screen.getByLabelText('Message');
        fireEvent.change(input, { target: { value: '  hi there  ' } });
        expect(onTyping).toHaveBeenLastCalledWith(true); // typing started on change

        fireEvent.keyDown(input, { key: 'Enter' });
        expect(onSend).toHaveBeenCalledWith('hi there');
        expect(onTyping).toHaveBeenLastCalledWith(false); // typing cleared on send
    });

    it('does not send an empty/whitespace-only message', () => {
        const onSend = jest.fn();
        render(<ChatComposer onSend={onSend} />);
        const input = screen.getByLabelText('Message');
        fireEvent.change(input, { target: { value: '   ' } });
        fireEvent.keyDown(input, { key: 'Enter' });
        expect(onSend).not.toHaveBeenCalled();
    });
});
