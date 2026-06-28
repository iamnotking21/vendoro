import { post } from "./paytmForm";

// Only `post` is exported from paytmForm.js. The helpers (isObj, isDate,
// stringifyValue, buildForm) are module-private, so they are exercised here
// through `post`'s observable DOM output rather than directly.

describe("post (paytm form builder + submit)", () => {
    let submitSpy;
    let capturedForm;

    beforeEach(() => {
        capturedForm = null;
        // Spy on submit to avoid a real navigation; capture the form element
        // while it is still populated (post() removes it after submitting).
        submitSpy = jest
            .spyOn(HTMLFormElement.prototype, "submit")
            .mockImplementation(function mockSubmit() {
                capturedForm = this;
            });
    });

    afterEach(() => {
        submitSpy.mockRestore();
        document.body.innerHTML = "";
    });

    it("submits exactly one form", () => {
        post({ action: "https://securegw.paytm.in", params: { ORDER_ID: "OID1" } });
        expect(submitSpy).toHaveBeenCalledTimes(1);
    });

    it("builds a POST form pointed at the given action", () => {
        post({ action: "https://securegw.paytm.in/order/process", params: { ORDER_ID: "OID1" } });
        expect(capturedForm.getAttribute("method")).toBe("post");
        expect(capturedForm.getAttribute("action")).toBe("https://securegw.paytm.in/order/process");
    });

    it("appends one hidden input per param with name/value set", () => {
        post({
            action: "https://securegw.paytm.in",
            params: {
                ORDER_ID: "OID1",
                TXN_AMOUNT: "100.00",
                CALLBACK_URL: "https://callback",
            },
        });
        const inputs = capturedForm.querySelectorAll("input");
        expect(inputs).toHaveLength(3);
        inputs.forEach((input) => expect(input.getAttribute("type")).toBe("hidden"));

        const byName = {};
        inputs.forEach((i) => (byName[i.getAttribute("name")] = i.getAttribute("value")));
        expect(byName).toEqual({
            ORDER_ID: "OID1",
            TXN_AMOUNT: "100.00",
            CALLBACK_URL: "https://callback",
        });
    });

    it("JSON-stringifies plain object param values", () => {
        post({
            action: "https://securegw.paytm.in",
            params: { meta: { a: 1, b: 2 } },
        });
        const input = capturedForm.querySelector('input[name="meta"]');
        expect(input.getAttribute("value")).toBe(JSON.stringify({ a: 1, b: 2 }));
    });

    it("does NOT JSON-stringify Date values (isDate branch)", () => {
        const d = new Date("2024-01-01T00:00:00.000Z");
        post({
            action: "https://securegw.paytm.in",
            params: { ts: d },
        });
        const input = capturedForm.querySelector('input[name="ts"]');
        // setAttribute coerces the Date via toString, not via JSON.stringify
        expect(input.getAttribute("value")).toBe(d.toString());
    });

    it("removes the form from the document after submitting (no leftover nodes)", () => {
        post({ action: "https://securegw.paytm.in", params: { ORDER_ID: "OID1" } });
        expect(document.body.querySelectorAll("form")).toHaveLength(0);
        expect(capturedForm.parentNode).toBeNull();
    });
});
