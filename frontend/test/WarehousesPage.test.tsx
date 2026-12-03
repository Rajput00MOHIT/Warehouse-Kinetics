// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { ToastProvider } from '@ops/ui';
import { WarehousesListPage } from '../src/features/warehouses/WarehousesListPage.js';

vi.mock('../src/app/AuthContext.js', () => ({
  useAuth: () => ({
    status: 'authenticated',
    user: {
      id: '00000000-0000-4000-8000-000000000001',
      email: 'admin@ops.local',
      fullName: 'Platform Admin',
      roles: ['warehouse_admin'],
      hasGlobalWarehouseAccess: true,
      warehouseIds: [],
    },
    errorMessage: null,
    login: vi.fn(),
    logout: vi.fn(),
    refreshSession: vi.fn(),
    hasAnyRole: () => true,
    canAccessWarehouse: () => true,
  }),
}));

describe('WarehousesListPage', () => {
  it('renders warehouse list from API response', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        success: true,
        data: {
          items: [
            {
              id: '11111111-1111-4111-8111-111111111111',
              code: 'WH-BLR-01',
              name: 'Bengaluru Peenya 3PL Hub',
              warehouseType: '3pl_multi_client',
              status: 'active',
              timezone: 'Asia/Kolkata',
              workingDays: ['mon', 'tue', 'wed', 'thu', 'fri', 'sat'],
              shifts: [],
              addressLine1: 'Plot 42',
              addressLine2: null,
              city: 'Bengaluru',
              state: 'Karnataka',
              postalCode: '560058',
              country: 'IN',
              dockCount: 6,
              zoneCount: 2,
              locationCount: 40,
              createdAt: '2026-11-25T05:30:00.000Z',
              updatedAt: '2026-11-25T05:30:00.000Z',
            },
          ],
          pagination: {
            page: 1,
            pageSize: 25,
            totalItems: 1,
            totalPages: 1,
            hasNextPage: false,
            hasPreviousPage: false,
          },
        },
      }),
    });
    vi.stubGlobal('fetch', fetchMock);

    render(
      <ToastProvider>
        <MemoryRouter>
          <WarehousesListPage />
        </MemoryRouter>
      </ToastProvider>,
    );

    await waitFor(() => {
      expect(screen.getByText('WH-BLR-01')).toBeTruthy();
      expect(screen.getByText('Bengaluru Peenya 3PL Hub')).toBeTruthy();
    });

    vi.unstubAllGlobals();
  });
});
