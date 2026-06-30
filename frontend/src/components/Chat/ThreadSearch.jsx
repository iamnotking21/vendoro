import { useState, useRef, useEffect } from 'react';
import SearchIcon from '@mui/icons-material/Search';
import CloseIcon from '@mui/icons-material/Close';
import { fmtClock } from './chatUtils';

// P2-A in-thread message search. Self-contained + callback-only (store-agnostic): the
// surface passes `onSearch(term) -> Promise<message[]>` (a thin wrapper over the
// searchMessages thunk) and this owns the open/query/results UI. Results are EPHEMERAL
// (kept in local state, never in the slice) since they are a transient view, not the
// authoritative thread. The query is debounced ~300ms; an empty query clears results.
const ThreadSearch = ({ onSearch, peerLabel = 'Support', viewerRole = 'customer' }) => {
    const [open, setOpen] = useState(false);
    const [q, setQ] = useState('');
    const [results, setResults] = useState([]);
    const [loading, setLoading] = useState(false);
    const [searched, setSearched] = useState(false);
    const debRef = useRef();

    useEffect(() => {
        if (!open) return undefined;
        const term = q.trim();
        if (!term) { setResults([]); setSearched(false); return undefined; }
        clearTimeout(debRef.current);
        debRef.current = setTimeout(async () => {
            setLoading(true);
            try {
                const r = await onSearch(term);
                setResults(Array.isArray(r) ? r : []);
            } catch (_) {
                setResults([]);
            } finally {
                setLoading(false);
                setSearched(true);
            }
        }, 300);
        return () => clearTimeout(debRef.current);
    }, [q, open, onSearch]);

    const close = () => { setOpen(false); setQ(''); setResults([]); setSearched(false); };

    if (!open) {
        return (
            <button
                type="button"
                onClick={() => setOpen(true)}
                aria-label="Search messages"
                className="h-9 w-9 flex items-center justify-center rounded-full text-ink-soft hover:text-brand-600 hover:bg-surface-muted transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-400"
            >
                <SearchIcon sx={{ fontSize: 20 }} aria-hidden="true" />
            </button>
        );
    }

    return (
        <div className="relative">
            <div className="flex items-center gap-1 rounded-full border border-surface-border bg-surface px-2 h-9 w-48 sm:w-64">
                <SearchIcon sx={{ fontSize: 16 }} className="text-ink-muted" aria-hidden="true" />
                <input
                    value={q}
                    onChange={(e) => setQ(e.target.value)}
                    onKeyDown={(e) => { if (e.key === 'Escape') close(); }}
                    // eslint-disable-next-line jsx-a11y/no-autofocus
                    autoFocus
                    aria-label="Search messages"
                    placeholder="Search messages"
                    className="flex-1 min-w-0 bg-transparent text-sm text-ink focus:outline-none"
                />
                <button
                    type="button"
                    onClick={close}
                    aria-label="Close search"
                    className="shrink-0 h-6 w-6 flex items-center justify-center rounded-full text-ink-muted hover:text-ink hover:bg-surface-muted focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-400"
                >
                    <CloseIcon sx={{ fontSize: 16 }} aria-hidden="true" />
                </button>
            </div>

            {(loading || searched) && (
                <div
                    role="listbox"
                    aria-label="Search results"
                    className="absolute right-0 mt-1 w-72 max-h-72 overflow-y-auto z-20 bg-surface border border-surface-border rounded-xl shadow-card p-1"
                >
                    {loading ? (
                        <p className="px-3 py-2 text-xs text-ink-muted">Searching…</p>
                    ) : results.length === 0 ? (
                        <p className="px-3 py-2 text-xs text-ink-muted">No matching messages</p>
                    ) : (
                        results.map((m) => (
                            <div key={m.id} role="option" aria-selected="false" className="px-3 py-2 rounded-lg hover:bg-surface-muted">
                                <div className="flex items-center justify-between gap-2 text-[10px] text-ink-muted">
                                    <span className="font-medium text-ink-soft">{m.senderRole === viewerRole ? 'You' : peerLabel}</span>
                                    <span>{fmtClock(m.createdAt)}</span>
                                </div>
                                <p className="text-xs text-ink truncate">{m.body}</p>
                            </div>
                        ))
                    )}
                </div>
            )}
        </div>
    );
};

export default ThreadSearch;
