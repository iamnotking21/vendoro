import axios from 'axios';
import {
    AD_LEAD_REQUEST,
    AD_LEAD_SUCCESS,
    AD_LEAD_FAIL,
    RESET_AD_LEAD,
    CLEAR_AD_LEAD_ERRORS,
} from '../constants/adLeadConstants';

// Submit an "Advertise" lead. Public endpoint — works logged-out.
export const submitAdLead = (lead) => async (dispatch) => {
    try {
        dispatch({ type: AD_LEAD_REQUEST });
        const { data } = await axios.post('/api/v1/advertise/leads', lead);
        dispatch({ type: AD_LEAD_SUCCESS, payload: data.lead });
        return data;
    } catch (error) {
        dispatch({ type: AD_LEAD_FAIL, payload: error.response?.data?.message });
        throw error;
    }
};

export const resetAdLead = () => (dispatch) => {
    dispatch({ type: RESET_AD_LEAD });
};

export const clearAdLeadErrors = () => (dispatch) => {
    dispatch({ type: CLEAR_AD_LEAD_ERRORS });
};
