import React from 'react';
import '@testing-library/jest-dom';
import { render, screen, fireEvent } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import CartItem from './CartItem';
import { addItemsToCart, removeItemsFromCart } from '../../actions/cartAction';
import { saveForLater } from '../../actions/saveForLaterAction';

// Boundaries we stub out: the action thunks (tested separately), the snackbar,
// the date/discount utils (owned elsewhere), and redux dispatch. The component
// under test owns only the quantity-guard logic and which action it fires.
const mockDispatch = jest.fn();
const mockEnqueue = jest.fn();

jest.mock('react-redux', () => ({
    useDispatch: () => mockDispatch,
}));
jest.mock('notistack', () => ({
    useSnackbar: () => ({ enqueueSnackbar: mockEnqueue }),
}));
jest.mock('../../utils/functions', () => ({
    getDeliveryDate: () => 'Mon Jun 30',
    getDiscount: () => 33,
}));
jest.mock('../../actions/cartAction', () => ({
    addItemsToCart: jest.fn((id, qty) => ({ __thunk: 'addItemsToCart', id, qty })),
    removeItemsFromCart: jest.fn((id) => ({ __thunk: 'removeItemsFromCart', id })),
}));
jest.mock('../../actions/saveForLaterAction', () => ({
    saveForLater: jest.fn((id) => ({ __thunk: 'saveForLater', id })),
}));

const baseProps = {
    product: 'prod_1',
    name: 'Wireless Mouse',
    seller: 'Logitech',
    price: 999,
    cuttedPrice: 1499,
    image: 'http://img/mouse.png',
    stock: 5,
    quantity: 2,
    inCart: true,
};

const renderItem = (overrides = {}) =>
    render(
        <MemoryRouter>
            <CartItem {...baseProps} {...overrides} />
        </MemoryRouter>
    );

// CRA's Jest preset sets resetMocks: true, which wipes the inline-factory mock
// implementations (above) before every test — leaving the spies returning
// undefined. Re-establish the thunk-marker implementations here so the
// `dispatch(addItemsToCart(...))` assertions see the returned action object.
beforeEach(() => {
    addItemsToCart.mockImplementation((id, qty) => ({ __thunk: 'addItemsToCart', id, qty }));
    removeItemsFromCart.mockImplementation((id) => ({ __thunk: 'removeItemsFromCart', id }));
    saveForLater.mockImplementation((id) => ({ __thunk: 'saveForLater', id }));
});

describe('CartItem quantity controls', () => {
    it('increments quantity by dispatching addItemsToCart with qty+1', () => {
        renderItem({ quantity: 2, stock: 5 });

        fireEvent.click(screen.getByLabelText('Increase quantity'));

        expect(addItemsToCart).toHaveBeenCalledWith('prod_1', 3);
        expect(mockDispatch).toHaveBeenCalledWith({
            __thunk: 'addItemsToCart',
            id: 'prod_1',
            qty: 3,
        });
    });

    it('blocks increment at stock limit and warns instead of dispatching', () => {
        renderItem({ quantity: 5, stock: 5 });

        fireEvent.click(screen.getByLabelText('Increase quantity'));

        expect(addItemsToCart).not.toHaveBeenCalled();
        expect(mockEnqueue).toHaveBeenCalledWith('Maximum Order Quantity', {
            variant: 'warning',
        });
    });

    it('decrements quantity by dispatching addItemsToCart with qty-1', () => {
        renderItem({ quantity: 3 });

        fireEvent.click(screen.getByLabelText('Decrease quantity'));

        expect(addItemsToCart).toHaveBeenCalledWith('prod_1', 2);
        expect(mockDispatch).toHaveBeenCalledWith({
            __thunk: 'addItemsToCart',
            id: 'prod_1',
            qty: 2,
        });
    });

    it('does not decrement below 1', () => {
        renderItem({ quantity: 1 });

        fireEvent.click(screen.getByLabelText('Decrease quantity'));

        expect(addItemsToCart).not.toHaveBeenCalled();
        expect(mockDispatch).not.toHaveBeenCalled();
    });
});

describe('CartItem cart actions', () => {
    it('removes the item and shows a success snackbar', () => {
        renderItem();

        fireEvent.click(screen.getByText('REMOVE'));

        expect(removeItemsFromCart).toHaveBeenCalledWith('prod_1');
        expect(mockDispatch).toHaveBeenCalledWith({
            __thunk: 'removeItemsFromCart',
            id: 'prod_1',
        });
        expect(mockEnqueue).toHaveBeenCalledWith('Product Removed From Cart', {
            variant: 'success',
        });
    });

    it('saves for later, which also dispatches a removal', () => {
        renderItem();

        fireEvent.click(screen.getByText('SAVE FOR LATER'));

        expect(saveForLater).toHaveBeenCalledWith('prod_1');
        expect(removeItemsFromCart).toHaveBeenCalledWith('prod_1');
        expect(mockEnqueue).toHaveBeenCalledWith('Saved For Later', { variant: 'success' });
    });

    it('hides SAVE FOR LATER / REMOVE when not in cart', () => {
        renderItem({ inCart: false });

        expect(screen.queryByText('REMOVE')).not.toBeInTheDocument();
        expect(screen.queryByText('SAVE FOR LATER')).not.toBeInTheDocument();
    });
});
