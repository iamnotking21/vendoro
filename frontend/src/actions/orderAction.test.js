import axios from 'axios';
import { newOrder, myOrders } from './orderAction';
import {
    NEW_ORDER_REQUEST,
    NEW_ORDER_SUCCESS,
    NEW_ORDER_FAIL,
    MY_ORDERS_REQUEST,
    MY_ORDERS_SUCCESS,
    MY_ORDERS_FAIL,
} from '../constants/orderConstants';

jest.mock('axios');

beforeEach(() => {
    jest.clearAllMocks();
});

describe('orderAction.newOrder', () => {
    it('dispatches REQUEST then SUCCESS with the response data on success', async () => {
        const order = { orderItems: [{ product: 'p1', quantity: 2 }], totalPrice: 1998 };
        const responseData = { success: true, order: { _id: 'o1' } };
        axios.post.mockResolvedValue({ data: responseData });
        const dispatch = jest.fn();

        await newOrder(order)(dispatch);

        expect(axios.post).toHaveBeenCalledWith(
            '/api/v1/order/new',
            order,
            { headers: { 'Content-Type': 'application/json' } }
        );
        expect(dispatch).toHaveBeenNthCalledWith(1, { type: NEW_ORDER_REQUEST });
        expect(dispatch).toHaveBeenNthCalledWith(2, {
            type: NEW_ORDER_SUCCESS,
            payload: responseData,
        });
    });

    it('dispatches REQUEST then FAIL with the error message on rejection', async () => {
        axios.post.mockRejectedValue({
            response: { data: { message: 'Order failed' } },
        });
        const dispatch = jest.fn();

        await newOrder({})(dispatch);

        expect(dispatch).toHaveBeenNthCalledWith(1, { type: NEW_ORDER_REQUEST });
        expect(dispatch).toHaveBeenNthCalledWith(2, {
            type: NEW_ORDER_FAIL,
            payload: 'Order failed',
        });
    });
});

describe('orderAction.myOrders', () => {
    it('dispatches REQUEST then SUCCESS with the orders array on success', async () => {
        const orders = [{ _id: 'o1' }, { _id: 'o2' }];
        axios.get.mockResolvedValue({ data: { orders } });
        const dispatch = jest.fn();

        await myOrders()(dispatch);

        expect(axios.get).toHaveBeenCalledWith('/api/v1/orders/me');
        expect(dispatch).toHaveBeenNthCalledWith(1, { type: MY_ORDERS_REQUEST });
        expect(dispatch).toHaveBeenNthCalledWith(2, {
            type: MY_ORDERS_SUCCESS,
            payload: orders,
        });
    });

    it('dispatches REQUEST then FAIL with the error message on rejection', async () => {
        axios.get.mockRejectedValue({
            response: { data: { message: 'Not logged in' } },
        });
        const dispatch = jest.fn();

        await myOrders()(dispatch);

        expect(dispatch).toHaveBeenNthCalledWith(1, { type: MY_ORDERS_REQUEST });
        expect(dispatch).toHaveBeenNthCalledWith(2, {
            type: MY_ORDERS_FAIL,
            payload: 'Not logged in',
        });
    });
});
