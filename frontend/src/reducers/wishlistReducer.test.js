import { wishlistReducer } from "./wishlistReducer";
import {
    ADD_TO_WISHLIST,
    REMOVE_FROM_WISHLIST,
} from "../constants/wishlistConstants";

describe("wishlistReducer", () => {
    it("returns the documented initial state by default", () => {
        expect(wishlistReducer(undefined, { type: "@@INIT" })).toEqual({
            wishlistItems: [],
        });
    });

    it("returns state unchanged for an unknown action", () => {
        const state = { wishlistItems: [{ product: "p1" }] };
        expect(wishlistReducer(state, { type: "NOPE" })).toBe(state);
    });

    describe("ADD_TO_WISHLIST", () => {
        it("appends a new item when product not present", () => {
            const item = { product: "p1", name: "Phone" };
            const result = wishlistReducer(
                { wishlistItems: [] },
                { type: ADD_TO_WISHLIST, payload: item }
            );
            expect(result.wishlistItems).toEqual([item]);
        });

        it("merges (replaces) the matching item when product already exists", () => {
            const prev = {
                wishlistItems: [
                    { product: "p1", price: 100 },
                    { product: "p2", price: 200 },
                ],
            };
            const updated = { product: "p1", price: 150 };
            const result = wishlistReducer(prev, {
                type: ADD_TO_WISHLIST,
                payload: updated,
            });
            expect(result.wishlistItems).toEqual([
                { product: "p1", price: 150 },
                { product: "p2", price: 200 },
            ]);
            expect(result.wishlistItems).toHaveLength(2);
        });
    });

    describe("REMOVE_FROM_WISHLIST", () => {
        it("filters out the item matching the payload product id", () => {
            const prev = { wishlistItems: [{ product: "p1" }, { product: "p2" }] };
            const result = wishlistReducer(prev, {
                type: REMOVE_FROM_WISHLIST,
                payload: "p1",
            });
            expect(result.wishlistItems).toEqual([{ product: "p2" }]);
        });
    });
});
