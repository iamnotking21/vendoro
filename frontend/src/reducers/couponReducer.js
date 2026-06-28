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

// Account "My Coupons" listing — separate slice from the cart applyCoupon state.
export const availableCouponsReducer = (state = { coupons: [], loading: true }, { type, payload }) => {
    switch (type) {
        case AVAILABLE_COUPONS_REQUEST:
            return { ...state, loading: true };
        case AVAILABLE_COUPONS_SUCCESS:
            return { ...state, loading: false, coupons: payload || [], error: null };
        case AVAILABLE_COUPONS_FAIL:
            return { ...state, loading: false, error: payload };
        case CLEAR_AVAILABLE_COUPONS_ERRORS:
            return { ...state, error: null };
        default:
            return state;
    }
};
