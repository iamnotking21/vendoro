import axios from 'axios';
import { applyCoupon, removeCoupon } from './couponAction';
import {
    APPLY_COUPON_REQUEST,
    APPLY_COUPON_SUCCESS,
    APPLY_COUPON_FAIL,
    REMOVE_COUPON,
} from '../constants/couponConstants';

jest.mock('axios');

beforeEach(() => jest.clearAllMocks());

describe('couponAction', () => {
    it('applyCoupon dispatches REQUEST then SUCCESS with the mapped preview', async () => {
        axios.post.mockResolvedValue({
            data: {
                success: true,
                coupon: { code: 'SAVE10', discountType: 'percentage', discountValue: 10, description: '' },
                subtotal: 2000,
                discountAmount: 200,
                payable: 1800,
            },
        });
        const dispatch = jest.fn();

        await applyCoupon('save10')(dispatch);

        expect(axios.post).toHaveBeenCalledWith('/api/v1/coupon/apply', { code: 'save10' }, expect.any(Object));
        expect(dispatch).toHaveBeenCalledWith({ type: APPLY_COUPON_REQUEST });
        expect(dispatch).toHaveBeenCalledWith({
            type: APPLY_COUPON_SUCCESS,
            payload: expect.objectContaining({ code: 'SAVE10', discountAmount: 200, payable: 1800, subtotal: 2000 }),
        });
    });

    it('applyCoupon dispatches FAIL with the server message', async () => {
        axios.post.mockRejectedValue({ response: { data: { message: 'This coupon has expired' } } });
        const dispatch = jest.fn();

        await applyCoupon('OLD')(dispatch);

        expect(dispatch).toHaveBeenCalledWith({ type: APPLY_COUPON_FAIL, payload: 'This coupon has expired' });
    });

    it('removeCoupon dispatches REMOVE_COUPON', () => {
        const dispatch = jest.fn();
        removeCoupon()(dispatch);
        expect(dispatch).toHaveBeenCalledWith({ type: REMOVE_COUPON });
    });
});
