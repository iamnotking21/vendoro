import {
    userReducer,
    profileReducer,
    forgotPasswordReducer,
    allUsersReducer,
    userDetailsReducer,
} from "./userReducer";
import {
    LOGIN_USER_REQUEST,
    LOGIN_USER_SUCCESS,
    LOGIN_USER_FAIL,
    REGISTER_USER_REQUEST,
    REGISTER_USER_SUCCESS,
    REGISTER_USER_FAIL,
    LOAD_USER_REQUEST,
    LOAD_USER_SUCCESS,
    LOAD_USER_FAIL,
    LOGOUT_USER_SUCCESS,
    LOGOUT_USER_FAIL,
    UPDATE_PROFILE_REQUEST,
    UPDATE_PROFILE_SUCCESS,
    UPDATE_PROFILE_RESET,
    UPDATE_PROFILE_FAIL,
    CLEAR_ERRORS,
    FORGOT_PASSWORD_REQUEST,
    RESET_PASSWORD_REQUEST,
    FORGOT_PASSWORD_SUCCESS,
    RESET_PASSWORD_SUCCESS,
    FORGOT_PASSWORD_FAIL,
    RESET_PASSWORD_FAIL,
    UPDATE_PASSWORD_REQUEST,
    UPDATE_PASSWORD_SUCCESS,
    UPDATE_PASSWORD_FAIL,
    UPDATE_PASSWORD_RESET,
    ALL_USERS_REQUEST,
    ALL_USERS_SUCCESS,
    ALL_USERS_FAIL,
    USER_DETAILS_REQUEST,
    USER_DETAILS_SUCCESS,
    USER_DETAILS_FAIL,
    UPDATE_USER_REQUEST,
    UPDATE_USER_SUCCESS,
    UPDATE_USER_RESET,
    UPDATE_USER_FAIL,
    DELETE_USER_REQUEST,
    DELETE_USER_SUCCESS,
    DELETE_USER_RESET,
    DELETE_USER_FAIL,
    REMOVE_USER_DETAILS,
} from "../constants/userConstants";

describe("userReducer", () => {
    it("defaults to { user: {} }", () => {
        expect(userReducer(undefined, { type: "@@INIT" })).toEqual({ user: {} });
    });

    it.each([LOGIN_USER_REQUEST, REGISTER_USER_REQUEST, LOAD_USER_REQUEST])(
        "%s -> loading true, not authenticated",
        (type) => {
            expect(userReducer({ user: {} }, { type })).toEqual({
                loading: true,
                isAuthenticated: false,
            });
        }
    );

    it.each([LOGIN_USER_SUCCESS, REGISTER_USER_SUCCESS, LOAD_USER_SUCCESS])(
        "%s -> authenticated with user payload",
        (type) => {
            const user = { _id: "u1", name: "Sam" };
            expect(userReducer({ user: {} }, { type, payload: user })).toEqual({
                loading: false,
                isAuthenticated: true,
                user,
            });
        }
    );

    it("LOGOUT_USER_SUCCESS clears user and auth", () => {
        expect(userReducer({ user: { _id: "u1" }, isAuthenticated: true }, { type: LOGOUT_USER_SUCCESS })).toEqual({
            loading: false,
            user: null,
            isAuthenticated: false,
        });
    });

    it.each([LOGIN_USER_FAIL, REGISTER_USER_FAIL])("%s sets error and nulls user", (type) => {
        expect(userReducer({ user: {} }, { type, payload: "bad creds" })).toEqual({
            loading: false,
            isAuthenticated: false,
            user: null,
            error: "bad creds",
        });
    });

    it("LOAD_USER_FAIL sets error and nulls user", () => {
        expect(userReducer({ user: {} }, { type: LOAD_USER_FAIL, payload: "expired" })).toEqual({
            loading: false,
            isAuthenticated: false,
            user: null,
            error: "expired",
        });
    });

    it("LOGOUT_USER_FAIL sets error and keeps state", () => {
        expect(
            userReducer({ user: { _id: "u1" } }, { type: LOGOUT_USER_FAIL, payload: "err" })
        ).toEqual({ user: { _id: "u1" }, loading: false, error: "err" });
    });

    it("CLEAR_ERRORS nulls error", () => {
        expect(userReducer({ user: {}, error: "x" }, { type: CLEAR_ERRORS })).toEqual({
            user: {},
            error: null,
        });
    });
});

describe("profileReducer", () => {
    it("defaults to {}", () => {
        expect(profileReducer(undefined, { type: "@@INIT" })).toEqual({});
    });

    it.each([UPDATE_PROFILE_REQUEST, UPDATE_PASSWORD_REQUEST, UPDATE_USER_REQUEST, DELETE_USER_REQUEST])(
        "%s sets loading true",
        (type) => {
            expect(profileReducer({}, { type })).toEqual({ loading: true });
        }
    );

    it.each([UPDATE_PROFILE_SUCCESS, UPDATE_PASSWORD_SUCCESS, UPDATE_USER_SUCCESS])(
        "%s sets isUpdated",
        (type) => {
            expect(profileReducer({}, { type, payload: true })).toEqual({
                loading: false,
                isUpdated: true,
            });
        }
    );

    it("DELETE_USER_SUCCESS sets isDeleted", () => {
        expect(profileReducer({}, { type: DELETE_USER_SUCCESS, payload: true })).toEqual({
            loading: false,
            isDeleted: true,
        });
    });

    it.each([UPDATE_PROFILE_FAIL, UPDATE_PASSWORD_FAIL, UPDATE_USER_FAIL, DELETE_USER_FAIL])(
        "%s sets error",
        (type) => {
            expect(profileReducer({}, { type, payload: "err" })).toEqual({
                loading: false,
                error: "err",
            });
        }
    );

    it.each([UPDATE_PROFILE_RESET, UPDATE_PASSWORD_RESET, UPDATE_USER_RESET])(
        "%s flips isUpdated to false",
        (type) => {
            expect(profileReducer({ isUpdated: true }, { type })).toEqual({ isUpdated: false });
        }
    );

    it("DELETE_USER_RESET flips isDeleted to false", () => {
        expect(profileReducer({ isDeleted: true }, { type: DELETE_USER_RESET })).toEqual({
            isDeleted: false,
        });
    });

    it("CLEAR_ERRORS nulls error", () => {
        expect(profileReducer({ error: "x" }, { type: CLEAR_ERRORS })).toEqual({ error: null });
    });
});

describe("forgotPasswordReducer", () => {
    it("defaults to {}", () => {
        expect(forgotPasswordReducer(undefined, { type: "@@INIT" })).toEqual({});
    });

    it.each([FORGOT_PASSWORD_REQUEST, RESET_PASSWORD_REQUEST])("%s sets loading true", (type) => {
        expect(forgotPasswordReducer({}, { type })).toEqual({ loading: true });
    });

    it("FORGOT_PASSWORD_SUCCESS stores message", () => {
        expect(forgotPasswordReducer({}, { type: FORGOT_PASSWORD_SUCCESS, payload: "sent" })).toEqual({
            loading: false,
            message: "sent",
        });
    });

    it("RESET_PASSWORD_SUCCESS stores success", () => {
        expect(forgotPasswordReducer({}, { type: RESET_PASSWORD_SUCCESS, payload: true })).toEqual({
            loading: false,
            success: true,
        });
    });

    it.each([FORGOT_PASSWORD_FAIL, RESET_PASSWORD_FAIL])("%s sets error", (type) => {
        expect(forgotPasswordReducer({}, { type, payload: "err" })).toEqual({
            loading: false,
            error: "err",
        });
    });

    it("CLEAR_ERRORS nulls error", () => {
        expect(forgotPasswordReducer({ error: "x" }, { type: CLEAR_ERRORS })).toEqual({ error: null });
    });
});

describe("allUsersReducer", () => {
    it("defaults to { users: [] }", () => {
        expect(allUsersReducer(undefined, { type: "@@INIT" })).toEqual({ users: [] });
    });

    it("ALL_USERS_REQUEST sets loading true", () => {
        expect(allUsersReducer({ users: [] }, { type: ALL_USERS_REQUEST })).toEqual({
            users: [],
            loading: true,
        });
    });

    it("ALL_USERS_SUCCESS stores users", () => {
        const payload = [{ _id: "u1" }];
        expect(allUsersReducer({ users: [] }, { type: ALL_USERS_SUCCESS, payload })).toEqual({
            users: payload,
            loading: false,
        });
    });

    it("ALL_USERS_FAIL sets error", () => {
        expect(allUsersReducer({ users: [] }, { type: ALL_USERS_FAIL, payload: "err" })).toEqual({
            users: [],
            loading: false,
            error: "err",
        });
    });

    it("CLEAR_ERRORS nulls error", () => {
        expect(allUsersReducer({ users: [], error: "x" }, { type: CLEAR_ERRORS })).toEqual({
            users: [],
            error: null,
        });
    });
});

describe("userDetailsReducer", () => {
    it("defaults to { user: {} }", () => {
        expect(userDetailsReducer(undefined, { type: "@@INIT" })).toEqual({ user: {} });
    });

    it("USER_DETAILS_REQUEST sets loading true", () => {
        expect(userDetailsReducer({ user: {} }, { type: USER_DETAILS_REQUEST })).toEqual({
            user: {},
            loading: true,
        });
    });

    it("USER_DETAILS_SUCCESS stores user", () => {
        const user = { _id: "u1", name: "Sam" };
        expect(userDetailsReducer({ user: {} }, { type: USER_DETAILS_SUCCESS, payload: user })).toEqual({
            user,
            loading: false,
        });
    });

    it("USER_DETAILS_FAIL sets error", () => {
        expect(userDetailsReducer({ user: {} }, { type: USER_DETAILS_FAIL, payload: "err" })).toEqual({
            user: {},
            loading: false,
            error: "err",
        });
    });

    it("REMOVE_USER_DETAILS resets user to empty object", () => {
        expect(
            userDetailsReducer({ user: { _id: "u1" } }, { type: REMOVE_USER_DETAILS })
        ).toEqual({ user: {} });
    });

    it("CLEAR_ERRORS nulls error", () => {
        expect(userDetailsReducer({ user: {}, error: "x" }, { type: CLEAR_ERRORS })).toEqual({
            user: {},
            error: null,
        });
    });
});
