import { useEffect } from 'react';

/**
 * Accessibility helper for overlay dropdown menus (disclosure pattern).
 *
 * While `isOpen` is true it:
 *   - closes the menu when a pointer event happens outside both the trigger
 *     and the menu (click-away),
 *   - closes the menu when keyboard focus leaves both the trigger and the menu
 *     (e.g. Tabbing past the last item),
 *   - closes the menu on Escape and returns focus to the trigger button.
 *
 * @param {boolean} isOpen      whether the menu is currently open
 * @param {() => void} close    callback that sets the menu state to closed
 * @param {React.RefObject} triggerRef  ref to the toggle button
 * @param {React.RefObject} menuRef     ref to the menu container
 */
export default function useDropdown(isOpen, close, triggerRef, menuRef) {
    useEffect(() => {
        if (!isOpen) return;

        const isOutside = (target) =>
            (!triggerRef.current || !triggerRef.current.contains(target)) &&
            (!menuRef.current || !menuRef.current.contains(target));

        const handlePointerDown = (e) => {
            if (isOutside(e.target)) close();
        };

        const handleFocusIn = (e) => {
            if (isOutside(e.target)) close();
        };

        const handleKeyDown = (e) => {
            if (e.key === 'Escape') {
                close();
                if (triggerRef.current) triggerRef.current.focus();
            }
        };

        document.addEventListener('mousedown', handlePointerDown);
        document.addEventListener('touchstart', handlePointerDown);
        document.addEventListener('focusin', handleFocusIn);
        document.addEventListener('keydown', handleKeyDown);

        return () => {
            document.removeEventListener('mousedown', handlePointerDown);
            document.removeEventListener('touchstart', handlePointerDown);
            document.removeEventListener('focusin', handleFocusIn);
            document.removeEventListener('keydown', handleKeyDown);
        };
    }, [isOpen, close, triggerRef, menuRef]);
}
