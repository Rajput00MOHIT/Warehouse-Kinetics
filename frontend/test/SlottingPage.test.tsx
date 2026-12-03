// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { ToastProvider } from '@ops/ui';
import { SlottingWorkspacePage } from '../src/features/slotting/SlottingWorkspacePage.js';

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

describe('WMS-SLOT01: SlottingWorkspacePage UI', () => {
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it('runs slotting analysis, approves a recommendation, and executes relocation', async () => {
    let recStatus: 'draft' | 'approved' | 'executed' = 'draft';
    let hasRun = false;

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

      if (url.includes('/slotting/summary') && method === 'GET') {
        return jsonResponse({
          success: true,
          data: {
            totalActiveRecommendations: hasRun && recStatus !== 'executed' ? 1 : 0,
            draftCount: hasRun && recStatus === 'draft' ? 1 : 0,
            approvedCount: hasRun && recStatus === 'approved' ? 1 : 0,
            executedCount: recStatus === 'executed' ? 1 : 0,
            staleOrFailedCount: 0,
            lastRunAt: hasRun ? '2026-12-01T12:00:00.000Z' : null,
          },
        });
      }

      if (url.includes('/slotting/runs') && method === 'GET') {
        return jsonResponse({ success: true, data: { items: [] } });
      }

      if (url.includes('/slotting/recommendations') && method === 'GET') {
        return jsonResponse({
          success: true,
          data: {
            items: hasRun
              ? [
                  {
                    id: REC_ID,
                    recommendationNumber: 'REC-20261201-001',
                    runId: '66666666-6666-4666-8666-666666666666',
                    warehouseId: WH_ID,
                    warehouseCode: 'WH-BLR-01',
                    clientId: '22222222-2222-4222-8222-222222222222',
                    productId: '44444444-4444-4444-8444-444444444444',
                    skuCode: 'SKU-FAST-1',
                    productName: 'Fast Mover Widget',
                    fromLocationId: '77777777-7777-4777-8777-777777777777',
                    fromLocationCode: 'RES-01',
                    toLocationId: '88888888-8888-4888-8888-888888888888',
                    toLocationCode: 'FWD-01',
                    stockState: 'available',
                    batchNumber: null,
                    serialNumber: null,
                    expiryDate: null,
                    recommendedQtyBase: 10,
                    reasonCode: 'velocity_mismatch',
                    abcClass: 'A',
                    pickCount30d: 8,
                    priority: 'high',
                    explanation: 'Class A SKU in reserve bin',
                    expectedBenefit: 'Reduces picker travel',
                    status: recStatus,
                    reviewedAt: null,
                    reviewNotes: null,
                    executedAt: null,
                    movementExecutionId: recStatus === 'executed' ? '99999999-9999-4999-8999-999999999999' : null,
                    failureReason: null,
                    version: 1,
                    createdAt: '2026-12-01T12:00:00.000Z',
                  },
                ]
              : [],
            pagination: { page: 1, pageSize: 20, totalItems: hasRun ? 1 : 0, totalPages: 1, hasNextPage: false, hasPreviousPage: false },
          },
        });
      }

      if (url.endsWith('/slotting/analyze') && method === 'POST') {
        hasRun = true;
        return jsonResponse({ success: true, data: { run: { id: '66666666-6666-4666-8666-666666666666' }, recommendations: [{ id: REC_ID }] } }, 201);
      }

      if (url.endsWith(`/slotting/recommendations/${REC_ID}/approve`) && method === 'POST') {
        recStatus = 'approved';
        return jsonResponse({ success: true, data: { id: REC_ID, recommendationNumber: 'REC-20261201-001', status: 'approved', version: 2, skuCode: 'SKU-FAST-1', productName: 'Fast Mover Widget', fromLocationCode: 'RES-01', toLocationCode: 'FWD-01', recommendedQtyBase: 10, stockState: 'available', abcClass: 'A', pickCount30d: 8, explanation: 'Class A SKU in reserve bin', expectedBenefit: 'Reduces picker travel' } });
      }

      if (url.endsWith(`/slotting/recommendations/${REC_ID}/execute`) && method === 'POST') {
        recStatus = 'executed';
        return jsonResponse({ success: true, data: { id: REC_ID, recommendationNumber: 'REC-20261201-001', status: 'executed', version: 3, movementExecutionId: '99999999-9999-4999-8999-999999999999', skuCode: 'SKU-FAST-1', productName: 'Fast Mover Widget', fromLocationCode: 'RES-01', toLocationCode: 'FWD-01', recommendedQtyBase: 10, stockState: 'available', abcClass: 'A', pickCount30d: 8, explanation: 'Class A SKU in reserve bin', expectedBenefit: 'Reduces picker travel' } });
      }

      return jsonResponse({ success: true, data: {} });
    });

    vi.stubGlobal('fetch', fetchMock);

    render(
      <MemoryRouter>
        <ToastProvider>
          <SlottingWorkspacePage />
        </ToastProvider>
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(screen.getByText('No slotting recommendations')).toBeTruthy();
    });

    fireEvent.click(screen.getByRole('button', { name: 'Run Slotting Analysis' }));

    await waitFor(() => {
      expect(screen.getByText('REC-20261201-001')).toBeTruthy();
    });

    fireEvent.click(screen.getByRole('button', { name: 'Review' }));
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Approve' })).toBeTruthy();
    });

    fireEvent.click(screen.getByRole('button', { name: 'Approve' }));
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Execute Relocation' })).toBeTruthy();
    });

    fireEvent.click(screen.getByRole('button', { name: 'Execute Relocation' }));
    await waitFor(() => {
      expect(screen.getByText(/WH-07 Execution ID:/)).toBeTruthy();
    });
  });
});
