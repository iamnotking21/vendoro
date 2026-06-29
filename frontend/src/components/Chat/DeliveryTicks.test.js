import React from 'react';
import '@testing-library/jest-dom';
import { render, screen } from '@testing-library/react';
import DeliveryTicks from './DeliveryTicks';

// Color/shape alone fails WCAG 1.4.1, so the component pairs each tick with an sr-only
// status label. These assert the announced label tracks message.status (and that the
// pending/optimistic state overrides status).

describe('DeliveryTicks', () => {
    it('announces "Sent" for a sent message', () => {
        render(<DeliveryTicks status="sent" />);
        expect(screen.getByText('Sent')).toBeInTheDocument();
    });

    it('announces "Delivered" for a delivered message', () => {
        render(<DeliveryTicks status="delivered" />);
        expect(screen.getByText('Delivered')).toBeInTheDocument();
    });

    it('announces "Read" for a read message', () => {
        render(<DeliveryTicks status="read" />);
        expect(screen.getByText('Read')).toBeInTheDocument();
    });

    it('announces "Sending" while pending, overriding status', () => {
        render(<DeliveryTicks status="read" pending />);
        expect(screen.getByText('Sending')).toBeInTheDocument();
        expect(screen.queryByText('Read')).not.toBeInTheDocument();
    });
});
