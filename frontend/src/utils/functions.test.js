import {
    getDiscount,
    getDeliveryDate,
    formatDate,
    getRandomProducts,
} from "./functions";

describe("getDiscount", () => {
    it("computes a whole-number percentage discount as a string", () => {
        expect(getDiscount(80, 100)).toBe("20");
    });

    it("rounds the percentage to the nearest integer (round up)", () => {
        // (3-1)/3 * 100 = 66.66... -> "67"
        expect(getDiscount(1, 3)).toBe("67");
    });

    it("rounds the percentage to the nearest integer (round down)", () => {
        // (3-2)/3 * 100 = 33.33... -> "33"
        expect(getDiscount(2, 3)).toBe("33");
    });

    it("returns '0' when price equals cuttedPrice (no discount)", () => {
        expect(getDiscount(100, 100)).toBe("0");
    });

    it("edge: a cuttedPrice of 0 yields a non-finite string (documents current behavior)", () => {
        // (0 - 50) / 0 -> -Infinity -> (-Infinity).toFixed() === "-Infinity"
        expect(getDiscount(50, 0)).toBe("-Infinity");
    });
});

describe("getDeliveryDate", () => {
    beforeEach(() => {
        jest.useFakeTimers().setSystemTime(new Date("2024-01-01"));
    });
    afterEach(() => {
        jest.useRealTimers();
    });

    it("returns the date 7 days ahead, formatted as 'Day, DD Mon'", () => {
        // 2024-01-01 + 7 days = 2024-01-08 (a Monday). The +7d is a pure
        // 7*24h instant shift (no DST in early January), so this is TZ-independent.
        expect(getDeliveryDate()).toBe("Mon, 08 Jan");
    });
});

describe("formatDate", () => {
    it("formats an ISO date to 'Day, DD Mon YYYY' (first 16 chars of toUTCString)", () => {
        expect(formatDate("2024-01-08T10:30:00.000Z")).toBe("Mon, 08 Jan 2024");
    });
});

describe("getRandomProducts", () => {
    let randomSpy;
    beforeEach(() => {
        // Deterministic comparator: () => 0.5 - 0.5 === 0 -> order preserved
        randomSpy = jest.spyOn(global.Math, "random").mockReturnValue(0.5);
    });
    afterEach(() => {
        randomSpy.mockRestore();
    });

    const source = () => [
        { _id: "p1" },
        { _id: "p2" },
        { _id: "p3" },
        { _id: "p4" },
    ];

    it("returns at most n items", () => {
        expect(getRandomProducts(source(), 2)).toHaveLength(2);
    });

    it("returns the whole array when n exceeds its length", () => {
        const arr = source();
        expect(getRandomProducts(arr, 10)).toHaveLength(arr.length);
    });

    it("does not mutate the source array", () => {
        const arr = source();
        const snapshot = source();
        getRandomProducts(arr, 2);
        expect(arr).toEqual(snapshot);
    });

    it("returns a new array reference (copy), not the source", () => {
        const arr = source();
        expect(getRandomProducts(arr, arr.length)).not.toBe(arr);
    });
});
