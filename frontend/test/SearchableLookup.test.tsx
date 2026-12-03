// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { SearchableLookup, type LookupPageResult } from '../src/components/SearchableLookup.js';

afterEach(() => {
  cleanup();
});

describe('SearchableLookup (WMS-PLAT01)', () => {
  it('supports debounced server search, Load more pagination with deduplication, and resolveById for out-of-page selections', async () => {
    const fetchPage = vi.fn(
      async ({ page, search }: { page: number; pageSize: number; search: string }): Promise<LookupPageResult> => {
        if (search === 'ZZ-BEYOND-100') {
          return {
            items: [{ value: 'wh-150', label: 'ZZ-BEYOND-100 — Deep Warehouse' }],
            page: 1,
            totalPages: 1,
            totalItems: 1,
          };
        }
        if (search === 'NO_SUCH_MATCH') {
          return { items: [], page: 1, totalPages: 1, totalItems: 0 };
        }
        if (page === 1) {
          return {
            items: [
              { value: 'wh-1', label: 'WH-01 — Alpha' },
              { value: 'wh-2', label: 'WH-02 — Beta' },
            ],
            page: 1,
            totalPages: 2,
            totalItems: 3,
          };
        }
        return {
          items: [
            { value: 'wh-2', label: 'WH-02 — Beta' }, // duplicate across page boundary should be deduplicated
            { value: 'wh-3', label: 'WH-03 — Gamma' },
          ],
          page: 2,
          totalPages: 2,
          totalItems: 3,
        };
      },
    );

    const resolveById = vi.fn(async (id: string) =>
      id === 'wh-150' ? { value: 'wh-150', label: 'ZZ-BEYOND-100 — Deep Warehouse' } : null,
    );

    const onChange = vi.fn();

    render(
      <SearchableLookup
        id="test-wh"
        ariaLabel="Warehouse"
        value="wh-150"
        onChange={onChange}
        fetchPage={fetchPage}
        resolveById={resolveById}
      />,
    );

    // Initial page 1 + resolved out-of-page value wh-150
    await waitFor(() => {
      expect(screen.getByText('WH-01 — Alpha')).toBeInTheDocument();
      expect(screen.getByText('ZZ-BEYOND-100 — Deep Warehouse')).toBeInTheDocument();
    });
    expect(resolveById).toHaveBeenCalledWith('wh-150');

    // Load more appends page 2 and deduplicates wh-2
    fireEvent.click(screen.getByRole('button', { name: 'Load more' }));
    await waitFor(() => {
      expect(screen.getByText('WH-03 — Gamma')).toBeInTheDocument();
    });
    expect(screen.getAllByText('WH-02 — Beta')).toHaveLength(1);

    // Debounced server search finds record beyond page 1
    const searchInput = screen.getByRole('searchbox', { name: 'Search Warehouse' });
    fireEvent.change(searchInput, { target: { value: 'ZZ-BEYOND-100' } });
    await act(async () => {
      await new Promise((r) => setTimeout(r, 300));
    });
    await waitFor(() => {
      expect(fetchPage).toHaveBeenCalledWith({ page: 1, pageSize: 25, search: 'ZZ-BEYOND-100' });
    });

    // Empty / no-match state
    fireEvent.change(searchInput, { target: { value: 'NO_SUCH_MATCH' } });
    await waitFor(() => {
      expect(screen.getByText('No matches found')).toBeInTheDocument();
    });
  });

  it('shows inline error and supports Retry when fetchPage fails', async () => {
    let fail = true;
    const fetchPage = vi.fn(async () => {
      if (fail) throw new Error('Network unavailable');
      return {
        items: [{ value: 'cl-1', label: 'CL-01 — Acme' }],
        page: 1,
        totalPages: 1,
        totalItems: 1,
      };
    });

    render(
      <SearchableLookup
        id="test-cl"
        ariaLabel="Client"
        value=""
        onChange={vi.fn()}
        fetchPage={fetchPage}
      />,
    );

    await waitFor(() => {
      expect(screen.getByText('Network unavailable')).toBeInTheDocument();
    });

    fail = false;
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    await waitFor(() => {
      expect(screen.getByText('CL-01 — Acme')).toBeInTheDocument();
    });
  });
});
