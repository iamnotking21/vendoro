import React from 'react';
import '@testing-library/jest-dom';
import { render, screen, fireEvent } from '@testing-library/react';
import ChatComposer from './ChatComposer';

// P1-E emoji picker. Callback-only render (no Provider). The picker toggles a popover and
// inserts the chosen glyph into the draft; a closed conversation hides it.

const input = () => screen.getByLabelText('Message');
const openPicker = () => fireEvent.click(screen.getByRole('button', { name: /add emoji/i }));

describe('ChatComposer — emoji picker', () => {
    it('toggles the emoji popover open and closed', () => {
        render(<ChatComposer onSend={jest.fn()} />);
        expect(screen.queryByRole('menu', { name: /emoji/i })).not.toBeInTheDocument();
        openPicker();
        expect(screen.getByRole('menu', { name: /emoji/i })).toBeInTheDocument();
    });

    it('inserts the chosen emoji into the draft text', () => {
        render(<ChatComposer onSend={jest.fn()} />);
        fireEvent.change(input(), { target: { value: 'hi' } });
        openPicker();
        fireEvent.click(screen.getByRole('menuitem', { name: /insert 👍 emoji/i }));
        expect(input()).toHaveValue('hi👍');
    });

    it('includes the inserted emoji in the sent body', () => {
        const onSend = jest.fn();
        render(<ChatComposer onSend={onSend} />);
        openPicker();
        fireEvent.click(screen.getByRole('menuitem', { name: /insert 🎉 emoji/i }));
        fireEvent.keyDown(input(), { key: 'Enter' });
        expect(onSend).toHaveBeenCalledWith('🎉');
    });

    it('closes the popover on Escape (without sending)', () => {
        const onSend = jest.fn();
        render(<ChatComposer onSend={onSend} />);
        openPicker();
        fireEvent.keyDown(input(), { key: 'Escape' });
        expect(screen.queryByRole('menu', { name: /emoji/i })).not.toBeInTheDocument();
        expect(onSend).not.toHaveBeenCalled();
    });

    it('hides the emoji button on a closed conversation', () => {
        render(<ChatComposer onSend={jest.fn()} closed />);
        expect(screen.queryByRole('button', { name: /add emoji/i })).not.toBeInTheDocument();
    });
});
