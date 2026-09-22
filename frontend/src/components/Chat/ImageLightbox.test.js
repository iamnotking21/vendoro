import React from 'react';
import '@testing-library/jest-dom';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import ImageLightbox from './ImageLightbox';

// P1-A full-size image viewer. ImageLightbox is a controlled MUI Dialog: it gets
// `open`, a serialized §P1-A.0 image `attachment`, and `onClose`. We assert the
// accessible affordances the lightbox is responsible for — it renders the image with
// a meaningful alt/name, exposes a labelled close control, and routes both the close
// button and Escape (MUI Dialog's onClose) back to the parent. The focus trap / initial
// focus / focus-return are MUI Dialog's job and are not re-tested here.

const image = (over = {}) => ({
    id: 'img1', type: 'image', url: '/api/v1/chat/attachments/img1',
    filename: 'photo.png', mimeType: 'image/png', size: 24000, width: 800, height: 600, ...over,
});

describe('ImageLightbox — closed / no-attachment guards', () => {
    it('renders nothing when there is no attachment, even if open', () => {
        const { container } = render(<ImageLightbox open attachment={null} onClose={() => {}} />);
        expect(container).toBeEmptyDOMElement();
        expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });

    it('does not mount the dialog while open is false', () => {
        render(<ImageLightbox open={false} attachment={image()} onClose={() => {}} />);
        expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
        expect(screen.queryByRole('button', { name: /close image preview/i })).not.toBeInTheDocument();
    });
});

describe('ImageLightbox — open viewer', () => {
    it('renders the image at the serve url with the filename as its alt text', () => {
        render(<ImageLightbox open attachment={image()} onClose={() => {}} />);

        expect(screen.getByRole('dialog')).toBeInTheDocument();
        const img = screen.getByRole('img', { name: 'photo.png' });
        expect(img).toHaveAttribute('src', '/api/v1/chat/attachments/img1');
    });

    it('falls back to a generic alt when the attachment has no filename', () => {
        render(<ImageLightbox open attachment={image({ filename: undefined })} onClose={() => {}} />);
        expect(screen.getByRole('img', { name: 'Image attachment' })).toBeInTheDocument();
    });

    it('exposes a labelled close control', () => {
        render(<ImageLightbox open attachment={image()} onClose={() => {}} />);
        expect(screen.getByRole('button', { name: /close image preview/i })).toBeInTheDocument();
    });
});

describe('ImageLightbox — dismissal routes to onClose', () => {
    it('calls onClose when the close control is clicked', () => {
        const onClose = jest.fn();
        render(<ImageLightbox open attachment={image()} onClose={onClose} />);

        fireEvent.click(screen.getByRole('button', { name: /close image preview/i }));
        expect(onClose).toHaveBeenCalledTimes(1);
    });

    it('calls onClose when Escape is pressed (MUI Dialog onClose)', async () => {
        const onClose = jest.fn();
        render(<ImageLightbox open attachment={image()} onClose={onClose} />);

        fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' });
        await waitFor(() => expect(onClose).toHaveBeenCalled());
    });
});
