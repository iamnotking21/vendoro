import axios from 'axios';
import { uploadAttachment, sendMessage, retryMessage } from './chatAction';
import {
    CHAT_MESSAGE_OPTIMISTIC,
    CHAT_SEND_SUCCESS,
    CHAT_MESSAGE_REMOVE,
} from '../constants/chatConstants';

// P1-A attachment slice of the chat thunks. Same harness as the other action
// suites (orderAction.test.js): jest.mock('axios'), a jest.fn() dispatch, and —
// for sendMessage — a getState stub for optimistic sender attribution.
jest.mock('axios');

beforeEach(() => jest.clearAllMocks());

const file = (name = 'p.png', type = 'image/png') => new File(['x'], name, { type });

describe('uploadAttachment — endpoint + multipart contract', () => {
    it('POSTs multipart with field name "file" to the customer endpoint and returns the serialized attachment', async () => {
        const attachment = { id: 'att1', type: 'image', url: '/api/v1/chat/attachments/att1' };
        axios.post.mockResolvedValue({ data: { attachment } });

        const result = await uploadAttachment('customer', file('invoice.png'))();

        expect(axios.post).toHaveBeenCalledTimes(1);
        const [url, form, config] = axios.post.mock.calls[0];
        expect(url).toBe('/api/v1/chat/attachments');
        expect(form).toBeInstanceOf(FormData);
        // FROZEN multipart field name `file`, carrying the picked file.
        expect(form.get('file')).toBeTruthy();
        expect(form.get('file').name).toBe('invoice.png');
        expect(config.headers).toEqual({ 'Content-Type': 'multipart/form-data' });
        expect(result).toBe(attachment);
    });

    it('POSTs to the admin endpoint for scope "admin"', async () => {
        axios.post.mockResolvedValue({ data: { attachment: { id: 'a' } } });

        await uploadAttachment('admin', file())();

        expect(axios.post.mock.calls[0][0]).toBe('/api/v1/admin/chat/attachments');
    });

    it('wires axios onUploadProgress to the onProgress callback as a percentage', async () => {
        axios.post.mockResolvedValue({ data: { attachment: { id: 'a' } } });
        const onProgress = jest.fn();

        await uploadAttachment('customer', file(), onProgress)();

        const { onUploadProgress } = axios.post.mock.calls[0][2];
        onUploadProgress({ loaded: 25, total: 100 });
        expect(onProgress).toHaveBeenLastCalledWith(25);

        onUploadProgress({ loaded: 9, total: 0 }); // unknown total ⇒ 0%, never NaN
        expect(onProgress).toHaveBeenLastCalledWith(0);
    });

    it('does not throw when onUploadProgress fires without an onProgress callback', async () => {
        axios.post.mockResolvedValue({ data: { attachment: { id: 'a' } } });
        await uploadAttachment('customer', file())(); // no onProgress
        const { onUploadProgress } = axios.post.mock.calls[0][2];
        expect(() => onUploadProgress({ loaded: 5, total: 10 })).not.toThrow();
    });
});

describe('uploadAttachment — error mapping', () => {
    const rejectWith = (status, message) =>
        axios.post.mockRejectedValue({ response: { status, data: message ? { message } : {} } });

    it.each([
        [413, 'Attachment is too large'],
        [415, 'This file type is not allowed'],
        [429, 'You are uploading too fast, please slow down.'],
        [400, 'Please attach a file'],
    ])('maps a %i response to a friendly message', async (status, expected) => {
        rejectWith(status);
        await expect(uploadAttachment('customer', file())()).rejects.toThrow(expected);
    });

    it('prefers the server envelope message when present', async () => {
        rejectWith(415, 'PNG, JPG, PDF and a few others only');
        await expect(uploadAttachment('customer', file())()).rejects.toThrow('PNG, JPG, PDF and a few others only');
    });

    it('falls back to a generic message for an unmapped status and carries .status', async () => {
        rejectWith(500);
        const err = await uploadAttachment('customer', file())().catch((e) => e);
        expect(err.message).toBe('Upload failed. Please try again.');
        expect(err.status).toBe(500);
    });
});

describe('sendMessage — attachment body shape + optimistic row', () => {
    const getState = () => ({ user: { user: { _id: 'u1' } } });
    const optimisticOf = (dispatch) =>
        dispatch.mock.calls.find((c) => c[0].type === CHAT_MESSAGE_OPTIMISTIC)[0].payload.message;

    it('text-only send POSTs { body } with NO attachments key (frozen shape)', async () => {
        axios.post.mockResolvedValue({ data: { message: { id: 'm1' } } });
        const dispatch = jest.fn();

        await sendMessage('conv1', 'hi', 'customer')(dispatch, getState);

        expect(axios.post).toHaveBeenCalledWith(
            '/api/v1/chat/conversations/conv1/messages',
            { body: 'hi' }
        );
    });

    it('attachment send POSTs { body, attachments:[ids] } and allows an empty body', async () => {
        axios.post.mockResolvedValue({ data: { message: { id: 'm1' } } });
        const dispatch = jest.fn();
        const atts = [
            { id: 'att1', type: 'image' },
            { id: 'att2', type: 'image' },
        ];

        await sendMessage('conv1', '', 'customer', atts)(dispatch, getState);

        expect(axios.post).toHaveBeenCalledWith(
            '/api/v1/chat/conversations/conv1/messages',
            { body: '', attachments: ['att1', 'att2'] }
        );
    });

    it('embeds the attachment objects in the optimistic row and derives type all-image ⇒ "image"', async () => {
        axios.post.mockResolvedValue({ data: { message: { id: 'm1' } } });
        const dispatch = jest.fn();
        const atts = [{ id: 'att1', type: 'image' }];

        await sendMessage('conv1', '', 'customer', atts)(dispatch, getState);

        const optimistic = optimisticOf(dispatch);
        expect(optimistic.type).toBe('image');
        expect(optimistic.attachments).toEqual(atts);
        expect(optimistic.pending).toBe(true);
    });

    it('derives type "file" when any attachment is a non-image', async () => {
        axios.post.mockResolvedValue({ data: { message: { id: 'm1' } } });
        const dispatch = jest.fn();
        const atts = [
            { id: 'att1', type: 'image' },
            { id: 'att2', type: 'file' },
        ];

        await sendMessage('conv1', 'see files', 'customer', atts)(dispatch, getState);

        expect(optimisticOf(dispatch).type).toBe('file');
    });

    it('reconciles to the real message on 201 (CHAT_SEND_SUCCESS) with the tempId', async () => {
        const real = { id: 'real-1' };
        axios.post.mockResolvedValue({ data: { message: real } });
        const dispatch = jest.fn();

        await sendMessage('conv1', '', 'customer', [{ id: 'att1', type: 'image' }])(dispatch, getState);

        const success = dispatch.mock.calls.find((c) => c[0].type === CHAT_SEND_SUCCESS)[0].payload;
        expect(success.message).toBe(real);
        expect(success.tempId).toMatch(/^temp-/);
    });

    it('attributes the optimistic sender as null for the admin (shared-Support) scope', async () => {
        axios.post.mockResolvedValue({ data: { message: { id: 'm1' } } });
        const dispatch = jest.fn();

        await sendMessage('conv1', 'hi', 'admin')(dispatch, getState);

        const optimistic = optimisticOf(dispatch);
        expect(optimistic.senderRole).toBe('support');
        expect(optimistic.senderUser).toBeNull();
        expect(axios.post.mock.calls[0][0]).toBe('/api/v1/admin/chat/conversations/conv1/messages');
    });
});

describe('retryMessage — drop the failed row then resend', () => {
    it('dispatches CHAT_MESSAGE_REMOVE first, then dispatches the sendMessage thunk', () => {
        const dispatch = jest.fn();

        retryMessage('conv1', 'temp-9', '', 'customer', [{ id: 'att1', type: 'image' }])(dispatch);

        expect(dispatch).toHaveBeenNthCalledWith(1, {
            type: CHAT_MESSAGE_REMOVE,
            payload: { conversationId: 'conv1', messageId: 'temp-9' },
        });
        expect(typeof dispatch.mock.calls[1][0]).toBe('function'); // the re-send thunk
    });
});
