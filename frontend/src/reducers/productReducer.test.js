import {
    productsReducer,
    productDetailsReducer,
    newReviewReducer,
    newProductReducer,
    productReducer,
    productReviewsReducer,
    reviewReducer,
} from "./productReducer";
import {
    ADMIN_PRODUCTS_FAIL,
    ADMIN_PRODUCTS_REQUEST,
    ADMIN_PRODUCTS_SUCCESS,
    ALL_PRODUCTS_FAIL,
    ALL_PRODUCTS_REQUEST,
    ALL_PRODUCTS_SUCCESS,
    CLEAR_ERRORS,
    DELETE_PRODUCT_FAIL,
    DELETE_PRODUCT_REQUEST,
    DELETE_PRODUCT_RESET,
    DELETE_PRODUCT_SUCCESS,
    NEW_PRODUCT_FAIL,
    NEW_PRODUCT_REQUEST,
    NEW_PRODUCT_RESET,
    NEW_PRODUCT_SUCCESS,
    NEW_REVIEW_FAIL,
    NEW_REVIEW_REQUEST,
    NEW_REVIEW_RESET,
    NEW_REVIEW_SUCCESS,
    PRODUCT_DETAILS_FAIL,
    PRODUCT_DETAILS_REQUEST,
    PRODUCT_DETAILS_SUCCESS,
    UPDATE_PRODUCT_FAIL,
    UPDATE_PRODUCT_REQUEST,
    UPDATE_PRODUCT_RESET,
    UPDATE_PRODUCT_SUCCESS,
    REMOVE_PRODUCT_DETAILS,
    ALL_REVIEWS_REQUEST,
    ALL_REVIEWS_SUCCESS,
    ALL_REVIEWS_FAIL,
    DELETE_REVIEW_REQUEST,
    DELETE_REVIEW_SUCCESS,
    DELETE_REVIEW_RESET,
    DELETE_REVIEW_FAIL,
    SLIDER_PRODUCTS_FAIL,
    SLIDER_PRODUCTS_REQUEST,
    SLIDER_PRODUCTS_SUCCESS,
} from "../constants/productConstants";

describe("productsReducer", () => {
    it("defaults to { products: [] }", () => {
        expect(productsReducer(undefined, { type: "@@INIT" })).toEqual({ products: [] });
    });

    it.each([ALL_PRODUCTS_REQUEST, ADMIN_PRODUCTS_REQUEST, SLIDER_PRODUCTS_REQUEST])(
        "%s -> loading true and empty products",
        (type) => {
            expect(productsReducer({ products: [1] }, { type })).toEqual({
                loading: true,
                products: [],
            });
        }
    );

    it("ALL_PRODUCTS_SUCCESS maps full paged payload", () => {
        const payload = {
            products: [{ _id: "p1" }],
            productsCount: 10,
            resultPerPage: 8,
            filteredProductsCount: 5,
        };
        expect(productsReducer({ products: [] }, { type: ALL_PRODUCTS_SUCCESS, payload })).toEqual({
            loading: false,
            products: [{ _id: "p1" }],
            productsCount: 10,
            resultPerPage: 8,
            filteredProductsCount: 5,
        });
    });

    it.each([ADMIN_PRODUCTS_SUCCESS, SLIDER_PRODUCTS_SUCCESS])(
        "%s maps payload array directly to products",
        (type) => {
            const payload = [{ _id: "p1" }, { _id: "p2" }];
            expect(productsReducer({ products: [] }, { type, payload })).toEqual({
                loading: false,
                products: payload,
            });
        }
    );

    it.each([ALL_PRODUCTS_FAIL, ADMIN_PRODUCTS_FAIL, SLIDER_PRODUCTS_FAIL])(
        "%s sets error and loading false",
        (type) => {
            expect(productsReducer({ products: [] }, { type, payload: "boom" })).toEqual({
                loading: false,
                error: "boom",
            });
        }
    );

    it("CLEAR_ERRORS nulls error and keeps the rest of state", () => {
        expect(
            productsReducer({ products: [1], error: "x" }, { type: CLEAR_ERRORS })
        ).toEqual({ products: [1], error: null });
    });
});

describe("productDetailsReducer", () => {
    it("defaults to { product: {} }", () => {
        expect(productDetailsReducer(undefined, { type: "@@INIT" })).toEqual({ product: {} });
    });

    it("PRODUCT_DETAILS_REQUEST sets loading true and keeps state", () => {
        expect(
            productDetailsReducer({ product: { _id: "p1" } }, { type: PRODUCT_DETAILS_REQUEST })
        ).toEqual({ product: { _id: "p1" }, loading: true });
    });

    it("PRODUCT_DETAILS_SUCCESS stores product and clears loading", () => {
        expect(
            productDetailsReducer({ product: {} }, { type: PRODUCT_DETAILS_SUCCESS, payload: { _id: "p1" } })
        ).toEqual({ loading: false, product: { _id: "p1" } });
    });

    it("PRODUCT_DETAILS_FAIL sets error", () => {
        expect(
            productDetailsReducer({ product: {} }, { type: PRODUCT_DETAILS_FAIL, payload: "err" })
        ).toEqual({ loading: false, error: "err" });
    });

    it("REMOVE_PRODUCT_DETAILS resets product to empty object", () => {
        expect(
            productDetailsReducer({ product: { _id: "p1" }, loading: false }, { type: REMOVE_PRODUCT_DETAILS })
        ).toEqual({ product: {}, loading: false });
    });

    it("CLEAR_ERRORS nulls error", () => {
        expect(
            productDetailsReducer({ product: {}, error: "x" }, { type: CLEAR_ERRORS })
        ).toEqual({ product: {}, error: null });
    });
});

describe("newReviewReducer", () => {
    it("defaults to {}", () => {
        expect(newReviewReducer(undefined, { type: "@@INIT" })).toEqual({});
    });

    it("NEW_REVIEW_REQUEST sets loading true", () => {
        expect(newReviewReducer({}, { type: NEW_REVIEW_REQUEST })).toEqual({ loading: true });
    });

    it("NEW_REVIEW_SUCCESS stores success payload", () => {
        expect(newReviewReducer({}, { type: NEW_REVIEW_SUCCESS, payload: true })).toEqual({
            loading: false,
            success: true,
        });
    });

    it("NEW_REVIEW_FAIL sets error", () => {
        expect(newReviewReducer({}, { type: NEW_REVIEW_FAIL, payload: "err" })).toEqual({
            loading: false,
            error: "err",
        });
    });

    it("NEW_REVIEW_RESET flips success to false", () => {
        expect(newReviewReducer({ success: true }, { type: NEW_REVIEW_RESET })).toEqual({
            success: false,
        });
    });

    it("CLEAR_ERRORS nulls error", () => {
        expect(newReviewReducer({ error: "x" }, { type: CLEAR_ERRORS })).toEqual({ error: null });
    });
});

describe("newProductReducer", () => {
    it("defaults to { product: {} }", () => {
        expect(newProductReducer(undefined, { type: "@@INIT" })).toEqual({ product: {} });
    });

    it("NEW_PRODUCT_REQUEST sets loading true", () => {
        expect(newProductReducer({ product: {} }, { type: NEW_PRODUCT_REQUEST })).toEqual({
            product: {},
            loading: true,
        });
    });

    it("NEW_PRODUCT_SUCCESS maps success and product from payload", () => {
        const payload = { success: true, product: { _id: "p1" } };
        expect(newProductReducer({ product: {} }, { type: NEW_PRODUCT_SUCCESS, payload })).toEqual({
            loading: false,
            success: true,
            product: { _id: "p1" },
        });
    });

    it("NEW_PRODUCT_FAIL sets error", () => {
        expect(newProductReducer({ product: {} }, { type: NEW_PRODUCT_FAIL, payload: "err" })).toEqual({
            product: {},
            loading: false,
            error: "err",
        });
    });

    it("NEW_PRODUCT_RESET flips success to false", () => {
        expect(newProductReducer({ product: {}, success: true }, { type: NEW_PRODUCT_RESET })).toEqual({
            product: {},
            success: false,
        });
    });

    it("CLEAR_ERRORS nulls error", () => {
        expect(newProductReducer({ product: {}, error: "x" }, { type: CLEAR_ERRORS })).toEqual({
            product: {},
            error: null,
        });
    });
});

describe("productReducer (update/delete)", () => {
    it("defaults to {}", () => {
        expect(productReducer(undefined, { type: "@@INIT" })).toEqual({});
    });

    it.each([UPDATE_PRODUCT_REQUEST, DELETE_PRODUCT_REQUEST])("%s sets loading true", (type) => {
        expect(productReducer({}, { type })).toEqual({ loading: true });
    });

    it("UPDATE_PRODUCT_SUCCESS sets isUpdated", () => {
        expect(productReducer({}, { type: UPDATE_PRODUCT_SUCCESS, payload: true })).toEqual({
            loading: false,
            isUpdated: true,
        });
    });

    it("DELETE_PRODUCT_SUCCESS sets isDeleted", () => {
        expect(productReducer({}, { type: DELETE_PRODUCT_SUCCESS, payload: true })).toEqual({
            loading: false,
            isDeleted: true,
        });
    });

    it.each([UPDATE_PRODUCT_FAIL, DELETE_PRODUCT_FAIL])("%s sets error", (type) => {
        expect(productReducer({}, { type, payload: "err" })).toEqual({
            loading: false,
            error: "err",
        });
    });

    it("UPDATE_PRODUCT_RESET flips isUpdated to false", () => {
        expect(productReducer({ isUpdated: true }, { type: UPDATE_PRODUCT_RESET })).toEqual({
            isUpdated: false,
        });
    });

    it("DELETE_PRODUCT_RESET flips isDeleted to false", () => {
        expect(productReducer({ isDeleted: true }, { type: DELETE_PRODUCT_RESET })).toEqual({
            isDeleted: false,
        });
    });

    it("CLEAR_ERRORS nulls error", () => {
        expect(productReducer({ error: "x" }, { type: CLEAR_ERRORS })).toEqual({ error: null });
    });
});

describe("productReviewsReducer", () => {
    it("defaults to { reviews: [] }", () => {
        expect(productReviewsReducer(undefined, { type: "@@INIT" })).toEqual({ reviews: [] });
    });

    it("ALL_REVIEWS_REQUEST sets loading true", () => {
        expect(productReviewsReducer({ reviews: [] }, { type: ALL_REVIEWS_REQUEST })).toEqual({
            reviews: [],
            loading: true,
        });
    });

    it("ALL_REVIEWS_SUCCESS stores reviews", () => {
        const payload = [{ _id: "r1" }];
        expect(productReviewsReducer({ reviews: [] }, { type: ALL_REVIEWS_SUCCESS, payload })).toEqual({
            loading: false,
            reviews: payload,
        });
    });

    it("ALL_REVIEWS_FAIL sets error", () => {
        expect(productReviewsReducer({ reviews: [] }, { type: ALL_REVIEWS_FAIL, payload: "err" })).toEqual({
            reviews: [],
            loading: false,
            error: "err",
        });
    });

    it("CLEAR_ERRORS nulls error", () => {
        expect(productReviewsReducer({ reviews: [], error: "x" }, { type: CLEAR_ERRORS })).toEqual({
            reviews: [],
            error: null,
        });
    });
});

describe("reviewReducer", () => {
    it("defaults to {}", () => {
        expect(reviewReducer(undefined, { type: "@@INIT" })).toEqual({});
    });

    it("DELETE_REVIEW_REQUEST sets loading true", () => {
        expect(reviewReducer({}, { type: DELETE_REVIEW_REQUEST })).toEqual({ loading: true });
    });

    it("DELETE_REVIEW_SUCCESS sets isDeleted", () => {
        expect(reviewReducer({}, { type: DELETE_REVIEW_SUCCESS, payload: true })).toEqual({
            loading: false,
            isDeleted: true,
        });
    });

    it("DELETE_REVIEW_FAIL sets error", () => {
        expect(reviewReducer({}, { type: DELETE_REVIEW_FAIL, payload: "err" })).toEqual({
            loading: false,
            error: "err",
        });
    });

    it("DELETE_REVIEW_RESET flips isDeleted to false", () => {
        expect(reviewReducer({ isDeleted: true }, { type: DELETE_REVIEW_RESET })).toEqual({
            isDeleted: false,
        });
    });

    it("CLEAR_ERRORS nulls error", () => {
        expect(reviewReducer({ error: "x" }, { type: CLEAR_ERRORS })).toEqual({ error: null });
    });
});
