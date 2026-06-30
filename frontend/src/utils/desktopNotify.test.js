import {
    notificationsSupported,
    notificationPermission,
    ensureNotificationPermission,
    showDesktopNotification,
} from './desktopNotify';

// P1-B desktop Notification helper. jsdom has no Notification API, so we stub
// window.Notification per test and drive document.visibilityState.

const setVisibility = (state) =>
    Object.defineProperty(document, 'visibilityState', { value: state, configurable: true });

const stubNotification = (permission = 'granted', requestPermission) => {
    const ctor = jest.fn();
    ctor.permission = permission;
    ctor.requestPermission = requestPermission || jest.fn().mockResolvedValue(permission);
    window.Notification = ctor;
    return ctor;
};

describe('desktopNotify', () => {
    let original;
    beforeEach(() => { original = window.Notification; setVisibility('visible'); });
    afterEach(() => {
        if (original === undefined) delete window.Notification;
        else window.Notification = original;
    });

    it('reports unsupported and denied when the API is absent', () => {
        delete window.Notification;
        expect(notificationsSupported()).toBe(false);
        expect(notificationPermission()).toBe('denied');
    });

    it('reports the current permission when supported', () => {
        stubNotification('granted');
        expect(notificationsSupported()).toBe(true);
        expect(notificationPermission()).toBe('granted');
    });

    it('does not construct a notification when permission is not granted', () => {
        const ctor = stubNotification('denied');
        setVisibility('hidden');
        expect(showDesktopNotification('Hi', { body: 'x' })).toBeNull();
        expect(ctor).not.toHaveBeenCalled();
    });

    it('constructs a notification when granted AND the tab is hidden', () => {
        const ctor = stubNotification('granted');
        setVisibility('hidden');
        showDesktopNotification('New message', { body: 'hello', tag: 'chat-c1' });
        expect(ctor).toHaveBeenCalledWith('New message', { body: 'hello', tag: 'chat-c1' });
    });

    it('suppresses the toast when the tab is visible (user already sees it in-app)', () => {
        const ctor = stubNotification('granted');
        setVisibility('visible');
        expect(showDesktopNotification('New message', { body: 'hello' })).toBeNull();
        expect(ctor).not.toHaveBeenCalled();
    });

    it('can override the visibility gate with requireHidden:false', () => {
        const ctor = stubNotification('granted');
        setVisibility('visible');
        showDesktopNotification('New message', { body: 'hello', requireHidden: false });
        expect(ctor).toHaveBeenCalled();
    });

    it('requests permission only when undecided (default)', async () => {
        const req = jest.fn().mockResolvedValue('granted');
        stubNotification('default', req);
        await expect(ensureNotificationPermission()).resolves.toBe('granted');
        expect(req).toHaveBeenCalledTimes(1);
    });

    it('does not re-request permission once decided', async () => {
        const req = jest.fn();
        stubNotification('granted', req);
        await expect(ensureNotificationPermission()).resolves.toBe('granted');
        expect(req).not.toHaveBeenCalled();
    });
});
