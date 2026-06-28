import axios from 'axios';
import {
    CARDS_REQUEST,
    CARDS_SUCCESS,
    CARDS_FAIL,
    CARD_ACTION_REQUEST,
    CARD_ACTION_SUCCESS,
    CARD_ACTION_FAIL,
    CLEAR_CARD_ERRORS,
} from '../constants/cardConstants';

// Load the user's saved (tokenized) cards.
export const getCards = () => async (dispatch) => {
    try {
        dispatch({ type: CARDS_REQUEST });
        const { data } = await axios.get('/api/v1/cards');
        dispatch({ type: CARDS_SUCCESS, payload: data.cards });
    } catch (error) {
        dispatch({ type: CARDS_FAIL, payload: error.response?.data?.message });
    }
};

// Every mutating endpoint returns the full updated card list, so each thunk
// dispatches CARD_ACTION_SUCCESS with the fresh list — the reducer replaces.
const mutate = (request) => async (dispatch) => {
    try {
        dispatch({ type: CARD_ACTION_REQUEST });
        const { data } = await request();
        dispatch({ type: CARD_ACTION_SUCCESS, payload: data.cards });
        return data;
    } catch (error) {
        dispatch({ type: CARD_ACTION_FAIL, payload: error.response?.data?.message });
        throw error;
    }
};

// SECURITY: `card` here is the already-derived, PCI-safe display payload
// ({ last4, brand, expiryMonth, expiryYear, holderName }) built by SavedCards.jsx.
// The raw PAN and CVV are NEVER part of this object and never leave the browser.
export const addCard = (card) => mutate(() => axios.post('/api/v1/cards', card));

export const deleteCard = (id) => mutate(() => axios.delete(`/api/v1/cards/${id}`));

export const setDefaultCard = (id) => mutate(() => axios.put(`/api/v1/cards/${id}/default`));

export const clearCardErrors = () => (dispatch) => {
    dispatch({ type: CLEAR_CARD_ERRORS });
};
