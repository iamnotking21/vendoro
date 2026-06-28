const SearchFeatures = require('../../utils/searchFeatures');

// A fake mongoose query-builder. Every chainable method returns the same stub
// and records the argument it was called with, mirroring how productController
// chains .find().limit().skip() on a real Mongoose Query.
function makeQueryStub() {
    const stub = {};
    stub.find = jest.fn(function (arg) { return stub; });
    stub.limit = jest.fn(function (n) { return stub; });
    stub.skip = jest.fn(function (n) { return stub; });
    return stub;
}

describe('SearchFeatures.search()', () => {
    it('builds a $text query when a keyword is present', () => {
        const stub = makeQueryStub();
        const sf = new SearchFeatures(stub, { keyword: 'phone' });

        const returned = sf.search();

        expect(stub.find).toHaveBeenCalledTimes(1);
        expect(stub.find).toHaveBeenCalledWith({ $text: { $search: 'phone' } });
        // search() is chainable: returns the SearchFeatures instance, not the query
        expect(returned).toBe(sf);
        expect(sf.query).toBe(stub);
    });

    it('passes an empty filter when no keyword is present', () => {
        const stub = makeQueryStub();
        const sf = new SearchFeatures(stub, {});

        sf.search();

        expect(stub.find).toHaveBeenCalledWith({});
    });
});

describe('SearchFeatures.filter()', () => {
    it('strips keyword, page and limit before filtering', () => {
        const stub = makeQueryStub();
        const sf = new SearchFeatures(stub, {
            keyword: 'phone',
            page: '2',
            limit: '10',
            category: 'Electronics',
        });

        sf.filter();

        expect(stub.find).toHaveBeenCalledTimes(1);
        expect(stub.find).toHaveBeenCalledWith({ category: 'Electronics' });
    });

    it('converts gt/gte/lt/lte operators into their Mongo $-prefixed form', () => {
        const stub = makeQueryStub();
        const sf = new SearchFeatures(stub, {
            price: { gte: '100', lte: '500' },
            ratings: { gt: '4' },
        });

        sf.filter();

        expect(stub.find).toHaveBeenCalledWith({
            price: { $gte: '100', $lte: '500' },
            ratings: { $gt: '4' },
        });
    });

    it('does not mutate the original queryString object', () => {
        const stub = makeQueryStub();
        const queryString = { keyword: 'tv', category: 'Electronics' };
        const sf = new SearchFeatures(stub, queryString);

        sf.filter();

        // filter copies queryString; the caller's object keeps its keyword
        expect(queryString).toEqual({ keyword: 'tv', category: 'Electronics' });
    });
});

describe('SearchFeatures.pagination()', () => {
    it('skips (page-1)*resultPerPage documents and limits to resultPerPage', () => {
        const stub = makeQueryStub();
        const sf = new SearchFeatures(stub, { page: '3' });

        const returned = sf.pagination(10);

        expect(stub.limit).toHaveBeenCalledWith(10);
        expect(stub.skip).toHaveBeenCalledWith(20); // 10 * (3 - 1)
        expect(returned).toBe(sf);
    });

    it('defaults to page 1 (skip 0) when no page is supplied', () => {
        const stub = makeQueryStub();
        const sf = new SearchFeatures(stub, {});

        sf.pagination(12);

        expect(stub.limit).toHaveBeenCalledWith(12);
        expect(stub.skip).toHaveBeenCalledWith(0);
    });
});
