import { useEffect, useRef, useState } from 'react';
import useReducedMotion from '../../hooks/useReducedMotion';

/**
 * Scroll-triggered reveal primitive.
 *
 * Wraps content and fades + slides it into view the first time it enters the
 * viewport, using a single shared IntersectionObserver-friendly pattern so all
 * page sections animate in consistently. Compositor-only properties
 * (transform / opacity) are used, so it stays at 60fps.
 *
 * Accessibility: when the user prefers reduced motion, content is rendered
 * fully visible immediately and no observer is created.
 *
 * Zero dependencies — relies on the `.reveal` / `.is-visible` CSS in index.css
 * and the global reduced-motion safeguard.
 *
 * @param {React.ElementType} [as='div']  element/component to render as.
 * @param {string}  [className]           extra classes for the wrapper.
 * @param {number}  [delay=0]             entrance delay in ms (for stagger).
 * @param {number}  [y=16]                vertical travel distance in px.
 * @param {number}  [threshold=0.12]      IntersectionObserver visibility ratio.
 * @param {boolean} [once=true]           reveal only once, then stop observing.
 */
const Reveal = ({
    as: Tag = 'div',
    className = '',
    delay = 0,
    y = 16,
    threshold = 0.12,
    once = true,
    children,
    ...rest
}) => {
    const ref = useRef(null);
    const reducedMotion = useReducedMotion();
    const [visible, setVisible] = useState(false);

    useEffect(() => {
        // Reduced motion (or no IO support): show immediately, skip animation.
        if (reducedMotion || typeof IntersectionObserver === 'undefined') {
            setVisible(true);
            return;
        }

        const node = ref.current;
        if (!node) return;

        const observer = new IntersectionObserver(
            (entries) => {
                entries.forEach((entry) => {
                    if (entry.isIntersecting) {
                        setVisible(true);
                        if (once) observer.unobserve(entry.target);
                    } else if (!once) {
                        setVisible(false);
                    }
                });
            },
            { threshold, rootMargin: '0px 0px -8% 0px' }
        );

        observer.observe(node);
        return () => observer.disconnect();
    }, [reducedMotion, threshold, once]);

    const style = reducedMotion
        ? undefined
        : { '--reveal-y': `${y}px`, transitionDelay: visible ? `${delay}ms` : '0ms' };

    return (
        <Tag
            ref={ref}
            className={`reveal ${visible ? 'is-visible' : ''} ${className}`.trim()}
            style={style}
            {...rest}
        >
            {children}
        </Tag>
    );
};

export default Reveal;
