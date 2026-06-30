import React from 'react';
import '@testing-library/jest-dom';
import { render, screen, fireEvent } from '@testing-library/react';
import VoiceRecorder from './VoiceRecorder';

// P3 voice recorder. Self-gates on MediaRecorder + getUserMedia. We stub both to exercise
// the record → stop → File capture flow in jsdom.

const fakeStream = () => ({ getTracks: () => [{ stop: jest.fn() }] });

class FakeRecorder {
    constructor(stream, opts) {
        this.stream = stream;
        this.mimeType = (opts && opts.mimeType) || 'audio/webm';
        this.state = 'inactive';
        this.ondataavailable = null;
        this.onstop = null;
    }
    start() { this.state = 'recording'; }
    stop() {
        this.state = 'inactive';
        // emit one chunk, then fire stop — mirrors the real MediaRecorder ordering.
        if (this.ondataavailable) this.ondataavailable({ data: new Blob(['audiobytes'], { type: this.mimeType }) });
        if (this.onstop) this.onstop();
    }
}
FakeRecorder.isTypeSupported = () => true;

const enableMedia = () => {
    Object.defineProperty(navigator, 'mediaDevices', {
        value: { getUserMedia: jest.fn().mockResolvedValue(fakeStream()) },
        configurable: true,
    });
    window.MediaRecorder = FakeRecorder;
};

afterEach(() => {
    try { delete navigator.mediaDevices; } catch (_) { /* ignore */ }
    delete window.MediaRecorder;
});

describe('VoiceRecorder', () => {
    it('renders nothing when MediaRecorder is unavailable (jsdom default)', () => {
        const { container } = render(<VoiceRecorder onCapture={jest.fn()} />);
        expect(container).toBeEmptyDOMElement();
    });

    it('records and hands a voice File to onCapture on stop', async () => {
        enableMedia();
        const onCapture = jest.fn();
        render(<VoiceRecorder onCapture={onCapture} />);

        fireEvent.click(screen.getByRole('button', { name: /record a voice message/i }));
        // getUserMedia resolves async → the recording controls appear
        const stop = await screen.findByRole('button', { name: /stop and attach voice message/i });
        expect(screen.getByRole('button', { name: /cancel recording/i })).toBeInTheDocument();

        fireEvent.click(stop);
        expect(onCapture).toHaveBeenCalledTimes(1);
        const file = onCapture.mock.calls[0][0];
        expect(file).toBeInstanceOf(File);
        expect(file.type).toBe('audio/webm');
        expect(file.name).toMatch(/^voice-.*\.webm$/);
    });

    it('discards the recording on cancel (no onCapture)', async () => {
        enableMedia();
        const onCapture = jest.fn();
        render(<VoiceRecorder onCapture={onCapture} />);
        fireEvent.click(screen.getByRole('button', { name: /record a voice message/i }));
        const cancel = await screen.findByRole('button', { name: /cancel recording/i });
        fireEvent.click(cancel);
        expect(onCapture).not.toHaveBeenCalled();
        // back to the idle mic button
        expect(screen.getByRole('button', { name: /record a voice message/i })).toBeInTheDocument();
    });
});
