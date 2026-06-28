import React, { useRef } from 'react';
import { render, screen, fireEvent } from '@testing-library/react';
import useDropdown from './useDropdown';

// Harness wiring the hook to real DOM nodes via refs, mirroring the disclosure
// pattern the hook documents: a trigger button and a menu container.
function Dropdown({ isOpen, close }) {
    const triggerRef = useRef(null);
    const menuRef = useRef(null);
    useDropdown(isOpen, close, triggerRef, menuRef);
    return (
        <div>
            <button ref={triggerRef} data-testid="trigger">Menu</button>
            <ul ref={menuRef} data-testid="menu">
                <li><button data-testid="menu-item">Item</button></li>
            </ul>
            <button data-testid="outside">Elsewhere</button>
        </div>
    );
}

describe('useDropdown', () => {
    it('closes on a pointer event outside the trigger and menu', () => {
        const close = jest.fn();
        render(<Dropdown isOpen close={close} />);

        fireEvent.mouseDown(screen.getByTestId('outside'));
        expect(close).toHaveBeenCalledTimes(1);
    });

    it('does NOT close on a pointer event inside the menu', () => {
        const close = jest.fn();
        render(<Dropdown isOpen close={close} />);

        fireEvent.mouseDown(screen.getByTestId('menu-item'));
        expect(close).not.toHaveBeenCalled();
    });

    it('does NOT close on a pointer event on the trigger itself', () => {
        const close = jest.fn();
        render(<Dropdown isOpen close={close} />);

        fireEvent.mouseDown(screen.getByTestId('trigger'));
        expect(close).not.toHaveBeenCalled();
    });

    it('closes on touchstart outside', () => {
        const close = jest.fn();
        render(<Dropdown isOpen close={close} />);

        fireEvent.touchStart(screen.getByTestId('outside'));
        expect(close).toHaveBeenCalledTimes(1);
    });

    it('closes when focus moves outside (focusin)', () => {
        const close = jest.fn();
        render(<Dropdown isOpen close={close} />);

        fireEvent.focusIn(screen.getByTestId('outside'));
        expect(close).toHaveBeenCalledTimes(1);
    });

    it('closes on Escape and returns focus to the trigger', () => {
        const close = jest.fn();
        render(<Dropdown isOpen close={close} />);

        fireEvent.keyDown(document, { key: 'Escape' });

        expect(close).toHaveBeenCalledTimes(1);
        expect(document.activeElement).toBe(screen.getByTestId('trigger'));
    });

    it('does not act on other keys', () => {
        const close = jest.fn();
        render(<Dropdown isOpen close={close} />);

        fireEvent.keyDown(document, { key: 'Enter' });
        expect(close).not.toHaveBeenCalled();
    });

    it('attaches no document listeners while closed', () => {
        const close = jest.fn();
        render(<Dropdown isOpen={false} close={close} />);

        // No listeners registered -> outside interaction is a no-op.
        fireEvent.mouseDown(screen.getByTestId('outside'));
        fireEvent.keyDown(document, { key: 'Escape' });
        expect(close).not.toHaveBeenCalled();
    });

    it('removes the document listeners on unmount', () => {
        const close = jest.fn();
        const removeSpy = jest.spyOn(document, 'removeEventListener');
        const { unmount } = render(<Dropdown isOpen close={close} />);

        // Capture the node before unmount detaches it from the DOM.
        const outside = screen.getByTestId('outside');
        unmount();

        const removedTypes = removeSpy.mock.calls.map((c) => c[0]);
        expect(removedTypes).toEqual(
            expect.arrayContaining(['mousedown', 'touchstart', 'focusin', 'keydown'])
        );

        // And after unmount the handlers are dead.
        fireEvent.mouseDown(outside);
        expect(close).not.toHaveBeenCalled();

        removeSpy.mockRestore();
    });

    it('detaches listeners when isOpen flips to false', () => {
        const close = jest.fn();
        const { rerender } = render(<Dropdown isOpen close={close} />);

        rerender(<Dropdown isOpen={false} close={close} />);

        fireEvent.mouseDown(screen.getByTestId('outside'));
        expect(close).not.toHaveBeenCalled();
    });
});
