import {
    CARDS_REQUEST,
    CARDS_SUCCESS,
    CARDS_FAIL,
    CARD_ACTION_REQUEST,
    CARD_ACTION_SUCCESS,
    CARD_ACTION_FAIL,
    CLEAR_CARD_ERRORS,
} from '../constants/cardConstants';

// loading starts true so the first paint shows the Loader, not an empty state.
export const cardReducer = (state = { cards: [], loading: true }, { type, payload }) => {
    switch (type) {
        case CARDS_REQUEST:
        case CARD_ACTION_REQUEST:
            return { ...state, loading: true };
        case CARDS_SUCCESS:
        case CARD_ACTION_SUCCESS:
            return { ...state, loading: false, cards: payload || [] };
        case CARDS_FAIL:
        case CARD_ACTION_FAIL:
            return { ...state, loading: false, error: payload };
        case CLEAR_CARD_ERRORS:
            return { ...state, error: null };
        default:
            return state;
    }
};
