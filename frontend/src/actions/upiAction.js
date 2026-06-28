import axios from 'axios';
import {
    UPIS_REQUEST,
    UPIS_SUCCESS,
    UPIS_FAIL,
    UPI_ACTION_REQUEST,
    UPI_ACTION_SUCCESS,
    UPI_ACTION_FAIL,
    CLEAR_UPI_ERRORS,
} from '../constants/upiConstants';

// Load the user's saved UPI handles.
export const getUpis = () => async (dispatch) => {
    try {
        dispatch({ type: UPIS_REQUEST });
        const { data } = await axios.get('/api/v1/upi');
        dispatch({ type: UPIS_SUCCESS, payload: data.upis });
    } catch (error) {
        dispatch({ type: UPIS_FAIL, payload: error.response?.data?.message });
    }
};

// Every mutating endpoint returns the full updated UPI list, so each thunk
// dispatches UPI_ACTION_SUCCESS with the fresh list — the reducer replaces.
const mutate = (request) => async (dispatch) => {
    try {
        dispatch({ type: UPI_ACTION_REQUEST });
        const { data } = await request();
        dispatch({ type: UPI_ACTION_SUCCESS, payload: data.upis });
        return data;
    } catch (error) {
        dispatch({ type: UPI_ACTION_FAIL, payload: error.response?.data?.message });
        throw error;
    }
};

export const addUpi = (upi) => mutate(() => axios.post('/api/v1/upi', upi));

export const updateUpi = (id, upi) => mutate(() => axios.put(`/api/v1/upi/${id}`, upi));

export const deleteUpi = (id) => mutate(() => axios.delete(`/api/v1/upi/${id}`));

export const setDefaultUpi = (id) => mutate(() => axios.put(`/api/v1/upi/${id}/default`));

export const clearUpiErrors = () => (dispatch) => {
    dispatch({ type: CLEAR_UPI_ERRORS });
};
