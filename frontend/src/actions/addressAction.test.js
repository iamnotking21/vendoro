import axios from 'axios';
import { getAddresses, addAddress, deleteAddress, setDefaultAddress } from './addressAction';
import {
    ADDRESSES_SUCCESS,
    ADDRESS_ACTION_SUCCESS,
} from '../constants/addressConstants';

jest.mock('axios');

const list = [
    { id: 'a1', address: '1 Test St', city: 'Pune', state: 'MH', country: 'India', pincode: 411001, phoneNo: 9999999999, isDefault: true },
];

beforeEach(() => jest.clearAllMocks());

describe('addressAction', () => {
    it('getAddresses dispatches ADDRESSES_SUCCESS with the list', async () => {
        axios.get.mockResolvedValue({ data: { success: true, addresses: list } });
        const dispatch = jest.fn();

        await getAddresses()(dispatch);

        expect(axios.get).toHaveBeenCalledWith('/api/v1/addresses');
        expect(dispatch).toHaveBeenCalledWith({ type: ADDRESSES_SUCCESS, payload: list });
    });

    it('addAddress POSTs and dispatches ADDRESS_ACTION_SUCCESS with the updated list', async () => {
        axios.post.mockResolvedValue({ data: { success: true, address: list[0], addresses: list } });
        const dispatch = jest.fn();

        await addAddress(list[0])(dispatch);

        expect(axios.post).toHaveBeenCalledWith('/api/v1/address', list[0]);
        expect(dispatch).toHaveBeenCalledWith({ type: ADDRESS_ACTION_SUCCESS, payload: list });
    });

    it('deleteAddress DELETEs by id', async () => {
        axios.delete.mockResolvedValue({ data: { success: true, addresses: [] } });
        const dispatch = jest.fn();

        await deleteAddress('a1')(dispatch);

        expect(axios.delete).toHaveBeenCalledWith('/api/v1/address/a1');
        expect(dispatch).toHaveBeenCalledWith({ type: ADDRESS_ACTION_SUCCESS, payload: [] });
    });

    it('setDefaultAddress PUTs the default endpoint', async () => {
        axios.put.mockResolvedValue({ data: { success: true, addresses: list } });
        const dispatch = jest.fn();

        await setDefaultAddress('a1')(dispatch);

        expect(axios.put).toHaveBeenCalledWith('/api/v1/address/a1/default');
        expect(dispatch).toHaveBeenCalledWith({ type: ADDRESS_ACTION_SUCCESS, payload: list });
    });
});
