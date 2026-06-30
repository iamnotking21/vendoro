import { useEffect, useRef, useState } from 'react';

// P3 link preview card. Callback-only: `onFetch(url) -> Promise<preview|null>` (a thin
// wrapper over the SSRF-guarded fetchLinkPreview thunk). Fetches once per url on mount;
// renders nothing until/unless a preview resolves (no card for a blocked/unreachable link,
// so the bubble degrades to a plain clickable URL). The whole card links to the page;
// rel="noopener noreferrer nofollow" + target=_blank for safe external navigation.
const LinkPreview = ({ url, onFetch }) => {
    const [preview, setPreview] = useState(null);
    const lastUrl = useRef(null);

    useEffect(() => {
        if (!url || !onFetch || lastUrl.current === url) return undefined;
        lastUrl.current = url;
        let cancelled = false;
        setPreview(null);
        Promise.resolve(onFetch(url))
            .then((p) => { if (!cancelled && p) setPreview(p); })
            .catch(() => { /* no card on failure */ });
        return () => { cancelled = true; };
    }, [url, onFetch]);

    if (!preview) return null;

    return (
        <a
            href={preview.url || url}
            target="_blank"
            rel="noopener noreferrer nofollow"
            className="block max-w-[18rem] sm:max-w-sm overflow-hidden rounded-xl border border-surface-border bg-surface hover:bg-surface-muted transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-400"
        >
            {preview.image && (
                <img
                    src={preview.image}
                    alt=""
                    loading="lazy"
                    className="block w-full max-h-40 object-cover bg-surface-muted"
                    onError={(e) => { e.currentTarget.style.display = 'none'; }}
                />
            )}
            <div className="p-3">
                {preview.siteName && (
                    <p className="text-[10px] uppercase tracking-wide text-ink-muted truncate">{preview.siteName}</p>
                )}
                {preview.title && (
                    <p className="text-sm font-semibold text-ink line-clamp-2">{preview.title}</p>
                )}
                {preview.description && (
                    <p className="mt-0.5 text-xs text-ink-soft line-clamp-2">{preview.description}</p>
                )}
            </div>
        </a>
    );
};

export default LinkPreview;
