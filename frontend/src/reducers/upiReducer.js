import {
    UPIS_REQUEST,
    UPIS_SUCCESS,
    UPIS_FAIL,
    UPI_ACTION_REQUEST,
    UPI_ACTION_SUCCESS,
    UPI_ACTION_FAIL,
    CLEAR_UPI_ERRORS,
} from '../constants/upiConstants';

// loading starts true so the first paint shows the Loader, not an empty state.
export const upiReducer = (state = { upis: [], loading: true }, { type, payload }) => {
    switch (type) {
        case UPIS_REQUEST:
        case UPI_ACTION_REQUEST:
            return { ...state, loading: true };
        case UPIS_SUCCESS:
        case UPI_ACTION_SUCCESS:
            return { ...state, loading: false, upis: payload || [] };
        case UPIS_FAIL:
        case UPI_ACTION_FAIL:
            return { ...state, loading: false, error: payload };
        case CLEAR_UPI_ERRORS:
            return { ...state, error: null };
        default:
            return state;
    }
};
