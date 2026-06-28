import {
    ADDRESSES_REQUEST,
    ADDRESSES_SUCCESS,
    ADDRESSES_FAIL,
    ADDRESS_ACTION_REQUEST,
    ADDRESS_ACTION_SUCCESS,
    ADDRESS_ACTION_FAIL,
    CLEAR_ADDRESS_ERRORS,
} from '../constants/addressConstants';

export const addressReducer = (state = { addresses: [] }, { type, payload }) => {
    switch (type) {
        case ADDRESSES_REQUEST:
        case ADDRESS_ACTION_REQUEST:
            return { ...state, loading: true };
        case ADDRESSES_SUCCESS:
        case ADDRESS_ACTION_SUCCESS:
            return { ...state, loading: false, addresses: payload || [] };
        case ADDRESSES_FAIL:
        case ADDRESS_ACTION_FAIL:
            return { ...state, loading: false, error: payload };
        case CLEAR_ADDRESS_ERRORS:
            return { ...state, error: null };
        default:
            return state;
    }
};
