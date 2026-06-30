import React from 'react';
import '@testing-library/jest-dom';
import { render, screen, fireEvent, act, waitFor } from '@testing-library/react';
import ChatComposer from './ChatComposer';
import { MAX_ATTACHMENTS } from './chatUtils';

// P1-A attachment behaviour for the composer. ChatComposer stays store-agnostic
// (callbacks only), so — exactly like the existing ChatComposer.test.js — these
// render WITHOUT a Provider. The attach UI only appears once an `onUpload`
// callback is supplied; `onUpload(file, onProgress)` returns a promise we drive
// to done/error to exercise the send-gating + tray states.
//
// jsdom has no object-URL impl, and the composer creates one per image preview,
// so we stub create/revoke per test and spy on revoke for the cleanup contract.

beforeEach(() => {
    URL.createObjectURL = jest.fn(() => 'blob:preview');
    URL.revokeObjectURL = jest.fn();
});

const imageFile = (name = 'photo.png') => new File(['x'], name, { type: 'image/png' });
const docFile = (name = 'doc.pdf') => new File(['x'], name, { type: 'application/pdf' });

// The picker <input type=file> is intentionally aria-hidden / unlabelled (it is
// driven by the visible "Attach a file" button), so reach it via the DOM.
const fileInput = (container) => container.querySelector('input[type="file"]');
const pick = (container, files) => fireEvent.change(fileInput(container), { target: { files } });

const sendBtn = () => screen.getByLabelText('Send message');

describe('ChatComposer — attach affordance gating', () => {
    it('hides the attach button when no onUpload is provided (the frozen text-only mode)', () => {
        const { container } = render(<ChatComposer onSend={jest.fn()} />);
        expect(screen.queryByLabelText('Attach a file')).not.toBeInTheDocument();
        expect(fileInput(container)).toBeNull();
    });

    it('renders the attach button only when onUpload is provided', () => {
        render(<ChatComposer onSend={jest.fn()} onUpload={jest.fn()} />);
        expect(screen.getByLabelText('Attach a file')).toBeInTheDocument();
    });

    it('hides the attach button when the conversation is closed', () => {
        render(<ChatComposer onSend={jest.fn()} onUpload={jest.fn()} closed />);
        expect(screen.queryByLabelText('Attach a file')).not.toBeInTheDocument();
    });
});

describe('ChatComposer — selecting files', () => {
    it('calls onUpload once per picked file and shows the tray with each file', () => {
        const onUpload = jest.fn(() => new Promise(() => {})); // stays uploading
        const { container } = render(<ChatComposer onSend={jest.fn()} onUpload={onUpload} />);

        pick(container, [imageFile('a.png'), docFile('b.pdf')]);

        expect(onUpload).toHaveBeenCalledTimes(2);
        // second arg is the per-file progress callback the tray bar listens to
        expect(typeof onUpload.mock.calls[0][1]).toBe('function');
        expect(screen.getByRole('group', { name: /attachments to send/i })).toBeInTheDocument();
        expect(screen.getByText('a.png')).toBeInTheDocument();
        expect(screen.getByText('b.pdf')).toBeInTheDocument();
    });
});

describe('ChatComposer — send gating around uploads', () => {
    it('disables send while an upload is in flight, then enables it on a done upload even with empty text', async () => {
        let resolveUpload;
        const onUpload = jest.fn(() => new Promise((res) => { resolveUpload = res; }));
        const onSend = jest.fn();
        const { container } = render(<ChatComposer onSend={onSend} onUpload={onUpload} />);

        pick(container, [imageFile('p.png')]);
        // in-flight: empty text + an uploading item ⇒ send is blocked
        expect(sendBtn()).toBeDisabled();

        const attachment = { id: 'att1', type: 'image', filename: 'p.png', url: '/api/v1/chat/attachments/att1' };
        await act(async () => { resolveUpload(attachment); });

        // done upload ⇒ send is allowed despite the empty body (api §P1-A.3 #1)
        expect(sendBtn()).not.toBeDisabled();
    });

    it('send with attachments calls onSend(body, doneAttachments) — the two-arg widened shape', async () => {
        let resolveUpload;
        const onUpload = jest.fn(() => new Promise((res) => { resolveUpload = res; }));
        const onSend = jest.fn();
        const { container } = render(<ChatComposer onSend={onSend} onUpload={onUpload} />);

        pick(container, [imageFile('p.png')]);
        const attachment = { id: 'att1', type: 'image', filename: 'p.png', url: '/api/v1/chat/attachments/att1' };
        await act(async () => { resolveUpload(attachment); });

        fireEvent.click(sendBtn());

        expect(onSend).toHaveBeenCalledWith('', [attachment]);
        expect(onSend.mock.calls[0]).toHaveLength(2);
    });

    it('text-only send keeps the FROZEN single-arg onSend(body) even when onUpload is wired', () => {
        const onSend = jest.fn();
        render(<ChatComposer onSend={onSend} onUpload={jest.fn()} />);

        const input = screen.getByLabelText('Message');
        fireEvent.change(input, { target: { value: 'hello there' } });
        fireEvent.keyDown(input, { key: 'Enter' });

        expect(onSend).toHaveBeenCalledWith('hello there');
        expect(onSend.mock.calls[0]).toHaveLength(1); // no second (attachments) arg
    });

    it('keeps send disabled while uploading even when there IS text', () => {
        const onUpload = jest.fn(() => new Promise(() => {}));
        const { container } = render(<ChatComposer onSend={jest.fn()} onUpload={onUpload} />);

        fireEvent.change(screen.getByLabelText('Message'), { target: { value: 'caption' } });
        pick(container, [imageFile('p.png')]);

        expect(sendBtn()).toBeDisabled();
    });
});

describe('ChatComposer — MAX_ATTACHMENTS cap', () => {
    it('caps the batch at MAX_ATTACHMENTS and surfaces the limit message', () => {
        const onUpload = jest.fn(() => new Promise(() => {}));
        const { container } = render(<ChatComposer onSend={jest.fn()} onUpload={onUpload} />);

        const tooMany = Array.from({ length: MAX_ATTACHMENTS + 1 }, (_, i) => docFile(`f${i}.pdf`));
        pick(container, tooMany);

        expect(onUpload).toHaveBeenCalledTimes(MAX_ATTACHMENTS); // overflow dropped
        expect(
            screen.getByText(new RegExp(`up to ${MAX_ATTACHMENTS} files per message`, 'i'))
        ).toBeInTheDocument();
    });
});

describe('ChatComposer — remove & retry tray controls', () => {
    it('removes a pending item from the tray', () => {
        const onUpload = jest.fn(() => new Promise(() => {}));
        const { container } = render(<ChatComposer onSend={jest.fn()} onUpload={onUpload} />);

        pick(container, [docFile('doc.pdf')]);
        expect(screen.getByText('doc.pdf')).toBeInTheDocument();

        fireEvent.click(screen.getByLabelText('Remove doc.pdf'));

        expect(screen.queryByText('doc.pdf')).not.toBeInTheDocument();
    });

    it('retries a failed upload — re-invokes onUpload and returns the item to uploading', async () => {
        const onUpload = jest
            .fn()
            .mockImplementationOnce(() => Promise.reject(new Error('Attachment is too large')))
            .mockImplementationOnce(() => new Promise(() => {}));
        const { container } = render(<ChatComposer onSend={jest.fn()} onUpload={onUpload} />);

        pick(container, [docFile('doc.pdf')]);

        // error state surfaces the mapped message + a retry control
        await waitFor(() => expect(screen.getByLabelText('Retry uploading doc.pdf')).toBeInTheDocument());
        expect(screen.getByText('Attachment is too large')).toBeInTheDocument();

        await act(async () => { fireEvent.click(screen.getByLabelText('Retry uploading doc.pdf')); });

        expect(onUpload).toHaveBeenCalledTimes(2);
        expect(screen.queryByText('Attachment is too large')).not.toBeInTheDocument();
    });
});

describe('ChatComposer — object URL lifecycle', () => {
    it('revokes outstanding preview URLs when the conversation changes', () => {
        const onUpload = jest.fn(() => new Promise(() => {}));
        const { container, rerender } = render(
            <ChatComposer onSend={jest.fn()} onUpload={onUpload} conversationId="c1" />
        );

        pick(container, [imageFile('p.png')]);
        expect(URL.createObjectURL).toHaveBeenCalledTimes(1);

        rerender(<ChatComposer onSend={jest.fn()} onUpload={onUpload} conversationId="c2" />);

        expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:preview');
        // tray reset on the thread switch
        expect(screen.queryByText('p.png')).not.toBeInTheDocument();
    });

    it('revokes outstanding preview URLs on unmount', () => {
        const onUpload = jest.fn(() => new Promise(() => {}));
        const { container, unmount } = render(
            <ChatComposer onSend={jest.fn()} onUpload={onUpload} conversationId="c1" />
        );

        pick(container, [imageFile('p.png')]);
        unmount();

        expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:preview');
    });
});
