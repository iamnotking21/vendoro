import { cartReducer } from "./cartReducer";
import {
    ADD_TO_CART,
    EMPTY_CART,
    REMOVE_FROM_CART,
    SAVE_SHIPPING_INFO,
} from "../constants/cartConstants";

describe("cartReducer", () => {
    const initialState = { cartItems: [], shippingInfo: {} };

    it("returns the documented initial state by default", () => {
        expect(cartReducer(undefined, { type: "@@INIT" })).toEqual(initialState);
    });

    it("returns state unchanged for an unknown action", () => {
        const state = { cartItems: [{ product: "p1" }], shippingInfo: { city: "X" } };
        expect(cartReducer(state, { type: "SOME_UNKNOWN_ACTION" })).toBe(state);
    });

    describe("ADD_TO_CART", () => {
        it("appends a new product when it is not already in the cart", () => {
            const item = { product: "p1", name: "Phone", quantity: 1 };
            const result = cartReducer(initialState, { type: ADD_TO_CART, payload: item });

            expect(result.cartItems).toEqual([item]);
            // pure: original state untouched
            expect(initialState.cartItems).toEqual([]);
        });

        it("merges (replaces) the matching item when the product already exists", () => {
            const prevState = {
                cartItems: [
                    { product: "p1", name: "Phone", quantity: 1 },
                    { product: "p2", name: "Case", quantity: 1 },
                ],
                shippingInfo: {},
            };
            const updated = { product: "p1", name: "Phone", quantity: 5 };

            const result = cartReducer(prevState, { type: ADD_TO_CART, payload: updated });

            expect(result.cartItems).toEqual([
                { product: "p1", name: "Phone", quantity: 5 },
                { product: "p2", name: "Case", quantity: 1 },
            ]);
            expect(result.cartItems).toHaveLength(2); // merged, not appended
        });

        it("preserves existing shippingInfo on add", () => {
            const prevState = { cartItems: [], shippingInfo: { city: "Delhi" } };
            const result = cartReducer(prevState, {
                type: ADD_TO_CART,
                payload: { product: "p1" },
            });
            expect(result.shippingInfo).toEqual({ city: "Delhi" });
        });
    });

    describe("REMOVE_FROM_CART", () => {
        it("filters out the item whose product id matches the payload", () => {
            const prevState = {
                cartItems: [{ product: "p1" }, { product: "p2" }],
                shippingInfo: {},
            };
            const result = cartReducer(prevState, { type: REMOVE_FROM_CART, payload: "p1" });
            expect(result.cartItems).toEqual([{ product: "p2" }]);
        });

        it("leaves cart intact when payload matches no item", () => {
            const prevState = { cartItems: [{ product: "p1" }], shippingInfo: {} };
            const result = cartReducer(prevState, { type: REMOVE_FROM_CART, payload: "ghost" });
            expect(result.cartItems).toEqual([{ product: "p1" }]);
        });
    });

    describe("EMPTY_CART", () => {
        it("clears cartItems but keeps shippingInfo", () => {
            const prevState = {
                cartItems: [{ product: "p1" }, { product: "p2" }],
                shippingInfo: { city: "Delhi" },
            };
            const result = cartReducer(prevState, { type: EMPTY_CART });
            expect(result.cartItems).toEqual([]);
            expect(result.shippingInfo).toEqual({ city: "Delhi" });
        });
    });

    describe("SAVE_SHIPPING_INFO", () => {
        it("stores the shipping info payload and preserves cartItems", () => {
            const prevState = { cartItems: [{ product: "p1" }], shippingInfo: {} };
            const info = { address: "1 St", city: "Delhi", pincode: 110001 };
            const result = cartReducer(prevState, {
                type: SAVE_SHIPPING_INFO,
                payload: info,
            });
            expect(result.shippingInfo).toEqual(info);
            expect(result.cartItems).toEqual([{ product: "p1" }]);
        });
    });
});
