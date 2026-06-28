import axios from 'axios';
import { loginUser } from './userAction';
import {
    LOGIN_USER_REQUEST,
    LOGIN_USER_SUCCESS,
    LOGIN_USER_FAIL,
} from '../constants/userConstants';

jest.mock('axios');

beforeEach(() => {
    jest.clearAllMocks();
});

describe('userAction.loginUser', () => {
    it('dispatches REQUEST then SUCCESS with the user on a resolved login', async () => {
        const user = { _id: 'u1', name: 'Asha', role: 'user' };
        axios.post.mockResolvedValue({ data: { user } });
        const dispatch = jest.fn();

        await loginUser('asha@test.com', 'secret')(dispatch);

        expect(axios.post).toHaveBeenCalledWith(
            '/api/v1/login',
            { email: 'asha@test.com', password: 'secret' },
            { headers: { 'Content-Type': 'application/json' } }
        );
        expect(dispatch).toHaveBeenNthCalledWith(1, { type: LOGIN_USER_REQUEST });
        expect(dispatch).toHaveBeenNthCalledWith(2, {
            type: LOGIN_USER_SUCCESS,
            payload: user,
        });
    });

    it('dispatches REQUEST then FAIL with the error message on rejection', async () => {
        axios.post.mockRejectedValue({
            response: { data: { message: 'Invalid email or password' } },
        });
        const dispatch = jest.fn();

        await loginUser('bad@test.com', 'wrong')(dispatch);

        expect(dispatch).toHaveBeenNthCalledWith(1, { type: LOGIN_USER_REQUEST });
        expect(dispatch).toHaveBeenNthCalledWith(2, {
            type: LOGIN_USER_FAIL,
            payload: 'Invalid email or password',
        });
    });
});
