// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { ToastProvider } from '@ops/ui';
import { SpatialRoutingPage } from '../src/features/routing/SpatialRoutingPage.js';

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
const NODE_START = '22222222-2222-4222-8222-222222222222';
const NODE_A = '33333333-3333-4333-8333-333333333331';
const LOC_A = '44444444-4444-4444-8444-444444444444';

describe('WMS-ROUTE01: SpatialRoutingPage UI', () => {
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it('displays spatial layout and runs route simulator comparison', async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input.toString();
      const method = init?.method ?? 'GET';

      if (url.includes('/api/v1/warehouses') && method === 'GET') {
        return jsonResponse({
          success: true,
          data: {
            items: [{ id: WH_ID, code: 'WH-BLR-01', name: 'Bengaluru Hub', status: 'active' }],
            pagination: { page: 1, pageSize: 100, totalItems: 1, totalPages: 1, hasNextPage: false, hasPreviousPage: false },
          },
        });
      }

      if (url.includes(`/routing/warehouses/${WH_ID}/layout`) && method === 'GET') {
        return jsonResponse({
          success: true,
          data: {
            nodes: [
              { id: NODE_START, warehouseId: WH_ID, nodeCode: 'START', nodeType: 'staging', zoneId: null, aisleCode: null, coordX: 0, coordY: 0, isStartPoint: true, isActive: true, createdAt: '2026-12-01T10:00:00.000Z' },
              { id: NODE_A, warehouseId: WH_ID, nodeCode: 'N-A01', nodeType: 'aisle_entry', zoneId: null, aisleCode: 'A01', coordX: 5, coordY: 0, isStartPoint: false, isActive: true, createdAt: '2026-12-01T10:00:00.000Z' },
            ],
            edges: [
              { id: '55555555-5555-4555-8555-555555555555', warehouseId: WH_ID, fromNodeId: NODE_START, fromNodeCode: 'START', toNodeId: NODE_A, toNodeCode: 'N-A01', distanceM: 5, isBidirectional: true, isBlocked: false, blockReason: null, penaltyFactor: 1, createdAt: '2026-12-01T10:00:00.000Z' },
            ],
            locations: [
              { id: LOC_A, warehouseId: WH_ID, locationCode: 'A01-R01-B01', locationType: 'storage', zoneId: '66666666-6666-4666-8666-666666666666', aisleCode: 'A01', coordX: 5, coordY: 0, coordZ: 0, coordUnit: 'm', facingDirection: 'N', spatialNodeId: NODE_A, spatialNodeCode: 'N-A01', isPickingEligible: true, status: 'active' },
            ],
            stats: { totalStorableLocations: 1, mappedLocations: 1, activeNodes: 2, activeEdges: 1, blockedEdges: 0 },
          },
        });
      }

      if (url.endsWith('/routing/calculate') && method === 'POST') {
        return jsonResponse({
          success: true,
          data: {
            routeMode: 'spatial_optimized',
            algorithmUsed: 'dijkstra_exact_tsp',
            startNodeId: NODE_START,
            startNodeCode: 'START',
            totalDistanceM: 5,
            baselineCodeOrderDistanceM: 5,
            distanceSavedM: 0,
            orderedLocationIds: [LOC_A],
            orderedLocationCodes: ['A01-R01-B01'],
            pathNodeIds: [NODE_START, NODE_A],
            missingLocationCodes: [],
            unreachableLocationCodes: [],
          },
        });
      }

      return jsonResponse({ success: true, data: {} });
    });

    vi.stubGlobal('fetch', fetchMock);

    render(
      <MemoryRouter>
        <ToastProvider>
          <SpatialRoutingPage />
        </ToastProvider>
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(screen.getByText('1 / 1')).toBeTruthy();
    });

    fireEvent.click(screen.getByRole('tab', { name: 'Route Simulator & Comparison' }));

    await waitFor(() => {
      expect(screen.getByLabelText(/A01-R01-B01/)).toBeTruthy();
    });

    fireEvent.click(screen.getByLabelText(/A01-R01-B01/));
    fireEvent.click(screen.getByRole('button', { name: 'Calculate Optimal Route' }));

    await waitFor(() => {
      expect(screen.getByText('Spatially Optimized')).toBeTruthy();
      expect(screen.getByText(/dijkstra_exact_tsp/)).toBeTruthy();
    });
  });
});
