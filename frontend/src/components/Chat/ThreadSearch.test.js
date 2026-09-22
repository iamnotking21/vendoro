import React from 'react';
import '@testing-library/jest-dom';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import ThreadSearch from './ThreadSearch';

// P2-A in-thread search. Callback-only: onSearch(term) resolves the matching messages.
// The query is debounced ~300ms, so assertions await the result via waitFor.

const result = (id, body, senderRole = 'support') => ({ id, body, senderRole, createdAt: '2026-06-30T10:00:00.000Z' });

describe('ThreadSearch', () => {
    it('opens the search input when the search button is clicked', () => {
        render(<ThreadSearch onSearch={jest.fn().mockResolvedValue([])} />);
        // before opening: the trigger is a button (no text input yet)
        expect(screen.queryByPlaceholderText('Search messages')).not.toBeInTheDocument();
        fireEvent.click(screen.getByRole('button', { name: /search messages/i }));
        expect(screen.getByPlaceholderText('Search messages')).toBeInTheDocument();
    });

    it('debounces the query, calls onSearch, and renders the matches', async () => {
        const onSearch = jest.fn().mockResolvedValue([result('m1', 'your refund is processed'), result('m2', 'refund pending')]);
        render(<ThreadSearch onSearch={onSearch} peerLabel="Support" viewerRole="customer" />);
        fireEvent.click(screen.getByRole('button', { name: /search messages/i }));

        fireEvent.change(screen.getByPlaceholderText('Search messages'), { target: { value: 'refund' } });

        await waitFor(() => expect(onSearch).toHaveBeenCalledWith('refund'));
        expect(await screen.findByText('your refund is processed')).toBeInTheDocument();
        expect(screen.getByText('refund pending')).toBeInTheDocument();
    });

    it('shows a no-match message when there are no results', async () => {
        const onSearch = jest.fn().mockResolvedValue([]);
        render(<ThreadSearch onSearch={onSearch} />);
        fireEvent.click(screen.getByRole('button', { name: /search messages/i }));
        fireEvent.change(screen.getByPlaceholderText('Search messages'), { target: { value: 'zzz' } });
        expect(await screen.findByText(/no matching messages/i)).toBeInTheDocument();
    });

    it('does not call onSearch for an empty/whitespace query', async () => {
        const onSearch = jest.fn().mockResolvedValue([]);
        render(<ThreadSearch onSearch={onSearch} />);
        fireEvent.click(screen.getByRole('button', { name: /search messages/i }));
        fireEvent.change(screen.getByPlaceholderText('Search messages'), { target: { value: '   ' } });
        // give the debounce window a chance to (not) fire
        await new Promise((r) => setTimeout(r, 350));
        expect(onSearch).not.toHaveBeenCalled();
    });

    it('closes back to the icon button', () => {
        render(<ThreadSearch onSearch={jest.fn().mockResolvedValue([])} />);
        fireEvent.click(screen.getByRole('button', { name: /search messages/i }));
        fireEvent.click(screen.getByRole('button', { name: /close search/i }));
        // the input is gone; the trigger button is back
        expect(screen.queryByPlaceholderText('Search messages')).not.toBeInTheDocument();
        expect(screen.getByRole('button', { name: /search messages/i })).toBeInTheDocument();
    });
});
