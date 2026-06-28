import axios from 'axios';
import {
    SELLER_APPLY_REQUEST,
    SELLER_APPLY_SUCCESS,
    SELLER_APPLY_FAIL,
    RESET_SELLER_APPLICATION,
    CLEAR_SELLER_ERRORS,
} from '../constants/sellerConstants';

// Submit a "Sell on Flipkart" seller application. Public endpoint — works logged-out.
export const applyToSell = (application) => async (dispatch) => {
    try {
        dispatch({ type: SELLER_APPLY_REQUEST });
        const { data } = await axios.post('/api/v1/seller/apply', application);
        dispatch({ type: SELLER_APPLY_SUCCESS, payload: data.application });
        return data;
    } catch (error) {
        dispatch({ type: SELLER_APPLY_FAIL, payload: error.response?.data?.message });
        throw error;
    }
};

export const resetSellerApplication = () => (dispatch) => {
    dispatch({ type: RESET_SELLER_APPLICATION });
};

export const clearSellerErrors = () => (dispatch) => {
    dispatch({ type: CLEAR_SELLER_ERRORS });
};
