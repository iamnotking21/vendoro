import axios from "axios"
import { ADD_TO_CART, EMPTY_CART, REMOVE_FROM_CART, SAVE_SHIPPING_INFO, SET_CART } from "../constants/cartConstants";

// Cart is dual-mode:
//   - Guest (not logged in)  -> source of truth is localStorage (legacy behavior).
//   - Authenticated          -> source of truth is the backend cart API; Redux is
//                               an in-memory mirror and localStorage is dropped.
// Auth is detected via state.user.isAuthenticated; when that slice is absent
// (e.g. in unit tests) we fall back to the guest path, preserving old behavior.
const isAuthed = (getState) => Boolean(getState().user && getState().user.isAuthenticated);

// Map a hydrated backend cart line to the reducer's canonical item shape.
const toCartItems = (items = []) =>
    items.map((i) => ({
        product: i.product,
        name: i.name,
        seller: i.seller,
        price: i.price,
        cuttedPrice: i.cuttedPrice,
        image: i.image,
        stock: i.stock,
        quantity: i.quantity,
    }));

// add to cart (also used to SET an absolute quantity from the cart +/- controls)
export const addItemsToCart = (id, quantity = 1) => async (dispatch, getState) => {

    if (isAuthed(getState)) {
        const exists = getState().cart.cartItems.find((el) => el.product === id);
        // Existing line -> set absolute quantity (PUT); new line -> add (POST).
        const { data } = exists
            ? await axios.put(`/api/v1/cart/item/${id}`, { quantity })
            : await axios.post('/api/v1/cart/item', { productId: id, quantity });

        dispatch({ type: SET_CART, payload: toCartItems(data.cart.items) });
        return;
    }

    const { data } = await axios.get(`/api/v1/product/${id}`);

    dispatch({
        type: ADD_TO_CART,
        payload: {
            product: data.product._id,
            name: data.product.name,
            seller: data.product.brand.name,
            price: data.product.price,
            cuttedPrice: data.product.cuttedPrice,
            image: data.product.images[0].url,
            stock: data.product.stock,
            quantity,
        },
    });

    localStorage.setItem('cartItems', JSON.stringify(getState().cart.cartItems))
}

// remove cart item
export const removeItemsFromCart = (id) => async (dispatch, getState) => {

    if (isAuthed(getState)) {
        const { data } = await axios.delete(`/api/v1/cart/item/${id}`);
        dispatch({ type: SET_CART, payload: toCartItems(data.cart.items) });
        return;
    }

    dispatch({
        type: REMOVE_FROM_CART,
        payload: id,
    });

    localStorage.setItem('cartItems', JSON.stringify(getState().cart.cartItems))
}

// empty cart
export const emptyCart = () => async (dispatch, getState) => {

    if (isAuthed(getState)) {
        await axios.delete('/api/v1/cart');
        dispatch({ type: EMPTY_CART });
        return;
    }

    dispatch({ type: EMPTY_CART });

    localStorage.setItem('cartItems', JSON.stringify(getState().cart.cartItems))
}

// fetch the authenticated user's server cart into Redux
export const fetchCart = () => async (dispatch) => {
    try {
        const { data } = await axios.get('/api/v1/cart');
        dispatch({ type: SET_CART, payload: toCartItems(data.cart.items) });
    } catch (error) {
        // non-fatal: leave the current cart state untouched
    }
};

// Merge a guest (localStorage) cart into the server cart at login, then load the
// authoritative server cart and drop the guest copy. Failures never block login.
export const syncCartAfterAuth = () => async (dispatch) => {
    try {
        const guest = JSON.parse(localStorage.getItem('cartItems') || '[]');
        if (Array.isArray(guest) && guest.length) {
            await axios.post('/api/v1/cart/merge', {
                items: guest.map((i) => ({ productId: i.product, quantity: i.quantity })),
            });
        }
        localStorage.removeItem('cartItems');

        const { data } = await axios.get('/api/v1/cart');
        dispatch({ type: SET_CART, payload: toCartItems(data.cart.items) });
    } catch (error) {
        // non-fatal
    }
};

// save shipping info (unchanged — stays in localStorage + state)
export const saveShippingInfo = (data) => async (dispatch) => {

    dispatch({
        type: SAVE_SHIPPING_INFO,
        payload: data,
    });

    localStorage.setItem('shippingInfo', JSON.stringify(data));
}
