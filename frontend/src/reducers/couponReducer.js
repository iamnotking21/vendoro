import {
    APPLY_COUPON_REQUEST,
    APPLY_COUPON_SUCCESS,
    APPLY_COUPON_FAIL,
    REMOVE_COUPON,
    CLEAR_COUPON_ERRORS,
} from '../constants/couponConstants';

export const couponReducer = (state = { coupon: null }, { type, payload }) => {
    switch (type) {
        case APPLY_COUPON_REQUEST:
            return { ...state, loading: true };
        case APPLY_COUPON_SUCCESS:
            return { loading: false, coupon: payload, error: null };
        case APPLY_COUPON_FAIL:
            // Reject keeps any previously applied coupon cleared.
            return { loading: false, coupon: null, error: payload };
        case REMOVE_COUPON:
            return { loading: false, coupon: null, error: null };
        case CLEAR_COUPON_ERRORS:
            return { ...state, error: null };
        default:
            return state;
    }
};
