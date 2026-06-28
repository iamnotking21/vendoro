import { saveForLaterReducer } from "./saveForLaterReducer";
import {
    SAVE_FOR_LATER,
    REMOVE_FROM_SAVE_FOR_LATER,
} from "../constants/saveForLaterConstants";

describe("saveForLaterReducer", () => {
    it("returns the documented initial state by default", () => {
        expect(saveForLaterReducer(undefined, { type: "@@INIT" })).toEqual({
            saveForLaterItems: [],
        });
    });

    it("returns state unchanged for an unknown action", () => {
        const state = { saveForLaterItems: [{ product: "p1" }] };
        expect(saveForLaterReducer(state, { type: "NOPE" })).toBe(state);
    });

    describe("SAVE_FOR_LATER", () => {
        it("appends a new item when product not present", () => {
            const item = { product: "p1", name: "Phone" };
            const result = saveForLaterReducer(
                { saveForLaterItems: [] },
                { type: SAVE_FOR_LATER, payload: item }
            );
            expect(result.saveForLaterItems).toEqual([item]);
        });

        it("merges (replaces) the matching item when product already exists", () => {
            const prev = {
                saveForLaterItems: [
                    { product: "p1", quantity: 1 },
                    { product: "p2", quantity: 1 },
                ],
            };
            const updated = { product: "p1", quantity: 9 };
            const result = saveForLaterReducer(prev, {
                type: SAVE_FOR_LATER,
                payload: updated,
            });
            expect(result.saveForLaterItems).toEqual([
                { product: "p1", quantity: 9 },
                { product: "p2", quantity: 1 },
            ]);
            expect(result.saveForLaterItems).toHaveLength(2);
        });
    });

    describe("REMOVE_FROM_SAVE_FOR_LATER", () => {
        it("filters out the item matching the payload product id", () => {
            const prev = {
                saveForLaterItems: [{ product: "p1" }, { product: "p2" }],
            };
            const result = saveForLaterReducer(prev, {
                type: REMOVE_FROM_SAVE_FOR_LATER,
                payload: "p2",
            });
            expect(result.saveForLaterItems).toEqual([{ product: "p1" }]);
        });
    });
});
