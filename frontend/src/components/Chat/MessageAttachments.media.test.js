import React from 'react';
import '@testing-library/jest-dom';
import { render, screen, fireEvent, within } from '@testing-library/react';
import MessageAttachments from './MessageAttachments';

// P2-D media: inline video player + per-message image gallery (lightbox prev/next).

const image = (id, name) => ({ id, type: 'image', url: `/api/v1/chat/attachments/${id}`, filename: name, mimeType: 'image/png', size: 1000, width: 800, height: 600 });
const video = (id, name) => ({ id, type: 'video', url: `/api/v1/chat/attachments/${id}`, filename: name, mimeType: 'video/mp4', size: 5000, width: null, height: null });
const audio = (id, name) => ({ id, type: 'audio', url: `/api/v1/chat/attachments/${id}`, filename: name, mimeType: 'audio/webm', size: 2000, width: null, height: null });

describe('MessageAttachments — video', () => {
    it('renders an inline video player at the serve url', () => {
        render(<MessageAttachments attachments={[video('v1', 'clip.mp4')]} />);
        const player = screen.getByLabelText(/video attachment clip\.mp4/i);
        expect(player.tagName).toBe('VIDEO');
        expect(player).toHaveAttribute('src', '/api/v1/chat/attachments/v1');
        expect(player).toHaveAttribute('controls');
    });
});

describe('MessageAttachments — audio (voice message)', () => {
    it('renders an inline audio player at the serve url', () => {
        render(<MessageAttachments attachments={[audio('a1', 'voice.webm')]} />);
        const player = screen.getByLabelText(/voice message voice\.webm/i);
        expect(player.tagName).toBe('AUDIO');
        expect(player).toHaveAttribute('src', '/api/v1/chat/attachments/a1');
        expect(player).toHaveAttribute('controls');
    });
});

describe('MessageAttachments — image gallery', () => {
    it('opens the lightbox at the clicked image and steps through with Next/Prev', async () => {
        render(<MessageAttachments attachments={[image('a', 'a.png'), image('b', 'b.png'), image('c', 'c.png')]} />);

        // open at the SECOND image
        fireEvent.click(screen.getByRole('button', { name: /open image b\.png full size/i }));
        const dialog = await screen.findByRole('dialog');
        expect(within(dialog).getByRole('img', { name: 'b.png' })).toBeInTheDocument();

        // Next → c.png (last → no further Next)
        fireEvent.click(within(dialog).getByRole('button', { name: /next image/i }));
        expect(within(dialog).getByRole('img', { name: 'c.png' })).toBeInTheDocument();
        expect(within(dialog).queryByRole('button', { name: /next image/i })).not.toBeInTheDocument();

        // Prev twice → back to a.png (first → no further Prev)
        fireEvent.click(within(dialog).getByRole('button', { name: /previous image/i }));
        fireEvent.click(within(dialog).getByRole('button', { name: /previous image/i }));
        expect(within(dialog).getByRole('img', { name: 'a.png' })).toBeInTheDocument();
        expect(within(dialog).queryByRole('button', { name: /previous image/i })).not.toBeInTheDocument();
    });

    it('shows no gallery arrows for a single image', async () => {
        render(<MessageAttachments attachments={[image('a', 'a.png')]} />);
        fireEvent.click(screen.getByRole('button', { name: /open image a\.png full size/i }));
        const dialog = await screen.findByRole('dialog');
        expect(within(dialog).queryByRole('button', { name: /next image/i })).not.toBeInTheDocument();
        expect(within(dialog).queryByRole('button', { name: /previous image/i })).not.toBeInTheDocument();
    });
});
