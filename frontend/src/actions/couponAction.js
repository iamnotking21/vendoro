import axios from 'axios';
import {
    APPLY_COUPON_REQUEST,
    APPLY_COUPON_SUCCESS,
    APPLY_COUPON_FAIL,
    REMOVE_COUPON,
    CLEAR_COUPON_ERRORS,
} from '../constants/couponConstants';

// Validate/preview a coupon against the user's server cart. The backend computes
// the discount from the live cart subtotal (never a client number).
export const applyCoupon = (code) => async (dispatch) => {
    try {
        dispatch({ type: APPLY_COUPON_REQUEST });
        const config = { headers: { 'Content-Type': 'application/json' } };
        const { data } = await axios.post('/api/v1/coupon/apply', { code }, config);
        dispatch({
            type: APPLY_COUPON_SUCCESS,
            payload: {
                code: data.coupon.code,
                discountType: data.coupon.discountType,
                discountValue: data.coupon.discountValue,
                description: data.coupon.description,
                subtotal: data.subtotal,
                discountAmount: data.discountAmount,
                payable: data.payable,
            },
        });
    } catch (error) {
        dispatch({ type: APPLY_COUPON_FAIL, payload: error.response?.data?.message });
    }
};

export const removeCoupon = () => (dispatch) => {
    dispatch({ type: REMOVE_COUPON });
};

export const clearCouponErrors = () => (dispatch) => {
    dispatch({ type: CLEAR_COUPON_ERRORS });
};
