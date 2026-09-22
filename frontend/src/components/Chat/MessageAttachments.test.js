import React from 'react';
import '@testing-library/jest-dom';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import MessageAttachments from './MessageAttachments';
import MessageBubble from './MessageBubble';

// P1-A sent-attachment rendering. These are prop-only (no Redux, no Provider) —
// MessageAttachments / MessageBubble / ImageLightbox(MUI Dialog) take serialized
// §P1-A.0 attachment objects. We assert the accessible affordances (image opens a
// lightbox; file is a download link) and that the bubble structure stays correct
// for the attachment-only (empty-body) case.

const image = (over = {}) => ({
    id: 'img1', type: 'image', url: '/api/v1/chat/attachments/img1',
    filename: 'photo.png', mimeType: 'image/png', size: 24000, width: 800, height: 600, ...over,
});
const doc = (over = {}) => ({
    id: 'doc1', type: 'file', url: '/api/v1/chat/attachments/doc1',
    filename: 'report.pdf', mimeType: 'application/pdf', size: 24000, ...over,
});

// The lightbox's labelled close control only exists while it is open, so it is a
// reliable open/closed signal independent of MUI Dialog name plumbing.
const lightboxOpen = () => screen.queryByRole('button', { name: /close image preview/i });

describe('MessageAttachments — image thumbnail + lightbox', () => {
    it('renders a thumbnail button named "Open image <filename> full size" that opens the lightbox', async () => {
        render(<MessageAttachments attachments={[image()]} />);

        const thumb = screen.getByRole('button', { name: /open image photo\.png full size/i });
        expect(thumb).toBeInTheDocument();
        expect(lightboxOpen()).not.toBeInTheDocument();

        fireEvent.click(thumb);

        expect(await screen.findByRole('dialog')).toBeInTheDocument();
        expect(lightboxOpen()).toBeInTheDocument();
    });

    it('closes the lightbox on Escape and on the close control', async () => {
        render(<MessageAttachments attachments={[image()]} />);
        const openThumb = () => fireEvent.click(screen.getByRole('button', { name: /open image photo\.png full size/i }));

        openThumb();
        const dialog = await screen.findByRole('dialog');
        fireEvent.keyDown(dialog, { key: 'Escape' });
        await waitFor(() => expect(lightboxOpen()).not.toBeInTheDocument());

        // reopen, then close via the labelled control
        openThumb();
        await screen.findByRole('dialog');
        fireEvent.click(screen.getByRole('button', { name: /close image preview/i }));
        await waitFor(() => expect(lightboxOpen()).not.toBeInTheDocument());
    });
});

describe('MessageAttachments — file download link', () => {
    it('renders a download link with href = att.url and an accessible name carrying filename + size', () => {
        render(<MessageAttachments attachments={[doc()]} />);

        const link = screen.getByRole('link', { name: /download report\.pdf/i });
        expect(link).toHaveAttribute('href', '/api/v1/chat/attachments/doc1');
        // Label-in-Name: human filename, type word and the human size all present.
        expect(link).toHaveAccessibleName(/report\.pdf/);
        expect(link).toHaveAccessibleName(/PDF document/);
        expect(link).toHaveAccessibleName(/23 KB/); // fmtBytes(24000)
    });

    it('renders nothing for an empty attachments array', () => {
        const { container } = render(<MessageAttachments attachments={[]} />);
        expect(container).toBeEmptyDOMElement();
    });
});

describe('MessageBubble — attachment-only message', () => {
    it('omits the empty text bubble but keeps the attachment and the meta row', () => {
        const message = {
            id: 'm1', type: 'image', body: '', senderRole: 'support',
            status: 'sent', createdAt: '2026-06-29T10:00:00.000Z', attachments: [image()],
        };
        const { container } = render(<MessageBubble message={message} mine={false} peerLabel="Support" />);

        // attachment present...
        expect(screen.getByRole('button', { name: /open image photo\.png full size/i })).toBeInTheDocument();
        // ...meta row preserved (sender label)...
        expect(screen.getByText('Support')).toBeInTheDocument();
        // ...and NO colored text bubble element is emitted for the empty body
        // (the bubble uses rounded-2xl; the thumbnail uses rounded-xl).
        expect(container.querySelector('.rounded-2xl')).toBeNull();
    });

    it('still renders the text bubble when the attachment message has a caption', () => {
        const message = {
            id: 'm2', type: 'image', body: 'here you go', senderRole: 'support',
            status: 'sent', createdAt: '2026-06-29T10:00:00.000Z', attachments: [image()],
        };
        const { container } = render(<MessageBubble message={message} mine={false} peerLabel="Support" />);

        expect(screen.getByText('here you go')).toBeInTheDocument();
        expect(container.querySelector('.rounded-2xl')).not.toBeNull();
    });
});
