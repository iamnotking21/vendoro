import {
    AD_LEAD_REQUEST,
    AD_LEAD_SUCCESS,
    AD_LEAD_FAIL,
    RESET_AD_LEAD,
    CLEAR_AD_LEAD_ERRORS,
} from '../constants/adLeadConstants';

// Submit-only slice (no fetch on mount) so loading initialises false.
export const adLeadReducer = (state = { loading: false, success: false }, { type, payload }) => {
    switch (type) {
        case AD_LEAD_REQUEST:
            return { ...state, loading: true };
        case AD_LEAD_SUCCESS:
            return { loading: false, success: true, lead: payload, error: null };
        case AD_LEAD_FAIL:
            return { ...state, loading: false, error: payload };
        case RESET_AD_LEAD:
            return { loading: false, success: false };
        case CLEAR_AD_LEAD_ERRORS:
            return { ...state, error: null };
        default:
            return state;
    }
};
