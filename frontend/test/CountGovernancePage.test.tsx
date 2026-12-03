// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { ToastProvider } from '@ops/ui';
import { CountGovernancePage } from '../src/features/countGovernance/CountGovernancePage.js';

const mockRoles = ['warehouse_admin', 'inventory_controller'];

vi.mock('../src/app/AuthContext.js', () => ({
  useAuth: () => ({
    status: 'authenticated',
    user: {
      id: '33333333-3333-4333-8333-333333333333',
      email: 'cg@ops.local',
      fullName: 'Inventory Controller',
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

describe('Task #47 (Backlog 08): CountGovernancePage UI', () => {
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it('renders count governance overview and policies', async () => {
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
      if (url.includes('/api/v1/count-governance/overview')) {
        return jsonResponse({
          success: true,
          data: {
            warehouseId: WH_ID,
            activePoliciesCount: 1,
            activeFreezesCount: 0,
            triggeredEventsCount: 2,
            awaitingSecondCount: 1,
            escalatedDiscrepancies: 0,
          },
        });
      }
      if (url.includes('/api/v1/count-governance/policies')) {
        return jsonResponse({
          success: true,
          data: [
            {
              id: '22222222-2222-4222-8222-222222222222',
              warehouseId: WH_ID,
              clientId: null,
              policyName: 'Class A Weekly Blind Count',
              policyType: 'abc_periodic',
              abcClass: 'A',
              triggerEvent: null,
              frequencyDays: 7,
              isBlind: true,
              dualCountRequired: true,
              varianceThresholdPct: 2,
              varianceThresholdQty: 5,
              isActive: true,
              lastRunAt: null,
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
          <CountGovernancePage />
        </ToastProvider>
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(screen.getByText('Class A Weekly Blind Count')).toBeTruthy();
      expect(screen.getByText(/Dual-Count/)).toBeTruthy();
    });
  });
});
