import { couponReducer } from './couponReducer';
import {
    APPLY_COUPON_REQUEST,
    APPLY_COUPON_SUCCESS,
    APPLY_COUPON_FAIL,
    REMOVE_COUPON,
    CLEAR_COUPON_ERRORS,
} from '../constants/couponConstants';

describe('couponReducer', () => {
    it('defaults to no coupon', () => {
        expect(couponReducer(undefined, { type: '@@INIT' })).toEqual({ coupon: null });
    });

    it('sets loading on REQUEST', () => {
        expect(couponReducer({ coupon: null }, { type: APPLY_COUPON_REQUEST })).toEqual({
            coupon: null,
            loading: true,
        });
    });

    it('stores the coupon on SUCCESS', () => {
        const payload = { code: 'SAVE10', discountAmount: 200, payable: 1800 };
        const state = couponReducer({ coupon: null, loading: true }, { type: APPLY_COUPON_SUCCESS, payload });
        expect(state.coupon).toEqual(payload);
        expect(state.loading).toBe(false);
    });

    it('clears the coupon and records the error on FAIL', () => {
        const state = couponReducer(
            { coupon: { code: 'OLD' } },
            { type: APPLY_COUPON_FAIL, payload: 'This coupon has expired' }
        );
        expect(state.coupon).toBeNull();
        expect(state.error).toBe('This coupon has expired');
    });

    it('removes an applied coupon on REMOVE_COUPON', () => {
        const state = couponReducer({ coupon: { code: 'SAVE10' } }, { type: REMOVE_COUPON });
        expect(state.coupon).toBeNull();
    });

    it('clears only the error on CLEAR_COUPON_ERRORS', () => {
        const state = couponReducer({ coupon: null, error: 'x' }, { type: CLEAR_COUPON_ERRORS });
        expect(state.error).toBeNull();
    });
});
