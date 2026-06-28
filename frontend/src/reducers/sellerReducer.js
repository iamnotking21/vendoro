import {
    SELLER_APPLY_REQUEST,
    SELLER_APPLY_SUCCESS,
    SELLER_APPLY_FAIL,
    RESET_SELLER_APPLICATION,
    CLEAR_SELLER_ERRORS,
} from '../constants/sellerConstants';

// Submit-only slice (no fetch on mount) so loading initialises false.
export const sellerApplicationReducer = (state = { loading: false, success: false }, { type, payload }) => {
    switch (type) {
        case SELLER_APPLY_REQUEST:
            return { ...state, loading: true };
        case SELLER_APPLY_SUCCESS:
            return { loading: false, success: true, application: payload, error: null };
        case SELLER_APPLY_FAIL:
            return { ...state, loading: false, error: payload };
        case RESET_SELLER_APPLICATION:
            return { loading: false, success: false };
        case CLEAR_SELLER_ERRORS:
            return { ...state, error: null };
        default:
            return state;
    }
};
