import axios from 'axios';
import {
    ADDRESSES_REQUEST,
    ADDRESSES_SUCCESS,
    ADDRESSES_FAIL,
    ADDRESS_ACTION_REQUEST,
    ADDRESS_ACTION_SUCCESS,
    ADDRESS_ACTION_FAIL,
    CLEAR_ADDRESS_ERRORS,
} from '../constants/addressConstants';

// Load the user's saved address book.
export const getAddresses = () => async (dispatch) => {
    try {
        dispatch({ type: ADDRESSES_REQUEST });
        const { data } = await axios.get('/api/v1/addresses');
        dispatch({ type: ADDRESSES_SUCCESS, payload: data.addresses });
    } catch (error) {
        dispatch({ type: ADDRESSES_FAIL, payload: error.response?.data?.message });
    }
};

// Every mutating endpoint returns the full updated address list, so each thunk
// dispatches ADDRESS_ACTION_SUCCESS with the fresh list — the reducer replaces.
const mutate = (request) => async (dispatch) => {
    try {
        dispatch({ type: ADDRESS_ACTION_REQUEST });
        const { data } = await request();
        dispatch({ type: ADDRESS_ACTION_SUCCESS, payload: data.addresses });
        return data;
    } catch (error) {
        dispatch({ type: ADDRESS_ACTION_FAIL, payload: error.response?.data?.message });
        throw error;
    }
};

export const addAddress = (address) => mutate(() => axios.post('/api/v1/address', address));

export const updateAddress = (id, address) =>
    mutate(() => axios.put(`/api/v1/address/${id}`, address));

export const deleteAddress = (id) => mutate(() => axios.delete(`/api/v1/address/${id}`));

export const setDefaultAddress = (id) =>
    mutate(() => axios.put(`/api/v1/address/${id}/default`));

export const clearAddressErrors = () => (dispatch) => {
    dispatch({ type: CLEAR_ADDRESS_ERRORS });
};
