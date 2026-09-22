import React from 'react';
import '@testing-library/jest-dom';
import { render, screen, fireEvent, within } from '@testing-library/react';
import ConversationList from './ConversationList';

// P1-D per-row management menu. PresenceIndicator is redux-connected — stub it (same as
// ConversationList.test.js) so the list renders store-agnostically.
jest.mock('./PresenceIndicator', () => () => null);

const conv = (over = {}) => ({
    id: 'c1', customer: 'u1', unreadCount: 0, status: 'open',
    lastMessageAt: '2026-06-29T10:00:00Z', lastMessage: { body: 'hi' },
    pinned: false, archived: false, muted: false, ...over,
});

const openMenu = () => fireEvent.click(screen.getByRole('button', { name: /options for/i }));

describe('ConversationList — P1-D management menu', () => {
    it('renders no kebab when onConversationAction is absent', () => {
        render(<ConversationList conversations={[conv()]} activeId={null} scope="customer" />);
        expect(screen.queryByRole('button', { name: /options for/i })).not.toBeInTheDocument();
    });

    it('opens a menu with Pin / Mute / Archive / Delete', () => {
        render(<ConversationList conversations={[conv()]} activeId={null} scope="customer" onConversationAction={jest.fn()} />);
        openMenu();
        const menu = screen.getByRole('menu');
        expect(within(menu).getByText('Pin')).toBeInTheDocument();
        expect(within(menu).getByText('Mute')).toBeInTheDocument();
        expect(within(menu).getByText('Archive')).toBeInTheDocument();
        expect(within(menu).getByText(/delete for me/i)).toBeInTheDocument();
    });

    it('raises (id, "pin") when Pin is chosen', () => {
        const onAction = jest.fn();
        render(<ConversationList conversations={[conv()]} activeId={null} scope="customer" onConversationAction={onAction} />);
        openMenu();
        fireEvent.click(screen.getByText('Pin'));
        expect(onAction).toHaveBeenCalledWith('c1', 'pin');
    });

    it('shows Unpin / Unmute for an already pinned + muted row and raises the inverse actions', () => {
        const onAction = jest.fn();
        render(<ConversationList conversations={[conv({ pinned: true, muted: true })]} activeId={null} scope="customer" onConversationAction={onAction} />);
        openMenu();
        expect(screen.getByText('Unpin')).toBeInTheDocument();
        fireEvent.click(screen.getByText('Unmute'));
        expect(onAction).toHaveBeenCalledWith('c1', 'unmute');
    });

    it('raises (id, "delete") from Delete for me', () => {
        const onAction = jest.fn();
        render(<ConversationList conversations={[conv()]} activeId={null} scope="customer" onConversationAction={onAction} />);
        openMenu();
        fireEvent.click(screen.getByText(/delete for me/i));
        expect(onAction).toHaveBeenCalledWith('c1', 'delete');
    });

    it('limits the menu to the provided actions (admin inbox: pin + archive only)', () => {
        render(<ConversationList conversations={[conv()]} activeId={null} scope="admin" onConversationAction={jest.fn()} actions={['pin', 'archive']} />);
        openMenu();
        const menu = screen.getByRole('menu');
        expect(within(menu).getByText('Pin')).toBeInTheDocument();
        expect(within(menu).getByText('Archive')).toBeInTheDocument();
        expect(within(menu).queryByText('Mute')).not.toBeInTheDocument();
        expect(within(menu).queryByText(/delete for me/i)).not.toBeInTheDocument();
    });

    it('shows Unarchive and raises (id, "unarchive") for an archived row', () => {
        const onAction = jest.fn();
        render(<ConversationList conversations={[conv({ archived: true })]} activeId={null} scope="admin" onConversationAction={onAction} actions={['pin', 'archive']} />);
        openMenu();
        fireEvent.click(screen.getByText('Unarchive'));
        expect(onAction).toHaveBeenCalledWith('c1', 'unarchive');
    });

    it('renders pinned and muted indicators on the row', () => {
        render(<ConversationList conversations={[conv({ pinned: true, muted: true })]} activeId={null} scope="customer" onConversationAction={jest.fn()} />);
        expect(screen.getByText('Pinned')).toBeInTheDocument(); // sr-only label
        expect(screen.getByText('Muted')).toBeInTheDocument();
    });
});
