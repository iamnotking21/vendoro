import {
    newOrderReducer,
    myOrdersReducer,
    paymentStatusReducer,
    orderDetailsReducer,
    allOrdersReducer,
    orderReducer,
} from "./orderReducer";
import {
    NEW_ORDER_REQUEST,
    NEW_ORDER_SUCCESS,
    NEW_ORDER_FAIL,
    CLEAR_ERRORS,
    MY_ORDERS_FAIL,
    MY_ORDERS_SUCCESS,
    MY_ORDERS_REQUEST,
    PAYMENT_STATUS_REQUEST,
    PAYMENT_STATUS_SUCCESS,
    PAYMENT_STATUS_FAIL,
    ORDER_DETAILS_REQUEST,
    ORDER_DETAILS_SUCCESS,
    ORDER_DETAILS_FAIL,
    ORDER_STATUS_LIVE_UPDATE,
    ALL_ORDERS_REQUEST,
    ALL_ORDERS_SUCCESS,
    ALL_ORDERS_FAIL,
    UPDATE_ORDER_REQUEST,
    DELETE_ORDER_REQUEST,
    UPDATE_ORDER_SUCCESS,
    DELETE_ORDER_SUCCESS,
    UPDATE_ORDER_FAIL,
    DELETE_ORDER_FAIL,
    UPDATE_ORDER_RESET,
    DELETE_ORDER_RESET,
} from "../constants/orderConstants";

describe("newOrderReducer", () => {
    it("defaults to {}", () => {
        expect(newOrderReducer(undefined, { type: "@@INIT" })).toEqual({});
    });

    it("NEW_ORDER_REQUEST sets loading true", () => {
        expect(newOrderReducer({}, { type: NEW_ORDER_REQUEST })).toEqual({ loading: true });
    });

    it("NEW_ORDER_SUCCESS stores order", () => {
        const order = { _id: "o1" };
        expect(newOrderReducer({}, { type: NEW_ORDER_SUCCESS, payload: order })).toEqual({
            loading: false,
            order,
        });
    });

    it("NEW_ORDER_FAIL sets error", () => {
        expect(newOrderReducer({}, { type: NEW_ORDER_FAIL, payload: "err" })).toEqual({
            loading: false,
            error: "err",
        });
    });

    it("CLEAR_ERRORS nulls error", () => {
        expect(newOrderReducer({ error: "x" }, { type: CLEAR_ERRORS })).toEqual({ error: null });
    });
});

describe("myOrdersReducer", () => {
    it("defaults to { orders: [] }", () => {
        expect(myOrdersReducer(undefined, { type: "@@INIT" })).toEqual({ orders: [] });
    });

    it("MY_ORDERS_REQUEST sets loading true", () => {
        expect(myOrdersReducer({ orders: [] }, { type: MY_ORDERS_REQUEST })).toEqual({ loading: true });
    });

    it("MY_ORDERS_SUCCESS stores orders", () => {
        const payload = [{ _id: "o1" }];
        expect(myOrdersReducer({ orders: [] }, { type: MY_ORDERS_SUCCESS, payload })).toEqual({
            loading: false,
            orders: payload,
        });
    });

    it("MY_ORDERS_FAIL sets error", () => {
        expect(myOrdersReducer({ orders: [] }, { type: MY_ORDERS_FAIL, payload: "err" })).toEqual({
            loading: false,
            error: "err",
        });
    });

    it("CLEAR_ERRORS nulls error", () => {
        expect(myOrdersReducer({ orders: [], error: "x" }, { type: CLEAR_ERRORS })).toEqual({
            orders: [],
            error: null,
        });
    });
});

describe("paymentStatusReducer", () => {
    it("defaults to { txn: {} }", () => {
        expect(paymentStatusReducer(undefined, { type: "@@INIT" })).toEqual({ txn: {} });
    });

    it("PAYMENT_STATUS_REQUEST sets loading true", () => {
        expect(paymentStatusReducer({ txn: {} }, { type: PAYMENT_STATUS_REQUEST })).toEqual({
            loading: true,
        });
    });

    it("PAYMENT_STATUS_SUCCESS stores txn", () => {
        const txn = { status: "TXN_SUCCESS" };
        expect(paymentStatusReducer({ txn: {} }, { type: PAYMENT_STATUS_SUCCESS, payload: txn })).toEqual({
            loading: false,
            txn,
        });
    });

    it("PAYMENT_STATUS_FAIL sets error", () => {
        expect(paymentStatusReducer({ txn: {} }, { type: PAYMENT_STATUS_FAIL, payload: "err" })).toEqual({
            loading: false,
            error: "err",
        });
    });

    it("CLEAR_ERRORS nulls error", () => {
        expect(paymentStatusReducer({ txn: {}, error: "x" }, { type: CLEAR_ERRORS })).toEqual({
            txn: {},
            error: null,
        });
    });
});

describe("orderDetailsReducer", () => {
    it("defaults to { order: {} }", () => {
        expect(orderDetailsReducer(undefined, { type: "@@INIT" })).toEqual({ order: {} });
    });

    it("ORDER_DETAILS_REQUEST sets loading true", () => {
        expect(orderDetailsReducer({ order: {} }, { type: ORDER_DETAILS_REQUEST })).toEqual({
            loading: true,
        });
    });

    it("ORDER_DETAILS_SUCCESS stores order", () => {
        const order = { _id: "o1", orderStatus: "Processing" };
        expect(orderDetailsReducer({ order: {} }, { type: ORDER_DETAILS_SUCCESS, payload: order })).toEqual({
            loading: false,
            order,
        });
    });

    it("ORDER_DETAILS_FAIL sets error", () => {
        expect(orderDetailsReducer({ order: {} }, { type: ORDER_DETAILS_FAIL, payload: "err" })).toEqual({
            loading: false,
            error: "err",
        });
    });

    it("CLEAR_ERRORS nulls error", () => {
        expect(orderDetailsReducer({ order: {}, error: "x" }, { type: CLEAR_ERRORS })).toEqual({
            order: {},
            error: null,
        });
    });

    describe("ORDER_STATUS_LIVE_UPDATE (live patch branch)", () => {
        it("merges live status fields into the already-loaded order, preserving other fields", () => {
            const prev = {
                loading: false,
                order: {
                    _id: "o1",
                    orderStatus: "Processing",
                    shippedAt: undefined,
                    deliveredAt: undefined,
                    orderItems: [{ name: "Phone" }],
                    totalPrice: 999,
                },
            };
            const payload = {
                orderStatus: "Shipped",
                shippedAt: "2024-01-02T00:00:00.000Z",
                deliveredAt: undefined,
            };

            const result = orderDetailsReducer(prev, { type: ORDER_STATUS_LIVE_UPDATE, payload });

            // patched fields applied
            expect(result.order.orderStatus).toBe("Shipped");
            expect(result.order.shippedAt).toBe("2024-01-02T00:00:00.000Z");
            // untouched fields preserved
            expect(result.order.orderItems).toEqual([{ name: "Phone" }]);
            expect(result.order.totalPrice).toBe(999);
            expect(result.order._id).toBe("o1");
            // top-level state preserved
            expect(result.loading).toBe(false);
            // purity: previous order object not mutated
            expect(prev.order.orderStatus).toBe("Processing");
        });

        it("is effectively a no-op shape on the empty initial order (patches onto {})", () => {
            const payload = {
                orderStatus: "Delivered",
                shippedAt: "2024-01-02T00:00:00.000Z",
                deliveredAt: "2024-01-05T00:00:00.000Z",
            };
            const result = orderDetailsReducer({ order: {} }, { type: ORDER_STATUS_LIVE_UPDATE, payload });
            expect(result.order).toEqual({
                orderStatus: "Delivered",
                shippedAt: "2024-01-02T00:00:00.000Z",
                deliveredAt: "2024-01-05T00:00:00.000Z",
            });
        });
    });
});

describe("allOrdersReducer", () => {
    it("defaults to { orders: [] }", () => {
        expect(allOrdersReducer(undefined, { type: "@@INIT" })).toEqual({ orders: [] });
    });

    it("ALL_ORDERS_REQUEST sets loading true", () => {
        expect(allOrdersReducer({ orders: [] }, { type: ALL_ORDERS_REQUEST })).toEqual({ loading: true });
    });

    it("ALL_ORDERS_SUCCESS stores orders", () => {
        const payload = [{ _id: "o1" }];
        expect(allOrdersReducer({ orders: [] }, { type: ALL_ORDERS_SUCCESS, payload })).toEqual({
            loading: false,
            orders: payload,
        });
    });

    it("ALL_ORDERS_FAIL sets error", () => {
        expect(allOrdersReducer({ orders: [] }, { type: ALL_ORDERS_FAIL, payload: "err" })).toEqual({
            loading: false,
            error: "err",
        });
    });

    it("CLEAR_ERRORS nulls error", () => {
        expect(allOrdersReducer({ orders: [], error: "x" }, { type: CLEAR_ERRORS })).toEqual({
            orders: [],
            error: null,
        });
    });
});

describe("orderReducer (update/delete)", () => {
    it("defaults to {}", () => {
        expect(orderReducer(undefined, { type: "@@INIT" })).toEqual({});
    });

    it.each([UPDATE_ORDER_REQUEST, DELETE_ORDER_REQUEST])("%s sets loading true", (type) => {
        expect(orderReducer({}, { type })).toEqual({ loading: true });
    });

    it("UPDATE_ORDER_SUCCESS sets isUpdated", () => {
        expect(orderReducer({}, { type: UPDATE_ORDER_SUCCESS, payload: true })).toEqual({
            loading: false,
            isUpdated: true,
        });
    });

    it("DELETE_ORDER_SUCCESS sets isDeleted", () => {
        expect(orderReducer({}, { type: DELETE_ORDER_SUCCESS, payload: true })).toEqual({
            loading: false,
            isDeleted: true,
        });
    });

    it.each([UPDATE_ORDER_FAIL, DELETE_ORDER_FAIL])("%s sets error", (type) => {
        expect(orderReducer({}, { type, payload: "err" })).toEqual({
            loading: false,
            error: "err",
        });
    });

    it("UPDATE_ORDER_RESET flips isUpdated to false", () => {
        expect(orderReducer({ isUpdated: true }, { type: UPDATE_ORDER_RESET })).toEqual({
            isUpdated: false,
        });
    });

    it("DELETE_ORDER_RESET flips isDeleted to false", () => {
        expect(orderReducer({ isDeleted: true }, { type: DELETE_ORDER_RESET })).toEqual({
            isDeleted: false,
        });
    });

    it("CLEAR_ERRORS nulls error", () => {
        expect(orderReducer({ error: "x" }, { type: CLEAR_ERRORS })).toEqual({ error: null });
    });
});
