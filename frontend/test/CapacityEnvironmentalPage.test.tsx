// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { ToastProvider } from '@ops/ui';
import { CapacityEnvironmentalPage } from '../src/features/capacity/CapacityEnvironmentalPage.js';

const mockRoles = ['warehouse_admin', 'operator'];

vi.mock('../src/app/AuthContext.js', () => ({
  useAuth: () => ({
    status: 'authenticated',
    user: {
      id: '33333333-3333-4333-8333-333333333333',
      email: 'cap@ops.local',
      fullName: 'Capacity Admin',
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

describe('Task #45 (Backlog 06): CapacityEnvironmentalPage UI', () => {
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it('renders warehouse capacity overview and separate location utilization measures', async () => {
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
      if (url.includes('/api/v1/capacity/overview')) {
        return jsonResponse({
          success: true,
          data: {
            warehouseId: WH_ID,
            totalLocations: 1,
            configuredCapacityLocations: 1,
            incompleteConfigLocations: 0,
            overCapacityLocations: 0,
            totalUsableVolumeM3: 0.8,
            totalOccupiedVolumeM3: 0.4,
            avgVolumeUtilizationPct: 50,
            totalMaxWeightKg: 100,
            totalOccupiedWeightKg: 25,
            avgWeightUtilizationPct: 25,
            openViolationsCount: 0,
          },
        });
      }
      if (url.includes('/api/v1/capacity/locations')) {
        return jsonResponse({
          success: true,
          data: [
            {
              locationId: '22222222-2222-4222-8222-222222222222',
              locationCode: 'CHL-01',
              zoneId: '44444444-4444-4444-8444-444444444444',
              zoneCode: 'CHL',
              warehouseId: WH_ID,
              capacityEnforcement: 'strict',
              usableCapacityPct: 80,
              maxVolumeM3: 1,
              usableMaxVolumeM3: 0.8,
              occupiedVolumeM3: 0.4,
              pendingVolumeM3: 0,
              volumeUtilizationPct: 50,
              maxWeightKg: 100,
              occupiedWeightKg: 25,
              pendingWeightKg: 0,
              weightUtilizationPct: 25,
              maxUnits: 50,
              occupiedUnits: 5,
              pendingUnits: 0,
              unitUtilizationPct: 10,
              hasIncompleteProductDimensions: false,
              isOverCapacity: false,
            },
          ],
        });
      }
      if (url.includes('/api/v1/capacity/environmental-violations')) {
        return jsonResponse({ success: true, data: [] });
      }
      return jsonResponse({ success: true, data: {} });
    });
    vi.stubGlobal('fetch', fetchMock);

    render(
      <MemoryRouter>
        <ToastProvider>
          <CapacityEnvironmentalPage />
        </ToastProvider>
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(screen.getByText('CHL-01')).toBeTruthy();
      expect(screen.getAllByText(/50%/).length).toBeGreaterThanOrEqual(1);
      expect(screen.getAllByText(/25%/).length).toBeGreaterThanOrEqual(1);
    });
  });
});
