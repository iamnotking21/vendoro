import { useEffect, useState } from 'react';

/**
 * Tracks the user's `prefers-reduced-motion` setting reactively.
 *
 * Use this for JS-driven motion decisions (e.g. whether to run an
 * IntersectionObserver reveal, or to start hidden). Purely CSS-driven motion
 * is already neutralised globally by the media query block in `index.css`, so
 * this hook only matters where JavaScript controls the initial/animated state.
 *
 * SSR-safe: defaults to `false` (motion enabled) until mounted on the client.
 *
 * @returns {boolean} true when the user has requested reduced motion.
 */
export default function useReducedMotion() {
    const query = '(prefers-reduced-motion: reduce)';

    const [reduced, setReduced] = useState(() => {
        if (typeof window === 'undefined' || !window.matchMedia) return false;
        return window.matchMedia(query).matches;
    });

    useEffect(() => {
        if (typeof window === 'undefined' || !window.matchMedia) return;
        const mql = window.matchMedia(query);
        const onChange = (e) => setReduced(e.matches);

        // Safari < 14 only supports the deprecated addListener API.
        if (mql.addEventListener) {
            mql.addEventListener('change', onChange);
        } else {
            mql.addListener(onChange);
        }
        // Sync once in case it changed between first render and effect.
        setReduced(mql.matches);

        return () => {
            if (mql.removeEventListener) {
                mql.removeEventListener('change', onChange);
            } else {
                mql.removeListener(onChange);
            }
        };
    }, []);

    return reduced;
}
