import React from 'react';
import { render, act } from '@testing-library/react';
import useOrderStatusStream from './useOrderStatusStream';

// A class-based EventSource mock. The hook uses:
//   new EventSource(url, { withCredentials })
//   es.addEventListener('status', cb)
//   es.onerror = fn
//   es.close()
// We record every constructed instance so we can assert reconnects, and we
// expose helpers to drive the 'status' listener and onerror handler.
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

    // test helper: deliver a server-sent event of `type`
    emit(type, data) {
        if (this.listeners[type]) this.listeners[type]({ data });
    }

    // test helper: fire the transport error path
    fail() {
        if (this.onerror) this.onerror();
    }
}

const last = () => instances[instances.length - 1];
const advance = (ms) => act(() => { jest.advanceTimersByTime(ms); });

// Minimal harness so we can mount the hook without renderHook (RTL 12).
function Harness({ orderId, onStatus }) {
    useOrderStatusStream(orderId, onStatus);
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

describe('useOrderStatusStream', () => {
    it('opens an EventSource to the order stream URL with credentials', () => {
        render(<Harness orderId="order123" onStatus={jest.fn()} />);

        expect(instances).toHaveLength(1);
        expect(instances[0].url).toBe('/api/v1/order/order123/stream');
        expect(instances[0].options).toEqual({ withCredentials: true });
    });

    it('does not open a stream when no orderId is provided', () => {
        render(<Harness orderId={undefined} onStatus={jest.fn()} />);
        expect(instances).toHaveLength(0);
    });

    it('invokes the callback with the parsed status payload on a message', () => {
        const onStatus = jest.fn();
        render(<Harness orderId="o1" onStatus={onStatus} />);

        const payload = { orderStatus: 'Shipped', shippedAt: '2026-06-27' };
        act(() => last().emit('status', JSON.stringify(payload)));

        expect(onStatus).toHaveBeenCalledTimes(1);
        expect(onStatus).toHaveBeenCalledWith(payload);
    });

    it('ignores a malformed frame without throwing or calling back', () => {
        const onStatus = jest.fn();
        render(<Harness orderId="o1" onStatus={onStatus} />);

        expect(() => act(() => last().emit('status', 'not-json{'))).not.toThrow();
        expect(onStatus).not.toHaveBeenCalled();
    });

    it('reconnects after an error using capped exponential backoff', () => {
        render(<Harness orderId="o1" onStatus={jest.fn()} />);
        expect(instances).toHaveLength(1);

        // First error: backoff 1000 * 2**1 = 2000ms
        act(() => last().fail());
        expect(last().close).toHaveBeenCalled();
        advance(1999);
        expect(instances).toHaveLength(1); // not yet
        advance(1);
        expect(instances).toHaveLength(2); // reconnected

        // Second error: 1000 * 2**2 = 4000ms
        act(() => last().fail());
        advance(4000);
        expect(instances).toHaveLength(3);

        // Third: 8000ms
        act(() => last().fail());
        advance(8000);
        expect(instances).toHaveLength(4);

        // Fourth: 16000ms
        act(() => last().fail());
        advance(16000);
        expect(instances).toHaveLength(5);

        // Fifth: 1000 * 2**5 = 32000 -> capped at 30000ms
        act(() => last().fail());
        advance(29999);
        expect(instances).toHaveLength(5); // still capped, not fired
        advance(1);
        expect(instances).toHaveLength(6);
    });

    it('resets the backoff after a healthy message', () => {
        render(<Harness orderId="o1" onStatus={jest.fn()} />);

        // Escalate to a longer delay first.
        act(() => last().fail());      // retry=1 -> 2000ms
        advance(2000);                 // -> instance 2
        act(() => last().fail());      // retry=2 -> 4000ms
        advance(4000);                 // -> instance 3
        expect(instances).toHaveLength(3);

        // A healthy message must reset the backoff counter.
        act(() => last().emit('status', JSON.stringify({ orderStatus: 'Delivered' })));

        // Next error should fall back to the BASE delay (2000ms), not 8000ms.
        act(() => last().fail());
        advance(1999);
        expect(instances).toHaveLength(3); // proves it was not still 8000
        advance(1);
        expect(instances).toHaveLength(4);
    });

    it('closes the stream and clears the pending retry on unmount', () => {
        const { unmount } = render(<Harness orderId="o1" onStatus={jest.fn()} />);
        const first = instances[0];

        // Schedule a reconnect, then unmount before it fires.
        act(() => first.fail());
        unmount();

        expect(first.close).toHaveBeenCalled();

        // Pending timer must have been cleared: advancing creates no new stream.
        advance(60000);
        expect(instances).toHaveLength(1);
    });
});
