import axios from 'axios';
import {
    MY_REVIEWS_REQUEST,
    MY_REVIEWS_SUCCESS,
    MY_REVIEWS_FAIL,
    CLEAR_MY_REVIEWS_ERRORS,
} from '../constants/myReviewsConstants';

// Load the reviews the signed-in user has written (account "My Reviews" page).
export const getMyReviews = () => async (dispatch) => {
    try {
        dispatch({ type: MY_REVIEWS_REQUEST });
        const { data } = await axios.get('/api/v1/reviews/me');
        dispatch({ type: MY_REVIEWS_SUCCESS, payload: data.reviews });
    } catch (error) {
        dispatch({ type: MY_REVIEWS_FAIL, payload: error.response?.data?.message });
    }
};

export const clearMyReviewsErrors = () => (dispatch) => {
    dispatch({ type: CLEAR_MY_REVIEWS_ERRORS });
};
