import axios from 'axios';
import {
    APPLY_COUPON_REQUEST,
    APPLY_COUPON_SUCCESS,
    APPLY_COUPON_FAIL,
    REMOVE_COUPON,
    CLEAR_COUPON_ERRORS,
    AVAILABLE_COUPONS_REQUEST,
    AVAILABLE_COUPONS_SUCCESS,
    AVAILABLE_COUPONS_FAIL,
    CLEAR_AVAILABLE_COUPONS_ERRORS,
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

// Load the coupons currently available to the user (account "My Coupons" page).
// Read-only listing; independent of the applyCoupon cart flow above.
export const getAvailableCoupons = () => async (dispatch) => {
    try {
        dispatch({ type: AVAILABLE_COUPONS_REQUEST });
        const { data } = await axios.get('/api/v1/coupons/available');
        dispatch({ type: AVAILABLE_COUPONS_SUCCESS, payload: data.coupons });
    } catch (error) {
        dispatch({ type: AVAILABLE_COUPONS_FAIL, payload: error.response?.data?.message });
    }
};

export const clearAvailableCouponsErrors = () => (dispatch) => {
    dispatch({ type: CLEAR_AVAILABLE_COUPONS_ERRORS });
};
