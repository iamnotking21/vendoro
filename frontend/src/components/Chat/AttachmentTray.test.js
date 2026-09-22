import React from 'react';
import '@testing-library/jest-dom';
import { render, screen } from '@testing-library/react';
import AttachmentTray from './AttachmentTray';

// The pending-upload tray is presentational (props only). The key regression
// guard here is a11y: an in-flight upload must expose its progress non-visually
// via role="progressbar" + aria-valuenow (WCAG 1.4.1 / 4.1.2), not colour alone.

const uploadingFile = (over = {}) => ({
    tempId: 't1',
    file: { name: 'doc.pdf', type: 'application/pdf', size: 1000 },
    status: 'uploading', progress: 40, isImage: false, previewUrl: null, ...over,
});

describe('AttachmentTray — progress a11y', () => {
    it('exposes an uploading file row as a progressbar with aria-valuenow', () => {
        render(<AttachmentTray items={[uploadingFile()]} onRemove={jest.fn()} onRetry={jest.fn()} />);

        const bar = screen.getByRole('progressbar', { name: /uploading doc\.pdf/i });
        expect(bar).toHaveAttribute('aria-valuenow', '40');
        expect(bar).toHaveAttribute('aria-valuemin', '0');
        expect(bar).toHaveAttribute('aria-valuemax', '100');
    });

    it('exposes an uploading image preview as a progressbar with aria-valuenow', () => {
        render(
            <AttachmentTray
                items={[uploadingFile({ tempId: 't2', file: { name: 'p.png', type: 'image/png', size: 1000 }, isImage: true, previewUrl: 'blob:x', progress: 75 })]}
                onRemove={jest.fn()}
                onRetry={jest.fn()}
            />
        );

        const bar = screen.getByRole('progressbar', { name: /uploading p\.png/i });
        expect(bar).toHaveAttribute('aria-valuenow', '75');
    });

    it('renders nothing when there are no items and no error', () => {
        const { container } = render(<AttachmentTray items={[]} />);
        expect(container).toBeEmptyDOMElement();
    });

    it('announces a tray-level error in a status live region', () => {
        // Two role="status" nodes coexist here (the sr-only summary + the error),
        // so target the error by its text, not by the role.
        render(<AttachmentTray items={[]} error="You can attach up to 10 files per message." />);
        const err = screen.getByText(/up to 10 files per message/i);
        expect(err).toHaveAttribute('role', 'status');
    });
});
