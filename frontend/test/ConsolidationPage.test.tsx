// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { ToastProvider } from '@ops/ui';
import { ConsolidationWorkspacePage } from '../src/features/consolidation/ConsolidationWorkspacePage.js';

const mockRoles = ['warehouse_admin', 'packing_operator'];

vi.mock('../src/app/AuthContext.js', () => ({
  useAuth: () => ({
    status: 'authenticated',
    user: {
      id: '33333333-3333-4333-8333-333333333333',
      email: 'pack@ops.local',
      fullName: 'Pack Operator',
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
const WALL_ID = '22222222-2222-4222-8222-222222222222';
const COMP_ID = '44444444-4444-4444-8444-444444444444';

describe('Task #40: ConsolidationWorkspacePage UI', () => {
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it('renders put-wall compartments and executes scan confirmation', async () => {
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
      if (url.includes('/api/v1/consolidation/put-walls')) {
        return jsonResponse({
          success: true,
          data: [
            {
              id: WALL_ID,
              warehouseId: WH_ID,
              wallCode: 'PW-01',
              name: 'Main Put-Wall',
              zoneId: null,
              status: 'active',
              totalCompartments: 1,
              compartments: [
                {
                  id: COMP_ID,
                  putWallId: WALL_ID,
                  warehouseId: WH_ID,
                  compartmentCode: 'C-01',
                  barcodeValue: 'PW-PW-01-C-01',
                  status: 'assigned',
                  currentWaveId: null,
                  currentOrderId: '55555555-5555-4555-8555-555555555555',
                  currentOrderNumber: 'ORD-100',
                  currentClientId: null,
                  assignedAt: new Date().toISOString(),
                  completedAt: null,
                  items: [
                    {
                      id: '66666666-6666-4666-8666-666666666666',
                      compartmentId: COMP_ID,
                      orderId: '55555555-5555-4555-8555-555555555555',
                      orderLineId: '77777777-7777-4777-8777-777777777777',
                      pickTaskLineId: '88888888-8888-4888-8888-888888888888',
                      productId: '99999999-9999-4999-8999-999999999999',
                      skuCode: 'SKU-100',
                      productName: 'Widget',
                      expectedQtyBase: 2,
                      placedQtyBase: 0,
                      status: 'pending',
                    },
                  ],
                  version: 1,
                },
              ],
              createdAt: new Date().toISOString(),
            },
          ],
        });
      }
      if (url.includes('/api/v1/cartonization/carton-types')) {
        return jsonResponse({ success: true, data: [] });
      }
      if (url.includes(`/api/v1/consolidation/compartments/${COMP_ID}/scan`)) {
        return jsonResponse({
          success: true,
          data: {
            id: COMP_ID,
            compartmentCode: 'C-01',
            barcodeValue: 'PW-PW-01-C-01',
            status: 'consolidated',
            items: [],
            version: 2,
          },
        });
      }
      return jsonResponse({ success: true, data: {} });
    });

    vi.stubGlobal('fetch', fetchMock);

    render(
      <MemoryRouter>
        <ToastProvider>
          <ConsolidationWorkspacePage />
        </ToastProvider>
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(screen.getByText('C-01')).toBeTruthy();
    });

    fireEvent.click(screen.getByText('C-01'));
    await waitFor(() => {
      expect(screen.getByLabelText('Scan SKU or Barcode')).toBeTruthy();
    });

    fireEvent.change(screen.getByLabelText('Scan SKU or Barcode'), {
      target: { value: 'SKU-100' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Confirm Scan' }));

    await waitFor(() => {
      expect(
        fetchMock.mock.calls.some(([u]) =>
          String(u).includes(`/api/v1/consolidation/compartments/${COMP_ID}/scan`),
        ),
      ).toBe(true);
    });
  });
});
