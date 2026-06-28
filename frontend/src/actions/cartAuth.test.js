import axios from 'axios';
import { addItemsToCart, removeItemsFromCart, emptyCart, syncCartAfterAuth, fetchCart } from './cartAction';
import { SET_CART, EMPTY_CART } from '../constants/cartConstants';

jest.mock('axios');

const serverCart = {
    data: {
        success: true,
        cart: {
            items: [
                {
                    product: 'prod_1',
                    name: 'Wireless Mouse',
                    seller: 'Logitech',
                    price: 999,
                    cuttedPrice: 1499,
                    image: 'http://img/mouse.png',
                    stock: 25,
                    quantity: 2,
                },
            ],
            subtotal: 1998,
            totalQuantity: 2,
            hasOutOfStock: false,
            hasPriceChange: false,
        },
    },
};

const authedState = (cartItems = []) => ({
    user: { isAuthenticated: true },
    cart: { cartItems },
});

beforeEach(() => {
    jest.clearAllMocks();
    localStorage.clear();
});

describe('cartAction (authenticated)', () => {
    it('POSTs a new item then dispatches SET_CART from the server cart', async () => {
        axios.post.mockResolvedValue(serverCart);
        const dispatch = jest.fn();

        await addItemsToCart('prod_1', 2)(dispatch, () => authedState([]));

        expect(axios.post).toHaveBeenCalledWith('/api/v1/cart/item', { productId: 'prod_1', quantity: 2 });
        expect(axios.get).not.toHaveBeenCalled(); // no guest product fetch
        expect(dispatch).toHaveBeenCalledWith({
            type: SET_CART,
            payload: serverCart.data.cart.items,
        });
        // authed mode never writes the guest localStorage cart
        expect(localStorage.getItem('cartItems')).toBeNull();
    });

    it('PUTs an absolute quantity when the item already exists', async () => {
        axios.put.mockResolvedValue(serverCart);
        const dispatch = jest.fn();

        await addItemsToCart('prod_1', 5)(dispatch, () => authedState([{ product: 'prod_1', quantity: 2 }]));

        expect(axios.put).toHaveBeenCalledWith('/api/v1/cart/item/prod_1', { quantity: 5 });
        expect(dispatch).toHaveBeenCalledWith(expect.objectContaining({ type: SET_CART }));
    });

    it('DELETEs an item and dispatches SET_CART', async () => {
        axios.delete.mockResolvedValue(serverCart);
        const dispatch = jest.fn();

        await removeItemsFromCart('prod_1')(dispatch, () => authedState([{ product: 'prod_1', quantity: 1 }]));

        expect(axios.delete).toHaveBeenCalledWith('/api/v1/cart/item/prod_1');
        expect(dispatch).toHaveBeenCalledWith(expect.objectContaining({ type: SET_CART }));
    });

    it('clears the server cart on emptyCart', async () => {
        axios.delete.mockResolvedValue({ data: { success: true, cart: { items: [] } } });
        const dispatch = jest.fn();

        await emptyCart()(dispatch, () => authedState([{ product: 'prod_1', quantity: 1 }]));

        expect(axios.delete).toHaveBeenCalledWith('/api/v1/cart');
        expect(dispatch).toHaveBeenCalledWith({ type: EMPTY_CART });
    });
});

describe('syncCartAfterAuth', () => {
    it('merges the guest cart, loads the server cart, and clears localStorage', async () => {
        localStorage.setItem('cartItems', JSON.stringify([{ product: 'prod_1', quantity: 3 }]));
        axios.post.mockResolvedValue({ data: { success: true } });
        axios.get.mockResolvedValue(serverCart);
        const dispatch = jest.fn();

        await syncCartAfterAuth()(dispatch);

        expect(axios.post).toHaveBeenCalledWith('/api/v1/cart/merge', {
            items: [{ productId: 'prod_1', quantity: 3 }],
        });
        expect(axios.get).toHaveBeenCalledWith('/api/v1/cart');
        expect(dispatch).toHaveBeenCalledWith({ type: SET_CART, payload: serverCart.data.cart.items });
        expect(localStorage.getItem('cartItems')).toBeNull();
    });

    it('skips the merge call when there is no guest cart', async () => {
        axios.get.mockResolvedValue(serverCart);
        const dispatch = jest.fn();

        await syncCartAfterAuth()(dispatch);

        expect(axios.post).not.toHaveBeenCalled();
        expect(axios.get).toHaveBeenCalledWith('/api/v1/cart');
        expect(dispatch).toHaveBeenCalledWith(expect.objectContaining({ type: SET_CART }));
    });
});

describe('fetchCart', () => {
    it('loads the server cart into Redux', async () => {
        axios.get.mockResolvedValue(serverCart);
        const dispatch = jest.fn();

        await fetchCart()(dispatch);

        expect(axios.get).toHaveBeenCalledWith('/api/v1/cart');
        expect(dispatch).toHaveBeenCalledWith({ type: SET_CART, payload: serverCart.data.cart.items });
    });
});
