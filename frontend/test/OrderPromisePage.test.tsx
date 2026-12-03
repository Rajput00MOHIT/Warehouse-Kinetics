// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { ToastProvider } from '@ops/ui';
import { OrderPromisePage } from '../src/features/orderPromise/OrderPromisePage.js';

const mockRoles = ['warehouse_admin', 'warehouse_manager'];

vi.mock('../src/app/AuthContext.js', () => ({
  useAuth: () => ({
    status: 'authenticated',
    user: {
      id: '33333333-3333-4333-8333-333333333333',
      email: 'op@ops.local',
      fullName: 'OP Manager',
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
const CL_ID = '22222222-2222-4222-8222-222222222222';
const ORD_ID = '44444444-4444-4444-8444-444444444444';

describe('Task #48 (Backlog 09): OrderPromisePage UI', () => {
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it('renders order promise workload, orders, and actions', async () => {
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
      if (url.includes('/clients')) {
        return jsonResponse({
          success: true,
          data: {
            items: [{ id: CL_ID, code: 'CL-01', displayName: 'Acme Corp', status: 'active' }],
            pagination: { page: 1, pageSize: 100, total: 1, totalPages: 1 },
          },
        });
      }
      if (url.includes('/api/v1/order-promise/overview')) {
        return jsonResponse({
          success: true,
          data: {
            warehouseId: WH_ID,
            warehouseTimezone: 'America/New_York',
            workload: {
              activePickTasks: 4,
              activePackTasks: 2,
              activeWaves: 1,
              pendingReplenishments: 0,
              activeWorkItems: 6,
              checkedInWorkers: 5,
              pendingReleaseOrders: 3,
            },
            shelfLifeRules: [],
            releasePolicies: [],
            evaluations: [],
            decisions: [],
            orders: [
              {
                id: ORD_ID,
                orderNumber: 'ORD-2026-0001',
                clientId: CL_ID,
                status: 'allocated',
                priority: 'high',
                promiseStatus: 'eligible',
                requestedDeliveryDate: '2026-12-02',
                promisedDeliveryDate: '2026-12-02',
                cutoffAt: null,
                version: 1,
              },
            ],
          },
        });
      }
      return jsonResponse({ success: true, data: {} });
    });
    vi.stubGlobal('fetch', fetchMock);

    render(
      <MemoryRouter>
        <ToastProvider>
          <OrderPromisePage />
        </ToastProvider>
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(screen.getByText('ORD-2026-0001')).toBeTruthy();
    });
    expect(screen.getByText('Active Pick Tasks')).toBeTruthy();
    expect(screen.getByText('Configure Release Policy')).toBeTruthy();
  });
});
