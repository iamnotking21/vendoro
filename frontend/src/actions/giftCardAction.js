import axios from 'axios';
import {
    GIFT_CARDS_REQUEST,
    GIFT_CARDS_SUCCESS,
    GIFT_CARDS_FAIL,
    GIFT_CARD_REDEEM_REQUEST,
    GIFT_CARD_REDEEM_SUCCESS,
    GIFT_CARD_REDEEM_FAIL,
    CLEAR_GIFT_CARD_ERRORS,
} from '../constants/giftCardConstants';

// Load the user's redeemed gift cards plus the active total balance.
export const getGiftCards = () => async (dispatch) => {
    try {
        dispatch({ type: GIFT_CARDS_REQUEST });
        const { data } = await axios.get('/api/v1/gift-cards');
        dispatch({
            type: GIFT_CARDS_SUCCESS,
            payload: { giftCards: data.giftCards, totalBalance: data.totalBalance },
        });
    } catch (error) {
        dispatch({ type: GIFT_CARDS_FAIL, payload: error.response?.data?.message });
    }
};

// Redeem a code; the endpoint returns the refreshed list + totalBalance, which
// we use to replace local state in one shot.
export const redeemGiftCard = (code) => async (dispatch) => {
    try {
        dispatch({ type: GIFT_CARD_REDEEM_REQUEST });
        const { data } = await axios.post('/api/v1/gift-cards/redeem', { code });
        dispatch({
            type: GIFT_CARD_REDEEM_SUCCESS,
            payload: { giftCards: data.giftCards, totalBalance: data.totalBalance },
        });
        return data;
    } catch (error) {
        dispatch({ type: GIFT_CARD_REDEEM_FAIL, payload: error.response?.data?.message });
        throw error;
    }
};

export const clearGiftCardErrors = () => (dispatch) => {
    dispatch({ type: CLEAR_GIFT_CARD_ERRORS });
};
