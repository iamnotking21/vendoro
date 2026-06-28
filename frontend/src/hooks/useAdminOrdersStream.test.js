import React from 'react';
import { render, act } from '@testing-library/react';
import useAdminOrdersStream from './useAdminOrdersStream';

// Same EventSource mock pattern as useOrderStatusStream. The admin hook uses
// the 'orders' event channel and a fixed URL (no orderId).
let instances;

class MockEventSource {
    constructor(url, options) {
        this.url = url;
        this.options = options;
        this.listeners = {};
        this.onerror = null;
        this.close = jest.fn();
        instances.push(this);
    }
    addEventListener(type, cb) {
        this.listeners[type] = cb;
    }
    emit(type, data) {
        if (this.listeners[type]) this.listeners[type]({ data });
    }
    fail() {
        if (this.onerror) this.onerror();
    }
}

const last = () => instances[instances.length - 1];
const advance = (ms) => act(() => { jest.advanceTimersByTime(ms); });

function Harness({ onEvent }) {
    useAdminOrdersStream(onEvent);
    return null;
}

beforeEach(() => {
    instances = [];
    global.EventSource = MockEventSource;
    jest.useFakeTimers();
});

afterEach(() => {
    jest.clearAllTimers();
    jest.useRealTimers();
    delete global.EventSource;
});

describe('useAdminOrdersStream', () => {
    it('opens an EventSource to the admin orders stream with credentials', () => {
        render(<Harness onEvent={jest.fn()} />);

        expect(instances).toHaveLength(1);
        expect(instances[0].url).toBe('/api/v1/admin/orders/stream');
        expect(instances[0].options).toEqual({ withCredentials: true });
    });

    it('invokes the callback with the parsed lifecycle event on a message', () => {
        const onEvent = jest.fn();
        render(<Harness onEvent={onEvent} />);

        const payload = { event: 'order:new', orderId: 'abc' };
        act(() => last().emit('orders', JSON.stringify(payload)));

        expect(onEvent).toHaveBeenCalledTimes(1);
        expect(onEvent).toHaveBeenCalledWith(payload);
    });

    it('ignores a malformed frame without throwing', () => {
        const onEvent = jest.fn();
        render(<Harness onEvent={onEvent} />);

        expect(() => act(() => last().emit('orders', '}{bad'))).not.toThrow();
        expect(onEvent).not.toHaveBeenCalled();
    });

    it('reconnects on error with capped exponential backoff', () => {
        render(<Harness onEvent={jest.fn()} />);

        act(() => last().fail()); // retry=1 -> 2000ms
        expect(last().close).toHaveBeenCalled();
        advance(2000);
        expect(instances).toHaveLength(2);

        act(() => last().fail()); // retry=2 -> 4000ms
        advance(4000);
        expect(instances).toHaveLength(3);
    });

    it('resets the backoff after a healthy message', () => {
        render(<Harness onEvent={jest.fn()} />);

        act(() => last().fail());  // 2000ms
        advance(2000);
        act(() => last().fail());  // 4000ms
        advance(4000);
        expect(instances).toHaveLength(3);

        act(() => last().emit('orders', JSON.stringify({ event: 'order:updated' })));

        act(() => last().fail());  // should be back to base 2000ms
        advance(1999);
        expect(instances).toHaveLength(3);
        advance(1);
        expect(instances).toHaveLength(4);
    });

    it('closes the stream and clears the pending retry on unmount', () => {
        const { unmount } = render(<Harness onEvent={jest.fn()} />);
        const first = instances[0];

        act(() => first.fail());
        unmount();

        expect(first.close).toHaveBeenCalled();
        advance(60000);
        expect(instances).toHaveLength(1);
    });
});
