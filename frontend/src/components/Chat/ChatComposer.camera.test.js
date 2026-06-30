import React from 'react';
import '@testing-library/jest-dom';
import { render, screen, fireEvent } from '@testing-library/react';
import ChatComposer from './ChatComposer';

// P2-D camera gating. `isCameraSupported()` is evaluated at render, so we toggle
// navigator.mediaDevices per test (no module re-import needed).

beforeEach(() => {
    URL.createObjectURL = jest.fn(() => 'blob:preview');
    URL.revokeObjectURL = jest.fn();
});
afterEach(() => {
    try { delete navigator.mediaDevices; } catch (_) { /* ignore */ }
});

describe('ChatComposer — camera capture', () => {
    it('hides the camera button when getUserMedia is unavailable (jsdom default)', () => {
        render(<ChatComposer onSend={jest.fn()} onUpload={jest.fn()} />);
        expect(screen.queryByLabelText('Take a photo')).not.toBeInTheDocument();
    });

    it('hides the camera button when there is no onUpload (text-only composer)', () => {
        Object.defineProperty(navigator, 'mediaDevices', {
            value: { getUserMedia: jest.fn() }, configurable: true,
        });
        render(<ChatComposer onSend={jest.fn()} />);
        expect(screen.queryByLabelText('Take a photo')).not.toBeInTheDocument();
    });

    it('shows the camera button and opens the capture dialog when supported', () => {
        Object.defineProperty(navigator, 'mediaDevices', {
            value: { getUserMedia: jest.fn().mockRejectedValue(new Error('no cam in jsdom')) },
            configurable: true,
        });
        render(<ChatComposer onSend={jest.fn()} onUpload={jest.fn()} />);
        const btn = screen.getByLabelText('Take a photo');
        expect(btn).toBeInTheDocument();
        fireEvent.click(btn);
        // the capture dialog mounts (getUserMedia rejects later → inline error, never throws).
        expect(screen.getByRole('dialog')).toBeInTheDocument();
        expect(screen.getByText('Capture')).toBeInTheDocument();
    });
});
