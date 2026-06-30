import React from 'react';
import '@testing-library/jest-dom';
import { render, screen, waitFor } from '@testing-library/react';
import LinkPreview from './LinkPreview';
import { extractFirstUrl } from './chatUtils';

describe('extractFirstUrl', () => {
    it('finds the first http(s) url and trims trailing punctuation', () => {
        expect(extractFirstUrl('see https://example.com/p?x=1.')).toBe('https://example.com/p?x=1');
        expect(extractFirstUrl('check http://a.test/path, please')).toBe('http://a.test/path');
        expect(extractFirstUrl('no link here')).toBeNull();
        expect(extractFirstUrl('ftp://nope.test')).toBeNull();
        expect(extractFirstUrl('')).toBeNull();
    });
});

describe('LinkPreview', () => {
    it('renders a card once the fetch resolves a preview', async () => {
        const onFetch = jest.fn().mockResolvedValue({
            url: 'https://example.com', title: 'Example Title', description: 'A nice page',
            image: 'https://example.com/i.png', siteName: 'Example',
        });
        render(<LinkPreview url="https://example.com" onFetch={onFetch} />);

        expect(await screen.findByText('Example Title')).toBeInTheDocument();
        expect(screen.getByText('A nice page')).toBeInTheDocument();
        const link = screen.getByRole('link', { name: /example title/i });
        expect(link).toHaveAttribute('href', 'https://example.com');
        expect(link).toHaveAttribute('rel', expect.stringContaining('noopener'));
        expect(link).toHaveAttribute('target', '_blank');
        expect(onFetch).toHaveBeenCalledWith('https://example.com');
    });

    it('renders nothing when the fetch resolves null (blocked/unreachable)', async () => {
        const onFetch = jest.fn().mockResolvedValue(null);
        const { container } = render(<LinkPreview url="https://blocked.test" onFetch={onFetch} />);
        await waitFor(() => expect(onFetch).toHaveBeenCalled());
        expect(container).toBeEmptyDOMElement();
    });

    it('fetches once per url', async () => {
        const onFetch = jest.fn().mockResolvedValue(null);
        const { rerender } = render(<LinkPreview url="https://x.test" onFetch={onFetch} />);
        rerender(<LinkPreview url="https://x.test" onFetch={onFetch} />); // same url, no refetch
        await waitFor(() => expect(onFetch).toHaveBeenCalledTimes(1));
    });
});
