// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { ToastProvider } from '@ops/ui';
import { ClientsListPage } from '../src/features/clients/ClientsListPage.js';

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

describe('ClientsListPage', () => {
  it('renders client list from API response', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        success: true,
        data: {
          items: [
            {
              id: '11111111-1111-4111-8111-111111111111',
              code: 'ACME-IN',
              legalName: 'ACME India Pvt Ltd',
              displayName: 'ACME India',
              status: 'active',
              taxCountry: 'IN',
              taxIdType: 'IN_GSTIN',
              taxIdentifier: '27AAAPA1234A1Z5',
              billingEmail: 'billing@acme.in',
              billingAddress: 'Bengaluru, Karnataka',
              currency: 'INR',
              allocationCount: 1,
              activeContractCount: 1,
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
          <ClientsListPage />
        </MemoryRouter>
      </ToastProvider>,
    );

    await waitFor(() => {
      expect(screen.getByText('ACME-IN')).toBeTruthy();
      expect(screen.getByText('ACME India')).toBeTruthy();
    });

    vi.unstubAllGlobals();
  });
});
