// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { ToastProvider } from '@ops/ui';
import { ReplenishmentWorkspacePage } from '../src/features/replenishment/ReplenishmentWorkspacePage.js';

const mockRoles = ['warehouse_admin'];

vi.mock('../src/app/AuthContext.js', () => ({
  useAuth: () => ({
    status: 'authenticated',
    user: {
      id: '33333333-3333-4333-8333-333333333333',
      email: 'adm@ops.local',
      fullName: 'Admin User',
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
const REC_ID = '55555555-5555-4555-8555-555555555555';

describe('WMS-REPLENISH01: ReplenishmentWorkspacePage UI', () => {
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it('renders KPIs, recommendations, and executes replenishment from the drawer', async () => {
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
      if (url.includes('/api/v1/replenishment/summary')) {
        return jsonResponse({
          success: true,
          data: {
            warehouseId: WH_ID,
            suggestedCount: 1,
            plannedCount: 1,
            activeCount: 0,
            completedCount: 3,
            partiallyCompletedCount: 0,
            urgentOrEmergencyCount: 1,
            totalRecommendedQtyBase: 40,
            totalMovedQtyBase: 0,
            activePolicyCount: 2,
          },
        });
      }
      if (url.includes('/api/v1/replenishment/policies')) {
        return jsonResponse({
          success: true,
          data: [
            {
              id: '22222222-2222-4222-8222-222222222222',
              warehouseId: WH_ID,
              clientId: '44444444-4444-4444-8444-444444444444',
              productId: '66666666-6666-4666-8666-666666666666',
              sku: 'SKU-100',
              productName: 'Fast Widget',
              pickLocationId: '77777777-7777-4777-8777-777777777777',
              pickLocationCode: 'FP-01',
              policyType: 'min_max',
              minQtyBase: 10,
              maxQtyBase: 50,
              fixedQtyBase: null,
              leadTimeHours: 4,
              isActive: true,
              version: 1,
              createdAt: new Date().toISOString(),
              updatedAt: new Date().toISOString(),
            },
          ],
        });
      }
      if (url.includes('/api/v1/replenishment/recommendations') && (!init?.method || init.method === 'GET')) {
        return jsonResponse({
          success: true,
          data: [
            {
              id: REC_ID,
              recommendationNumber: 'RPL-0001',
              warehouseId: WH_ID,
              clientId: '44444444-4444-4444-8444-444444444444',
              productId: '66666666-6666-4666-8666-666666666666',
              sku: 'SKU-100',
              productName: 'Fast Widget',
              policyId: null,
              policyType: 'min_max',
              waveId: null,
              waveNumber: null,
              destinationLocationId: '77777777-7777-4777-8777-777777777777',
              destinationLocationCode: 'FP-01',
              suggestedSourceLocationId: '88888888-8888-4888-8888-888888888888',
              suggestedSourceLocationCode: 'RES-01',
              actualSourceLocationId: null,
              actualSourceLocationCode: null,
              stockState: 'available',
              batchNumber: null,
              expiryDate: null,
              currentPickQtyBase: 5,
              reservedPickQtyBase: 0,
              outstandingDemandQtyBase: 20,
              pickCount30d: 25,
              abcClass: 'A',
              recommendedQtyBase: 40,
              movedQtyBase: 0,
              remainingQtyBase: 40,
              priority: 'urgent',
              status: 'planned',
              assignedTo: null,
              sourceDistanceM: 12,
              calculationSummary: {},
              explanation: 'Policy min_max: available=5, min=10, max=50.',
              failureReason: null,
              cancelReason: null,
              movementExecutionId: null,
              version: 1,
              createdAt: new Date().toISOString(),
              updatedAt: new Date().toISOString(),
            },
          ],
        });
      }
      if (url.includes(`/api/v1/replenishment/recommendations/${REC_ID}/execute`)) {
        return jsonResponse({
          success: true,
          data: {
            id: REC_ID,
            recommendationNumber: 'RPL-0001',
            status: 'completed',
            movedQtyBase: 40,
            recommendedQtyBase: 40,
            remainingQtyBase: 0,
          },
        });
      }
      return jsonResponse({ success: true, data: {} });
    });

    vi.stubGlobal('fetch', fetchMock);

    render(
      <MemoryRouter>
        <ToastProvider>
          <ReplenishmentWorkspacePage />
        </ToastProvider>
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(screen.getByText('RPL-0001')).toBeTruthy();
    });

    expect(screen.getByText('RES-01')).toBeTruthy();
    expect(screen.getByText('FP-01')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Execute' }));
    await waitFor(() => {
      expect(screen.getByText('Confirm Replenishment')).toBeTruthy();
    });
    fireEvent.click(screen.getByRole('button', { name: 'Confirm Replenishment' }));

    await waitFor(() => {
      expect(
        fetchMock.mock.calls.some(([u]) =>
          String(u).includes(`/api/v1/replenishment/recommendations/${REC_ID}/execute`),
        ),
      ).toBe(true);
    });
  });
});
