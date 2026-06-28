import {
    MY_REVIEWS_REQUEST,
    MY_REVIEWS_SUCCESS,
    MY_REVIEWS_FAIL,
    CLEAR_MY_REVIEWS_ERRORS,
} from '../constants/myReviewsConstants';

export const myReviewsReducer = (state = { reviews: [], loading: true }, { type, payload }) => {
    switch (type) {
        case MY_REVIEWS_REQUEST:
            return { ...state, loading: true };
        case MY_REVIEWS_SUCCESS:
            return { ...state, loading: false, reviews: payload || [], error: null };
        case MY_REVIEWS_FAIL:
            return { ...state, loading: false, error: payload };
        case CLEAR_MY_REVIEWS_ERRORS:
            return { ...state, error: null };
        default:
            return state;
    }
};
