import axios from 'axios';
import {
    addItemsToCart,
    removeItemsFromCart,
    emptyCart,
    saveShippingInfo,
} from './cartAction';
import {
    ADD_TO_CART,
    REMOVE_FROM_CART,
    EMPTY_CART,
    SAVE_SHIPPING_INFO,
} from '../constants/cartConstants';

jest.mock('axios');

beforeEach(() => {
    jest.clearAllMocks();
    localStorage.clear();
});

describe('cartAction.addItemsToCart', () => {
    const productResponse = {
        data: {
            product: {
                _id: 'prod_1',
                name: 'Wireless Mouse',
                brand: { name: 'Logitech' },
                price: 999,
                cuttedPrice: 1499,
                images: [{ url: 'http://img/mouse.png' }, { url: 'http://img/2.png' }],
                stock: 25,
            },
        },
    };

    it('fetches the product and dispatches ADD_TO_CART with the mapped payload', async () => {
        axios.get.mockResolvedValue(productResponse);
        const dispatch = jest.fn();
        const cartItems = [{ product: 'prod_1', quantity: 3 }];
        const getState = jest.fn(() => ({ cart: { cartItems } }));

        await addItemsToCart('prod_1', 3)(dispatch, getState);

        expect(axios.get).toHaveBeenCalledWith('/api/v1/product/prod_1');
        expect(dispatch).toHaveBeenCalledWith({
            type: ADD_TO_CART,
            payload: {
                product: 'prod_1',
                name: 'Wireless Mouse',
                seller: 'Logitech',
                price: 999,
                cuttedPrice: 1499,
                image: 'http://img/mouse.png', // first image only
                stock: 25,
                quantity: 3,
            },
        });
    });

    it('defaults quantity to 1 when omitted', async () => {
        axios.get.mockResolvedValue(productResponse);
        const dispatch = jest.fn();
        const getState = jest.fn(() => ({ cart: { cartItems: [] } }));

        await addItemsToCart('prod_1')(dispatch, getState);

        expect(dispatch).toHaveBeenCalledWith(
            expect.objectContaining({ payload: expect.objectContaining({ quantity: 1 }) })
        );
    });

    it('persists the resulting cart to localStorage', async () => {
        axios.get.mockResolvedValue(productResponse);
        const cartItems = [{ product: 'prod_1', quantity: 3 }];
        const dispatch = jest.fn();
        const getState = jest.fn(() => ({ cart: { cartItems } }));

        await addItemsToCart('prod_1', 3)(dispatch, getState);

        expect(localStorage.getItem('cartItems')).toBe(JSON.stringify(cartItems));
    });
});

describe('cartAction.removeItemsFromCart', () => {
    it('dispatches REMOVE_FROM_CART with the id and persists the cart', async () => {
        const dispatch = jest.fn();
        const cartItems = [{ product: 'keep_me', quantity: 1 }];
        const getState = jest.fn(() => ({ cart: { cartItems } }));

        await removeItemsFromCart('prod_1')(dispatch, getState);

        expect(dispatch).toHaveBeenCalledWith({ type: REMOVE_FROM_CART, payload: 'prod_1' });
        expect(localStorage.getItem('cartItems')).toBe(JSON.stringify(cartItems));
    });
});

describe('cartAction.emptyCart', () => {
    it('dispatches EMPTY_CART and persists the emptied cart', async () => {
        const dispatch = jest.fn();
        const getState = jest.fn(() => ({ cart: { cartItems: [] } }));

        await emptyCart()(dispatch, getState);

        expect(dispatch).toHaveBeenCalledWith({ type: EMPTY_CART });
        expect(localStorage.getItem('cartItems')).toBe('[]');
    });
});

describe('cartAction.saveShippingInfo', () => {
    it('dispatches SAVE_SHIPPING_INFO and writes shippingInfo to localStorage', async () => {
        const dispatch = jest.fn();
        const info = { address: '1 Test St', city: 'Pune', pincode: 411001 };

        await saveShippingInfo(info)(dispatch);

        expect(dispatch).toHaveBeenCalledWith({ type: SAVE_SHIPPING_INFO, payload: info });
        expect(localStorage.getItem('shippingInfo')).toBe(JSON.stringify(info));
    });
});
