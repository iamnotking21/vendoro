// bus.js holds a module-level EventEmitter. Reset the module registry before
// each test so listeners from one test never leak into the next, and so REDIS_URL
// (unset in the test env) is re-evaluated to the in-process delivery path.
describe('realtime/bus', () => {
    let bus;

    beforeEach(() => {
        jest.resetModules();
        delete process.env.REDIS_URL; // force the in-process (no-Redis) path
        bus = require('../../realtime/bus');
    });

    it('delivers a published payload to a subscriber on the same channel', () => {
        const handler = jest.fn();
        bus.subscribe('order:42', handler);

        const payload = { status: 'Shipped' };
        bus.publish('order:42', payload);

        expect(handler).toHaveBeenCalledTimes(1);
        expect(handler).toHaveBeenCalledWith(payload);
    });

    it('does not deliver across different channels', () => {
        const handler = jest.fn();
        bus.subscribe('order:1', handler);

        bus.publish('order:2', { status: 'Delivered' });

        expect(handler).not.toHaveBeenCalled();
    });

    it('the returned unsubscribe fn removes the handler', () => {
        const handler = jest.fn();
        const unsubscribe = bus.subscribe('order:7', handler);

        unsubscribe();
        bus.publish('order:7', { status: 'Processing' });

        expect(handler).not.toHaveBeenCalled();
    });
});

describe('realtime/orderEvents', () => {
    let orderEvents;

    beforeEach(() => {
        jest.resetModules();
        delete process.env.REDIS_URL;
        // require fresh so it binds to the freshly-reset bus instance
        orderEvents = require('../../realtime/orderEvents');
    });

    it('routes per-order updates on the order:<id> channel', () => {
        const handler = jest.fn();
        orderEvents.subscribeOrderUpdate('99', handler);

        const payload = { status: 'Out For Delivery' };
        orderEvents.publishOrderUpdate('99', payload);

        expect(handler).toHaveBeenCalledTimes(1);
        expect(handler).toHaveBeenCalledWith(payload);
    });

    it('does not deliver an order update to a different order id', () => {
        const handler = jest.fn();
        orderEvents.subscribeOrderUpdate('100', handler);

        orderEvents.publishOrderUpdate('101', { status: 'Shipped' });

        expect(handler).not.toHaveBeenCalled();
    });

    it('publishAdminOrderEvent defaults data to {} and merges the event name', () => {
        const handler = jest.fn();
        orderEvents.subscribeAdminOrderEvents(handler);

        orderEvents.publishAdminOrderEvent('order:new');

        expect(handler).toHaveBeenCalledTimes(1);
        expect(handler).toHaveBeenCalledWith({ event: 'order:new' });
    });

    it('publishAdminOrderEvent spreads supplied data alongside the event', () => {
        const handler = jest.fn();
        orderEvents.subscribeAdminOrderEvents(handler);

        orderEvents.publishAdminOrderEvent('order:updated', { orderId: 'abc' });

        expect(handler).toHaveBeenCalledWith({ event: 'order:updated', orderId: 'abc' });
    });

    it('keeps admin events off the per-order channels', () => {
        const orderHandler = jest.fn();
        orderEvents.subscribeOrderUpdate('5', orderHandler);

        orderEvents.publishAdminOrderEvent('order:new');

        expect(orderHandler).not.toHaveBeenCalled();
    });
});
