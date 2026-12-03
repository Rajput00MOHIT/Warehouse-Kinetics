// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { ToastProvider } from '@ops/ui';
import { ReportsWorkspacePage } from '../src/features/reports/ReportsWorkspacePage.js';

let mockRoles: string[] = ['warehouse_manager'];

vi.mock('../src/app/AuthContext.js', () => ({
  useAuth: () => ({
    status: 'authenticated',
    user: {
      id: '33333333-3333-4333-8333-333333333333',
      email: 'user@ops.local',
      fullName: 'Test User',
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

const sampleSummary = {
  dateFrom: '2026-11-01',
  dateTo: '2026-11-30',
  timezone: 'UTC',
  receiving: { completedReceipts: 4, acceptedQtyBase: 120, damagedQtyBase: 2, damageRatePercent: 1.64 },
  putaway: { placedQtyBase: 118, completedTasks: 4, avgDockToStockHours: 2.5 },
  inventoryControl: {
    completedCycleCountSessions: 1,
    approvedCycleCountLines: 10,
    exactMatchLines: 10,
    lineAccuracyPercent: 100,
  },
  movement: { completedTasks: 2, movedQtyBase: 30 },
  outbound: {
    totalOrderedBaseQty: 100,
    totalAllocatedBaseQty: 95,
    allocationFillRatePercent: 95,
    dispatchedShipments: 5,
    dispatchedPackages: 7,
    orderToShipByPriority: [
      { priority: 'normal', shippedOrders: 4, avgHours: 6.2 },
      { priority: 'high', shippedOrders: 1, avgHours: 3.1 },
      { priority: 'urgent', shippedOrders: 0, avgHours: null },
    ],
  },
  picking: { pickedQtyBase: 95, completedTasks: 5, shortClosedTasks: 0, shortCloseRatePercent: 0 },
  packing: { sealedPackages: 7, packedQtyBase: 95 },
  returns: { returnReceipts: 1, inspectionsByGrade: { grade_a_sellable: 1 }, inspectionsByDisposition: { restock_available: 1 } },
  limitations: { trueSlaOnTimeAvailable: false, inventoryValuationAvailable: false },
};

const sampleFinancial = {
  dateFrom: '2026-11-01',
  dateTo: '2026-11-30',
  timezone: 'UTC',
  statements: {
    totalStatements: 2,
    finalizedCount: 1,
    draftCount: 1,
    finalizedTotalAmount: 590,
    draftTotalAmount: 210,
    taxTotalAmount: 90,
    byChargeCategory: [{ chargeCategory: 'handling', lineAmount: 500 }],
  },
  billableEvents: {
    pendingCount: 1,
    heldMissingRateCount: 2,
    heldExceptionCount: 0,
    pendingQty: 10,
    heldMissingRateQty: 4,
  },
};

function setupFetchMock() {
  const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
    const url = String(input);
    if (url.includes('/api/v1/warehouses')) {
      return jsonResponse({ success: true, data: { items: [], pagination: { page: 1, pageSize: 100, totalItems: 0, totalPages: 1, hasNextPage: false, hasPreviousPage: false } } });
    }
    if (url.includes('/api/v1/reports/operational/summary')) {
      return jsonResponse({ success: true, data: sampleSummary });
    }
    if (url.includes('/api/v1/reports/operational/daily-trend')) {
      return jsonResponse({ success: true, data: [] });
    }
    if (url.includes('/api/v1/reports/financial/summary')) {
      return jsonResponse({ success: true, data: sampleFinancial });
    }
    if (url.includes('/api/v1/reports/export.csv')) {
      return { ok: true, status: 200, text: async () => 'date_utc,received_qty_base\n2026-11-01,10\n' };
    }
    return jsonResponse({ success: true, data: [] });
  });
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

function renderReportsPage() {
  return render(
    <ToastProvider>
      <MemoryRouter initialEntries={['/reports']}>
        <Routes>
          <Route path="/reports" element={<ReportsWorkspacePage />} />
        </Routes>
      </MemoryRouter>
    </ToastProvider>,
  );
}

describe('WH-14 ReportsWorkspacePage', () => {
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it.each(['warehouse_manager', 'viewer'])('hides financial analytics and financial CSV from %s', async (role) => {
    mockRoles = [role];
    const fetchMock = setupFetchMock();
    renderReportsPage();

    expect(await screen.findByText(/End-to-End Operational KPIs/i)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Financial Analytics' })).toBeNull();
    expect(screen.queryByRole('option', { name: 'Billing Statements (WH-13)' })).toBeNull();
    expect(fetchMock.mock.calls.some(([u]) => String(u).includes('/financial/summary'))).toBe(false);
  });

  it('shows financial analytics to finance_manager without operational tabs', async () => {
    mockRoles = ['finance_manager'];
    setupFetchMock();
    renderReportsPage();

    expect(await screen.findByText(/WH-13 Billing Statements Summary/i)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Operational Summary' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Financial Analytics' })).toBeTruthy();
  });

  it.each(['warehouse_admin', 'warehouse_owner'])('shows both operational and financial tabs to %s', async (role) => {
    mockRoles = [role];
    setupFetchMock();
    renderReportsPage();

    expect(await screen.findByText(/End-to-End Operational KPIs/i)).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Financial Analytics' })).toBeTruthy();
  });

  it('enforces 365-day screen limit, 90-day CSV limit, and triggers CSV download', async () => {
    mockRoles = ['warehouse_admin'];
    const fetchMock = setupFetchMock();
    renderReportsPage();

    await screen.findByText(/End-to-End Operational KPIs/i);

    // > 365 days blocks screen query
    fireEvent.change(screen.getByLabelText('From (UTC)'), { target: { value: '2024-01-01' } });
    fireEvent.change(screen.getByLabelText('To (UTC)'), { target: { value: '2026-11-30' } });
    expect(await screen.findByText(/Date range cannot exceed 365 days/i)).toBeTruthy();

    // 120 days is valid for screen (<=365d) but blocked for sync CSV (>90d)
    fireEvent.change(screen.getByLabelText('From (UTC)'), { target: { value: '2026-07-01' } });
    fireEvent.change(screen.getByLabelText('To (UTC)'), { target: { value: '2026-11-01' } });
    fireEvent.click(screen.getByRole('button', { name: /Export CSV/i }));
    expect((await screen.findAllByText(/Date range cannot exceed 90 days/i)).length).toBeGreaterThan(0);

    // Valid <= 90 days triggers export.csv
    fireEvent.change(screen.getByLabelText('From (UTC)'), { target: { value: '2026-11-01' } });
    fireEvent.change(screen.getByLabelText('To (UTC)'), { target: { value: '2026-11-10' } });
    fireEvent.click(screen.getByRole('button', { name: /Export CSV/i }));
    await vi.waitFor(() => {
      expect(fetchMock.mock.calls.some(([u]) => String(u).includes('/api/v1/reports/export.csv'))).toBe(true);
    });
  });

  it('renders empty state for daily trend and retryable error state on API failure', async () => {
    mockRoles = ['warehouse_manager'];
    const fetchMock = setupFetchMock();
    renderReportsPage();

    await screen.findByText(/End-to-End Operational KPIs/i);
    fireEvent.click(screen.getByRole('button', { name: 'Daily Throughput Trend' }));
    expect(await screen.findByText(/No completed operational activity found/i)).toBeTruthy();

    fetchMock.mockImplementationOnce(async () =>
      jsonResponse({ success: false, error: { code: 'INTERNAL_ERROR', message: 'Backend unavailable' } }, 500),
    );
    fireEvent.click(screen.getByRole('button', { name: /Refresh/i }));
    expect(await screen.findByText(/Backend unavailable/i)).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Retry' })).toBeTruthy();
  });
});
