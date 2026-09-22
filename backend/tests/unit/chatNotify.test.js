// F9 P1-B — offline-notify gating (unit). Mocks the mailer, presence tracker and User model
// so we assert ONLY the decision logic (who gets emailed, and when it is suppressed).

jest.mock('../../utils/sendEmail', () => jest.fn().mockResolvedValue(undefined));
jest.mock('../../realtime/presenceTracker', () => ({
    isOnline: jest.fn(),
    isSupportOnline: jest.fn(),
}));
jest.mock('../../models/userModel', () => ({ findById: jest.fn() }));

const sendEmail = require('../../utils/sendEmail');
const presence = require('../../realtime/presenceTracker');
const User = require('../../models/userModel');
const { notifyOnNewMessage } = require('../../utils/chatNotify');

const mockUser = (over = {}) => ({
    select: jest.fn().mockResolvedValue({ name: 'Aarav', email: 'aarav@flipkart.test', ...over }),
});

const conversation = (over = {}) => ({
    customer: 'cust1',
    participants: [
        { role: 'customer', notificationsMuted: false },
        { role: 'support' },
    ],
    ...over,
});

const supportMsg = (over = {}) => ({ senderRole: 'support', type: 'text', body: 'Your refund is processed', ...over });
const customerMsg = (over = {}) => ({ senderRole: 'customer', type: 'text', body: 'thanks', ...over });

beforeEach(() => {
    jest.clearAllMocks();
    process.env.CHAT_NOTIFY_TEMPLATE_ID = 'd-template-123';
    delete process.env.CHAT_SUPPORT_NOTIFY_EMAIL;
    presence.isOnline.mockReturnValue(false);
    presence.isSupportOnline.mockReturnValue(false);
    User.findById.mockReturnValue(mockUser());
});

describe('notifyOnNewMessage — support → customer', () => {
    it('emails the customer when they are OFFLINE and not muted', async () => {
        await notifyOnNewMessage(conversation(), supportMsg());
        expect(sendEmail).toHaveBeenCalledTimes(1);
        const arg = sendEmail.mock.calls[0][0];
        expect(arg.email).toBe('aarav@flipkart.test');
        expect(arg.templateId).toBe('d-template-123');
        expect(arg.data.preview).toBe('Your refund is processed');
    });

    it('does NOT email when the customer is ONLINE (they get it live)', async () => {
        presence.isOnline.mockReturnValue(true);
        await notifyOnNewMessage(conversation(), supportMsg());
        expect(sendEmail).not.toHaveBeenCalled();
    });

    it('does NOT email when the customer muted the conversation (P1-D)', async () => {
        const conv = conversation({
            participants: [{ role: 'customer', notificationsMuted: true }, { role: 'support' }],
        });
        await notifyOnNewMessage(conv, supportMsg());
        expect(sendEmail).not.toHaveBeenCalled();
    });

    it('does NOT email when no SendGrid template is configured', async () => {
        delete process.env.CHAT_NOTIFY_TEMPLATE_ID;
        await notifyOnNewMessage(conversation(), supportMsg());
        expect(sendEmail).not.toHaveBeenCalled();
    });

    it('uses a kind label as the preview for an attachment-only message', async () => {
        await notifyOnNewMessage(conversation(), supportMsg({ body: '', type: 'image' }));
        expect(sendEmail.mock.calls[0][0].data.preview).toBe('📷 Photo');
    });

    it('never throws when the mailer fails (best-effort)', async () => {
        sendEmail.mockRejectedValueOnce(new Error('sendgrid down'));
        await expect(notifyOnNewMessage(conversation(), supportMsg())).resolves.toBeUndefined();
    });
});

describe('notifyOnNewMessage — customer → support', () => {
    it('emails the configured support distribution when no agent is online', async () => {
        process.env.CHAT_SUPPORT_NOTIFY_EMAIL = 'support-team@flipkart.test';
        await notifyOnNewMessage(conversation(), customerMsg());
        expect(sendEmail).toHaveBeenCalledTimes(1);
        expect(sendEmail.mock.calls[0][0].email).toBe('support-team@flipkart.test');
    });

    it('does NOT email support when no distribution address is configured', async () => {
        await notifyOnNewMessage(conversation(), customerMsg());
        expect(sendEmail).not.toHaveBeenCalled();
    });

    it('does NOT email support when an agent is online', async () => {
        process.env.CHAT_SUPPORT_NOTIFY_EMAIL = 'support-team@flipkart.test';
        presence.isSupportOnline.mockReturnValue(true);
        await notifyOnNewMessage(conversation(), customerMsg());
        expect(sendEmail).not.toHaveBeenCalled();
    });
});
