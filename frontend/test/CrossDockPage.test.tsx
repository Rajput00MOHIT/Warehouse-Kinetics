// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { ToastProvider } from '@ops/ui';
import { CrossDockWorkspacePage } from '../src/features/crossdock/CrossDockWorkspacePage.js';

const mockRoles = ['warehouse_admin', 'operator'];

vi.mock('../src/app/AuthContext.js', () => ({
  useAuth: () => ({
    status: 'authenticated',
    user: {
      id: '33333333-3333-4333-8333-333333333333',
      email: 'crossdock@ops.local',
      fullName: 'Cross-Dock Operator',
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
const PLAN_ID = '22222222-2222-4222-8222-222222222222';
const STAGE_LOC_ID = '44444444-4444-4444-8444-444444444444';

describe('Task #43 (Backlog 04): CrossDockWorkspacePage UI', () => {
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it('renders cross-dock summary, plans table, and executes confirmation', async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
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
      if (url.includes('/locations')) {
        return jsonResponse({
          success: true,
          data: {
            items: [
              {
                id: STAGE_LOC_ID,
                warehouseId: WH_ID,
                locationCode: 'STG-01',
                locationType: 'staging',
                status: 'active',
              },
            ],
            pagination: { page: 1, pageSize: 200, total: 1, totalPages: 1 },
          },
        });
      }
      if (url.includes('/api/v1/cross-dock/summary')) {
        return jsonResponse({
          success: true,
          data: {
            warehouseId: WH_ID,
            proposedCount: 1,
            confirmedCount: 0,
            stagedCount: 0,
            readyForDispatchCount: 0,
            completedCount: 0,
            exceptionCount: 0,
            totalPlannedQtyBase: 10,
            totalStagedQtyBase: 0,
          },
        });
      }
      if (url.includes(`/api/v1/cross-dock/plans/${PLAN_ID}/confirm`) && init?.method === 'POST') {
        return jsonResponse({
          success: true,
          data: {
            id: PLAN_ID,
            planNumber: 'CD-1001',
            status: 'confirmed',
            version: 2,
          },
        });
      }
      if (url.includes('/api/v1/cross-dock/plans')) {
        return jsonResponse({
          success: true,
          data: [
            {
              id: PLAN_ID,
              planNumber: 'CD-1001',
              warehouseId: WH_ID,
              clientId: '55555555-5555-4555-8555-555555555555',
              productId: '66666666-6666-4666-8666-666666666666',
              skuCode: 'SKU-CD-1',
              productName: 'Cross-Dock Widget',
              mode: 'opportunistic',
              inboundOrderId: '77777777-7777-4777-8777-777777777777',
              inboundNumber: 'INB-101',
              inboundLineId: '88888888-8888-4888-8888-888888888888',
              receiptId: '99999999-9999-4999-8999-999999999999',
              receiptLineId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
              outboundOrderId: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
              outboundOrderNumber: 'OUT-201',
              outboundLineId: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
              sourceLocationId: null,
              stagingLocationId: STAGE_LOC_ID,
              plannedQtyBase: 10,
              receivedQtyBase: 10,
              stagedQtyBase: 0,
              dispatchedQtyBase: 0,
              status: 'proposed_match',
              eligibilityStatus: 'eligible',
              explanation: 'Eligible opportunistic match from receipt',
              exceptionReason: null,
              cancelReason: null,
              movementExecutionId: null,
              version: 1,
              createdAt: new Date().toISOString(),
              updatedAt: new Date().toISOString(),
            },
          ],
        });
      }
      return jsonResponse({ success: true, data: {} });
    });
    vi.stubGlobal('fetch', fetchMock);

    render(
      <MemoryRouter>
        <ToastProvider>
          <CrossDockWorkspacePage />
        </ToastProvider>
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(screen.getByText('CD-1001')).toBeTruthy();
      expect(screen.getByText('SKU-CD-1')).toBeTruthy();
    });

    fireEvent.click(screen.getByRole('button', { name: 'Confirm' }));

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith(
        expect.stringContaining(`/api/v1/cross-dock/plans/${PLAN_ID}/confirm`),
        expect.objectContaining({ method: 'POST' }),
      );
    });
  });
});
