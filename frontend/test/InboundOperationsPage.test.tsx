// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { ToastProvider } from '@ops/ui';
import { InboundOperationsPage } from '../src/features/inboundOps/InboundOperationsPage.js';

const mockRoles = ['warehouse_admin', 'receiving_operator'];

vi.mock('../src/app/AuthContext.js', () => ({
  useAuth: () => ({
    status: 'authenticated',
    user: {
      id: '33333333-3333-4333-8333-333333333333',
      email: 'inb@ops.local',
      fullName: 'Inbound Lead',
      roles: mockRoles,
      hasGlobalWarehouseAccess: true,
      warehouseIds: [],
    },
    errorMessage: null,
    login: vi.fn(),
    logout: vi.fn(),
    refreshSession: vi.fn(),
    hasAnyRole: (allowed: readonly string[]) => mockRoles.some((r) => allowed.includes(r)),
    canAccessWarehouse: () => true,
  }),
}));

function jsonResponse(body: unknown, status = 200) {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
  };
}

const WH_ID = '11111111-1111-4111-8111-111111111111';

describe('Task #46 (Backlog 07): InboundOperationsPage UI', () => {
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it('renders inbound containers, pallets, and QC overview', async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('/warehouses')) {
        return jsonResponse({
          success: true,
          data: {
            items: [{ id: WH_ID, code: 'WH-01', name: 'Main WH', status: 'active' }],
            pagination: { page: 1, pageSize: 100, total: 1, totalPages: 1 },
          },
        });
      }
      if (url.includes('/api/v1/inbound-ops/overview')) {
        return jsonResponse({
          success: true,
          data: {
            warehouseId: WH_ID,
            expectedContainers: 1,
            activeUnloadingContainers: 0,
            openPallets: 1,
            closedPallets: 0,
            pendingQcInspections: 0,
            quarantinedOrRejectedQtyBase: 0,
          },
        });
      }
      if (url.includes('/api/v1/inbound-ops/containers')) {
        return jsonResponse({
          success: true,
          data: [
            {
              id: '22222222-2222-4222-8222-222222222222',
              warehouseId: WH_ID,
              containerNumber: 'MSCU9988776',
              containerType: '40ft_hc',
              carrierRef: null,
              sealNumber: 'SEAL-1',
              sealVerified: false,
              sealDiscrepancyNotes: null,
              gatePassId: null,
              dockLocationId: null,
              unloadingPriority: 'high',
              containerCondition: 'good',
              status: 'expected',
              inboundOrderIds: [],
              notes: null,
              version: 1,
              createdAt: new Date().toISOString(),
              updatedAt: new Date().toISOString(),
            },
          ],
        });
      }
      return jsonResponse({ success: true, data: [] });
    });
    vi.stubGlobal('fetch', fetchMock);

    render(
      <MemoryRouter>
        <ToastProvider>
          <InboundOperationsPage />
        </ToastProvider>
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(screen.getByText('MSCU9988776')).toBeTruthy();
      expect(screen.getByText(/40ft_hc/)).toBeTruthy();
    });
  });
});
