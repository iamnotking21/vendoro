import React from 'react';
import '@testing-library/jest-dom';
import { render, screen } from '@testing-library/react';
import ConversationList from './ConversationList';

// PresenceIndicator is redux-connected; stub it so the list renders store-agnostically.
// (The accessibility ask is about the ROW's accessible-name composition, not presence.)
jest.mock('./PresenceIndicator', () => () => null);

const conv = (over = {}) => ({
    id: 'c1', customer: 'u1', unreadCount: 3, status: 'open',
    lastMessageAt: '2026-06-29T10:00:00Z', lastMessage: { body: 'where is my order' }, ...over,
});

describe('ConversationList accessibility', () => {
    it('composes the row accessible name from title, preview and the unread count', () => {
        render(<ConversationList conversations={[conv()]} activeId={null} scope="customer" />);
        const row = screen.getByRole('button', { name: /Flipkart Support/i });
        // sr-only " unread messages" is part of the computed name (icon-only badge fails 4.1.2 alone).
        expect(row).toHaveAccessibleName(/unread messages/i);
        expect(row).toHaveTextContent('3');
    });

    it('marks the open conversation row with aria-current', () => {
        render(<ConversationList conversations={[conv()]} activeId="c1" scope="customer" />);
        const row = screen.getByRole('button', { name: /Flipkart Support/i });
        expect(row).toHaveAttribute('aria-current', 'true');
    });

    it('exposes a blocked row’s state to assistive tech', () => {
        render(<ConversationList conversations={[conv({ blocked: true })]} activeId={null} scope="customer" />);
        const row = screen.getByRole('button', { name: /Flipkart Support/i });
        expect(row).toHaveAccessibleName(/blocked/i);
    });
});
