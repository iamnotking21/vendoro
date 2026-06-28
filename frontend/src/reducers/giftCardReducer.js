import {
    GIFT_CARDS_REQUEST,
    GIFT_CARDS_SUCCESS,
    GIFT_CARDS_FAIL,
    GIFT_CARD_REDEEM_REQUEST,
    GIFT_CARD_REDEEM_SUCCESS,
    GIFT_CARD_REDEEM_FAIL,
    CLEAR_GIFT_CARD_ERRORS,
} from '../constants/giftCardConstants';

// loading starts true so the first paint shows the Loader, not an empty state.
export const giftCardReducer = (
    state = { giftCards: [], totalBalance: 0, loading: true },
    { type, payload }
) => {
    switch (type) {
        case GIFT_CARDS_REQUEST:
        case GIFT_CARD_REDEEM_REQUEST:
            return { ...state, loading: true };
        case GIFT_CARDS_SUCCESS:
        case GIFT_CARD_REDEEM_SUCCESS:
            return {
                ...state,
                loading: false,
                giftCards: payload.giftCards || [],
                totalBalance: payload.totalBalance != null ? payload.totalBalance : state.totalBalance,
            };
        case GIFT_CARDS_FAIL:
        case GIFT_CARD_REDEEM_FAIL:
            return { ...state, loading: false, error: payload };
        case CLEAR_GIFT_CARD_ERRORS:
            return { ...state, error: null };
        default:
            return state;
    }
};
