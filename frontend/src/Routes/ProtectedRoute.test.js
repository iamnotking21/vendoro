import React from 'react';
import '@testing-library/jest-dom';
import { render, screen } from '@testing-library/react';
import { MemoryRouter, Routes, Route } from 'react-router-dom';
import { useSelector } from 'react-redux';
import ProtectedRoute from './ProtectedRoute';

// We only need the user slice, so mock useSelector directly and feed it a fake
// state. This keeps the test about the gate's branching, not redux wiring.
jest.mock('react-redux', () => ({
    useSelector: jest.fn(),
}));

const mockUser = (userState) =>
    useSelector.mockImplementation((selector) => selector({ user: userState }));

const renderGate = ({ isAdmin } = {}) =>
    render(
        <MemoryRouter initialEntries={['/protected']}>
            <Routes>
                <Route path="/login" element={<div>Login Page</div>} />
                <Route
                    path="/protected"
                    element={
                        <ProtectedRoute isAdmin={isAdmin}>
                            <div>Secret Content</div>
                        </ProtectedRoute>
                    }
                />
            </Routes>
        </MemoryRouter>
    );

beforeEach(() => {
    useSelector.mockReset();
});

describe('ProtectedRoute', () => {
    it('redirects to /login when unauthenticated', () => {
        mockUser({ loading: false, isAuthenticated: false, user: null });
        renderGate();

        expect(screen.getByText('Login Page')).toBeInTheDocument();
        expect(screen.queryByText('Secret Content')).not.toBeInTheDocument();
    });

    it('renders children for an authenticated user on a normal route', () => {
        mockUser({ loading: false, isAuthenticated: true, user: { role: 'user' } });
        renderGate();

        expect(screen.getByText('Secret Content')).toBeInTheDocument();
        expect(screen.queryByText('Login Page')).not.toBeInTheDocument();
    });

    it('blocks a non-admin user from an admin route', () => {
        mockUser({ loading: false, isAuthenticated: true, user: { role: 'user' } });
        renderGate({ isAdmin: true });

        expect(screen.getByText('Login Page')).toBeInTheDocument();
        expect(screen.queryByText('Secret Content')).not.toBeInTheDocument();
    });

    it('allows an admin user through an admin route', () => {
        mockUser({ loading: false, isAuthenticated: true, user: { role: 'admin' } });
        renderGate({ isAdmin: true });

        expect(screen.getByText('Secret Content')).toBeInTheDocument();
        expect(screen.queryByText('Login Page')).not.toBeInTheDocument();
    });

    it('renders nothing while auth state is still loading', () => {
        mockUser({ loading: true, isAuthenticated: false, user: null });
        renderGate();

        expect(screen.queryByText('Secret Content')).not.toBeInTheDocument();
        expect(screen.queryByText('Login Page')).not.toBeInTheDocument();
    });
});
