const dns = require('dns');
const { isPrivateIp, parseOg, safeLookup } = require('../../utils/linkPreview');

// P3 link-preview SSRF guard (the security-critical core) + the OG parser.

describe('isPrivateIp — blocks private/reserved, allows public', () => {
    const priv = ['10.0.0.1', '127.0.0.1', '169.254.169.254', '172.16.0.1', '172.31.255.255',
        '192.168.1.1', '100.64.0.1', '0.0.0.0', '224.0.0.1', '::1', '::', 'fc00::1', 'fd12::1',
        'fe80::1', '::ffff:127.0.0.1', '::ffff:10.1.2.3', 'not-an-ip', ''];
    const pub = ['8.8.8.8', '1.1.1.1', '172.32.0.1', '93.184.216.34', '2606:4700:4700::1111'];

    it.each(priv)('blocks %s', (ip) => expect(isPrivateIp(ip)).toBe(true));
    it.each(pub)('allows %s', (ip) => expect(isPrivateIp(ip)).toBe(false));
});

describe('safeLookup — rejects hosts resolving to a private IP', () => {
    afterEach(() => jest.restoreAllMocks());

    it('errors when ANY resolved address is private (rebinding guard)', (done) => {
        jest.spyOn(dns, 'lookup').mockImplementation((host, opts, cb) => cb(null, [
            { address: '93.184.216.34', family: 4 },
            { address: '169.254.169.254', family: 4 }, // a private one slipped in → must reject
        ]));
        safeLookup('evil.example', { all: false }, (err, addr) => {
            expect(err).toBeTruthy();
            expect(addr).toBeUndefined();
            done();
        });
    });

    it('passes through a single public address', (done) => {
        jest.spyOn(dns, 'lookup').mockImplementation((host, opts, cb) => cb(null, [{ address: '93.184.216.34', family: 4 }]));
        safeLookup('example.com', { all: false }, (err, address, family) => {
            expect(err).toBeNull();
            expect(address).toBe('93.184.216.34');
            expect(family).toBe(4);
            done();
        });
    });
});

describe('parseOg — extracts OpenGraph/meta', () => {
    it('reads og:title/description/image/site_name and resolves a relative image', () => {
        const html = `<html><head>
            <title>Fallback</title>
            <meta property="og:title" content="Cool Product &amp; More">
            <meta name="description" content="A description">
            <meta property="og:site_name" content="ExampleShop">
            <meta property="og:image" content="/img/hero.png">
        </head></html>`;
        const og = parseOg(html, 'https://example.com/p/1');
        expect(og).toMatchObject({
            title: 'Cool Product & More',
            description: 'A description',
            siteName: 'ExampleShop',
            image: 'https://example.com/img/hero.png',
            url: 'https://example.com/p/1',
        });
    });

    it('falls back to <title> and drops a non-http image (e.g. data: URI)', () => {
        const html = '<head><title>Just a title</title><meta property="og:image" content="data:image/png;base64,AAAA"></head>';
        const og = parseOg(html, 'https://example.com');
        expect(og.title).toBe('Just a title');
        expect(og.image).toBe('');
    });

    it('returns null when there is nothing usable', () => {
        expect(parseOg('<html><body>no head meta</body></html>', 'https://example.com')).toBeNull();
    });
});
