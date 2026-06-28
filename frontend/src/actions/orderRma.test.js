import axios from 'axios';
import { cancelOrder, requestReturn } from './orderAction';

jest.mock('axios');

beforeEach(() => jest.clearAllMocks());

describe('orderAction RMA thunks', () => {
    it('cancelOrder PUTs the cancel endpoint and returns data', async () => {
        axios.put.mockResolvedValue({ data: { success: true, order: { orderStatus: 'Cancelled' } } });
        const result = await cancelOrder('order_1')(jest.fn());
        expect(axios.put).toHaveBeenCalledWith('/api/v1/order/order_1/cancel');
        expect(result.order.orderStatus).toBe('Cancelled');
    });

    it('requestReturn POSTs the reason and returns data', async () => {
        axios.post.mockResolvedValue({ data: { success: true, return: { status: 'Requested' } } });
        const result = await requestReturn('order_1', 'Damaged')(jest.fn());
        expect(axios.post).toHaveBeenCalledWith('/api/v1/order/order_1/return', { reason: 'Damaged' }, expect.any(Object));
        expect(result.return.status).toBe('Requested');
    });

    it('requestReturn propagates a server error', async () => {
        axios.post.mockRejectedValue({ response: { data: { message: 'Return window has passed' } } });
        await expect(requestReturn('order_1', 'late')(jest.fn())).rejects.toBeTruthy();
    });
});
