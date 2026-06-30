const http = require('http');
const https = require('https');
const dns = require('dns');
const net = require('net');
const { URL } = require('url');

// F9 P3 — LINK PREVIEW with an SSRF guard. Fetches a remote page's OpenGraph/meta tags to
// render a preview card. This endpoint takes a USER-SUPPLIED URL and makes a server-side
// request, so it is a classic SSRF surface — the whole point of this module is the guard:
//
//   1. scheme allowlist (http/https only);
//   2. a CUSTOM DNS lookup that REJECTS any hostname resolving to a private/reserved IP —
//      this is the real defense and it also defeats DNS-rebinding, because the value the
//      socket actually connects to is the one we validated (we reject if ANY resolved
//      address is private, so a dual-A-record host can't slip a private IP through);
//   3. redirects are followed manually and EACH hop is re-validated (a public URL can't
//      302 you to http://169.254.169.254/ or http://localhost/);
//   4. hard timeout + response-size cap (no slow-loris, no huge-body memory blowup);
//   5. failures and SSRF blocks return the SAME null result (no oracle — the endpoint can't
//      be used to port-scan the internal network by diffing error messages).
//
// Output is advisory display data only; nothing here is trusted/executed.

const MAX_REDIRECTS = 3;
const TIMEOUT_MS = 4000;
const MAX_BYTES = 512 * 1024;      // 512 KB of <head> is plenty for OG tags
const CACHE_TTL_MS = 10 * 60 * 1000;
const CACHE_MAX = 500;

// ---- private / reserved IP detection ---------------------------------------
function isPrivateIPv4(ip) {
    const p = ip.split('.').map(Number);
    if (p.length !== 4 || p.some((n) => Number.isNaN(n) || n < 0 || n > 255)) return true; // malformed → unsafe
    const [a, b] = p;
    if (a === 0) return true;                       // "this" network
    if (a === 10) return true;                      // private
    if (a === 127) return true;                     // loopback
    if (a === 169 && b === 254) return true;        // link-local + cloud metadata (169.254.169.254)
    if (a === 172 && b >= 16 && b <= 31) return true; // private
    if (a === 192 && b === 168) return true;        // private
    if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT
    if (a >= 224) return true;                      // multicast + reserved
    return false;
}
function isPrivateIPv6(ip) {
    const lower = ip.toLowerCase();
    if (lower === '::1' || lower === '::') return true;       // loopback / unspecified
    if (lower.startsWith('fe80')) return true;                // link-local
    if (lower.startsWith('fc') || lower.startsWith('fd')) return true; // ULA fc00::/7
    const mapped = lower.match(/::ffff:(\d+\.\d+\.\d+\.\d+)$/); // IPv4-mapped
    if (mapped) return isPrivateIPv4(mapped[1]);
    return false;
}
function isPrivateIp(ip) {
    if (net.isIPv4(ip)) return isPrivateIPv4(ip);
    if (net.isIPv6(ip)) return isPrivateIPv6(ip);
    return true; // unknown form → unsafe
}

// Custom lookup passed to http(s).get: resolves the hostname and REJECTS if ANY result is a
// private/reserved IP (so a dual-record rebind can't pick the private one for the socket).
function safeLookup(hostname, options, callback) {
    const cb = typeof options === 'function' ? options : callback;
    const opts = typeof options === 'function' ? {} : (options || {});
    dns.lookup(hostname, { all: true, family: opts.family || 0 }, (err, addresses) => {
        if (err) return cb(err);
        const list = Array.isArray(addresses) ? addresses : [];
        if (!list.length) return cb(new Error('no DNS result'));
        if (list.some((a) => isPrivateIp(a.address))) return cb(new Error('blocked: private address'));
        if (opts.all) return cb(null, list);
        return cb(null, list[0].address, list[0].family);
    });
}

// ---- HTML OpenGraph / meta parsing (regex scan of <head>; no DOM dep) ------
const META_RE = /<meta\s+[^>]*?(?:property|name)\s*=\s*["']([^"']+)["'][^>]*?content\s*=\s*["']([^"']*)["'][^>]*?>/gi;
const META_RE_REV = /<meta\s+[^>]*?content\s*=\s*["']([^"']*)["'][^>]*?(?:property|name)\s*=\s*["']([^"']+)["'][^>]*?>/gi;
const TITLE_RE = /<title[^>]*>([^<]*)<\/title>/i;

function decodeEntities(s = '') {
    return s
        .replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
        .replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&#x27;/gi, "'").trim();
}

function parseOg(html, finalUrl) {
    const meta = {};
    let m;
    META_RE.lastIndex = 0;
    while ((m = META_RE.exec(html)) !== null) { meta[m[1].toLowerCase()] = decodeEntities(m[2]); }
    META_RE_REV.lastIndex = 0;
    while ((m = META_RE_REV.exec(html)) !== null) {
        const key = m[2].toLowerCase();
        if (!meta[key]) meta[key] = decodeEntities(m[1]); // don't override property-first matches
    }
    const titleTag = TITLE_RE.exec(html);

    const title = meta['og:title'] || (titleTag ? decodeEntities(titleTag[1]) : '') || '';
    const description = meta['og:description'] || meta.description || '';
    const siteName = meta['og:site_name'] || '';
    let image = meta['og:image'] || meta['og:image:url'] || meta['twitter:image'] || '';
    if (image) {
        try { image = new URL(image, finalUrl).toString(); } catch (_) { image = ''; }
        // images must be same scheme family; drop anything non-http(s) (e.g. data: URIs)
        if (!/^https?:\/\//i.test(image)) image = '';
    }
    if (!title && !description && !image) return null;
    return {
        url: finalUrl,
        title: title.slice(0, 200),
        description: description.slice(0, 400),
        image,
        siteName: siteName.slice(0, 100),
    };
}

// ---- SSRF-guarded single fetch (manual redirect handling) ------------------
function fetchOnce(targetUrl, redirectsLeft) {
    return new Promise((resolve, reject) => {
        let u;
        try { u = new URL(targetUrl); } catch (_) { return reject(new Error('invalid url')); }
        if (u.protocol !== 'http:' && u.protocol !== 'https:') return reject(new Error('unsupported scheme'));
        // Defense-in-depth: reject an IP-literal host that is itself private (the lookup guard
        // also covers this, but rejecting early avoids even a DNS round-trip).
        if (net.isIP(u.hostname) && isPrivateIp(u.hostname)) return reject(new Error('blocked: private host'));

        const lib = u.protocol === 'https:' ? https : http;
        let done = false;
        const finish = (fn, arg) => { if (!done) { done = true; fn(arg); } };

        const req = lib.get(u, {
            lookup: safeLookup,
            timeout: TIMEOUT_MS,
            headers: {
                'User-Agent': 'FlipkartChatLinkPreview/1.0 (+link-preview)',
                Accept: 'text/html,application/xhtml+xml',
                'Accept-Encoding': 'identity',
            },
        }, (res) => {
            const status = res.statusCode || 0;
            if (status >= 300 && status < 400 && res.headers.location) {
                res.destroy();
                if (redirectsLeft <= 0) return finish(reject, new Error('too many redirects'));
                let nextUrl;
                try { nextUrl = new URL(res.headers.location, u).toString(); } catch (_) { return finish(reject, new Error('bad redirect')); }
                return finish(resolve, fetchOnce(nextUrl, redirectsLeft - 1)); // re-validated on the next hop
            }
            if (status !== 200) { res.destroy(); return finish(reject, new Error(`status ${status}`)); }
            const ctype = String(res.headers['content-type'] || '');
            if (!/text\/html|application\/xhtml/i.test(ctype)) { res.destroy(); return finish(reject, new Error('not html')); }

            let bytes = 0;
            const chunks = [];
            const settle = () => finish(resolve, { finalUrl: u.toString(), html: Buffer.concat(chunks).toString('utf8') });
            res.on('data', (c) => {
                bytes += c.length;
                chunks.push(c);
                if (bytes >= MAX_BYTES) { res.destroy(); settle(); } // enough <head>; stop reading
            });
            res.on('end', settle);
            res.on('close', settle);
            res.on('error', (e) => finish(reject, e));
        });
        req.on('timeout', () => req.destroy(new Error('timeout')));
        req.on('error', (e) => finish(reject, e));
    });
}

// ---- cache (bounded, TTL) --------------------------------------------------
const cache = new Map(); // url -> { exp, data }
function cacheGet(url) {
    const hit = cache.get(url);
    if (!hit) return undefined;
    if (hit.exp < Date.now()) { cache.delete(url); return undefined; }
    return hit.data;
}
function cacheSet(url, data) {
    if (cache.size >= CACHE_MAX) cache.delete(cache.keys().next().value); // evict oldest
    cache.set(url, { exp: Date.now() + CACHE_TTL_MS, data });
}

// PUBLIC: resolve a preview (or null). NEVER throws — an SSRF block and a fetch failure both
// return null so the endpoint reveals nothing about internal reachability (no oracle).
async function fetchLinkPreview(url) {
    if (typeof url !== 'string' || !/^https?:\/\//i.test(url) || url.length > 2048) return null;
    const cached = cacheGet(url);
    if (cached !== undefined) return cached;
    let data = null;
    try {
        const { finalUrl, html } = await fetchOnce(url, MAX_REDIRECTS);
        data = parseOg(html, finalUrl);
    } catch (_) {
        data = null; // blocked or failed — indistinguishable to the caller
    }
    cacheSet(url, data);
    return data;
}

module.exports = { fetchLinkPreview, isPrivateIp, parseOg, safeLookup };
