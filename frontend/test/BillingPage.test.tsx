// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { ToastProvider } from '@ops/ui';
import { BillingWorkspacePage } from '../src/features/billing/BillingWorkspacePage.js';
import { StatementDetailPage } from '../src/features/billing/StatementDetailPage.js';

let mockRoles: string[] = ['finance_manager'];
const mockUserId = '33333333-3333-4333-8333-333333333333';
const otherUserId = '99999999-9999-4999-8999-999999999991';

vi.mock('../src/app/AuthContext.js', () => ({
  useAuth: () => ({
    status: 'authenticated',
    user: {
      id: mockUserId,
      email: 'finance@ops.local',
      fullName: 'Test Finance',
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
const RUN_ID = '44444444-4444-4444-8444-444444444444';
const STMT_ID = '55555555-5555-4555-8555-555555555555';
const ADJ_ID = '66666666-6666-4666-8666-666666666666';

const pagination = {
  page: 1,
  pageSize: 25,
  totalItems: 1,
  totalPages: 1,
  hasNextPage: false,
  hasPreviousPage: false,
};

const baseRun = {
  id: RUN_ID,
  runNumber: 'BRN-20261127-1001',
  warehouseId: WH_ID,
  warehouseCode: 'WH-A',
  clientId: CL_ID,
  clientName: 'Acme Client',
  periodStartUtc: '2026-11-01T00:00:00.000Z',
  periodEndUtc: '2026-11-30T23:59:59.999Z',
  status: 'pending_review',
  preparedBy: mockUserId,
  preparedByName: 'Test Finance',
  approvedBy: null,
  approvedByName: null,
  approvedAt: null,
  finalizedAt: null,
  failureReason: null,
  version: 1,
  createdAt: '2026-11-27T10:00:00.000Z',
  updatedAt: '2026-11-27T10:00:00.000Z',
};

const baseStatement = {
  id: STMT_ID,
  statementNumber: 'BST-20261127-1001',
  billingRunId: RUN_ID,
  warehouseId: WH_ID,
  warehouseCode: 'WH-A',
  clientId: CL_ID,
  clientName: 'Acme Client',
  contractId: '77777777-7777-4777-8777-777777777777',
  contractVersion: 1,
  currency: 'USD',
  periodStartUtc: '2026-11-01T00:00:00.000Z',
  periodEndUtc: '2026-11-30T23:59:59.999Z',
  chargesSubtotal: 54.04,
  minimumBillingTopup: 45.96,
  preTaxTotal: 100,
  taxRatePercent: 18,
  taxAmount: 18,
  statementTotal: 118,
  status: 'finalized',
  finalizedAt: '2026-11-27T12:00:00.000Z',
  version: 3,
  createdAt: '2026-11-27T10:00:00.000Z',
  updatedAt: '2026-11-27T12:00:00.000Z',
  lines: [
    {
      id: '88888888-8888-4888-8888-888888888888',
      statementId: STMT_ID,
      lineType: 'event_charge',
      billableEventId: '99999999-9999-4999-8999-999999999999',
      activityType: 'picking',
      chargeCategory: 'handling',
      billingUnit: 'unit',
      quantity: 3,
      rateAmount: 12.345,
      rawAmount: 37.035,
      roundedAmount: 37.04,
      createdAt: '2026-11-27T10:00:00.000Z',
    },
  ],
  adjustments: [
    {
      id: ADJ_ID,
      adjustmentNumber: 'BAD-20261127-1001',
      warehouseId: WH_ID,
      clientId: CL_ID,
      statementId: STMT_ID,
      billableEventId: null,
      adjustmentType: 'credit',
      amount: 10.5,
      reason: 'Customer SLA credit',
      status: 'pending_approval',
      createdBy: mockUserId,
      createdByName: 'Test Finance',
      approvedBy: null,
      approvedByName: null,
      approvedAt: null,
      rejectionReason: null,
      version: 1,
      createdAt: '2026-11-27T12:05:00.000Z',
      updatedAt: '2026-11-27T12:05:00.000Z',
    },
  ],
};

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  mockRoles = ['finance_manager'];
});

describe('WH-13 Billing & Financial Reconciliation Frontend (Mocked API)', () => {
  it('renders error/retry and empty states, and hides Prepare/Snapshot buttons for viewer', async () => {
    mockRoles = ['viewer'];
    let callCount = 0;
    const fetchMock = vi.fn(async (url: string) => {
      if (url.includes('/api/v1/warehouses')) {
        return jsonResponse({
          success: true,
          data: { items: [{ id: WH_ID, code: 'WH-A', name: 'Primary' }], pagination },
        });
      }
      if (url.includes('/api/v1/clients')) {
        return jsonResponse({
          success: true,
          data: { items: [{ id: CL_ID, code: 'CL-1', displayName: 'Acme Client' }], pagination },
        });
      }
      if (url.includes('/api/v1/billing/runs')) {
        callCount += 1;
        if (callCount === 1) {
          return jsonResponse(
            { success: false, error: { code: 'INTERNAL_ERROR', message: 'Billing unavailable' } },
            500,
          );
        }
        return jsonResponse({
          success: true,
          data: { items: [], pagination: { ...pagination, totalItems: 0 } },
        });
      }
      return jsonResponse({ success: true, data: {} });
    });
    vi.stubGlobal('fetch', fetchMock);

    render(
      <ToastProvider>
        <MemoryRouter initialEntries={['/billing']}>
          <Routes>
            <Route path="/billing" element={<BillingWorkspacePage />} />
          </Routes>
        </MemoryRouter>
      </ToastProvider>,
    );

    expect(await screen.findByText('Failed to load billing runs')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Prepare Billing Run' })).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(await screen.findByText('No billing runs')).toBeTruthy();
  });

  it('blocks self-approval on billing runs prepared by current user', async () => {
    const fetchMock = vi.fn(async (url: string) => {
      if (url.includes('/api/v1/warehouses')) {
        return jsonResponse({
          success: true,
          data: { items: [{ id: WH_ID, code: 'WH-A', name: 'Primary' }], pagination },
        });
      }
      if (url.includes('/api/v1/clients')) {
        return jsonResponse({
          success: true,
          data: { items: [{ id: CL_ID, code: 'CL-1', displayName: 'Acme Client' }], pagination },
        });
      }
      if (url.includes('/api/v1/billing/runs')) {
        return jsonResponse({
          success: true,
          data: { items: [baseRun], pagination },
        });
      }
      return jsonResponse({ success: true, data: {} });
    });
    vi.stubGlobal('fetch', fetchMock);

    render(
      <ToastProvider>
        <MemoryRouter initialEntries={['/billing']}>
          <Routes>
            <Route path="/billing" element={<BillingWorkspacePage />} />
          </Routes>
        </MemoryRouter>
      </ToastProvider>,
    );

    expect(await screen.findByText('BRN-20261127-1001')).toBeTruthy();
    const selfBtn = screen.getByRole('button', { name: 'Self-Approve Blocked' }) as HTMLButtonElement;
    expect(selfBtn.disabled).toBe(true);
  });

  it('renders finalized statement immutability, line items, currency, and non-self adjustment block', async () => {
    const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
      if (url.endsWith(`/api/v1/billing/statements/${STMT_ID}`)) {
        return jsonResponse({ success: true, data: baseStatement });
      }
      if (url.endsWith('/api/v1/billing/adjustments') && init?.method === 'POST') {
        return jsonResponse(
          { success: false, error: { code: 'CONFLICT', message: 'Duplicate idempotency key' } },
          409,
        );
      }
      return jsonResponse({ success: true, data: {} });
    });
    vi.stubGlobal('fetch', fetchMock);

    render(
      <ToastProvider>
        <MemoryRouter initialEntries={[`/billing/statements/${STMT_ID}`]}>
          <Routes>
            <Route path="/billing/statements/:statementId" element={<StatementDetailPage />} />
          </Routes>
        </MemoryRouter>
      </ToastProvider>,
    );

    expect(await screen.findByText('Finalized Statement — Immutable')).toBeTruthy();
    expect(screen.getByText('USD 118.00')).toBeTruthy();
    expect(screen.getByText('USD 37.04')).toBeTruthy();

    const selfAdjBtn = screen.getByRole('button', {
      name: 'Self-Approve Blocked',
    }) as HTMLButtonElement;
    expect(selfAdjBtn.disabled).toBe(true);

    // Create adjustment and observe 409 conflict error
    fireEvent.click(screen.getByRole('button', { name: 'Create Adjustment' }));
    fireEvent.change(document.getElementById('adj-amount')!, { target: { value: '15.00' } });
    fireEvent.change(document.getElementById('adj-reason')!, {
      target: { value: 'Manual correction' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Submit Adjustment' }));

    expect(await screen.findByText('Duplicate idempotency key')).toBeTruthy();
  });

  it('allows different warehouse_owner to approve pending adjustment', async () => {
    mockRoles = ['warehouse_owner'];
    const otherAdjStmt = {
      ...baseStatement,
      adjustments: [{ ...baseStatement.adjustments[0]!, createdBy: otherUserId }],
    };

    const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
      if (url.endsWith(`/api/v1/billing/statements/${STMT_ID}`)) {
        return jsonResponse({ success: true, data: otherAdjStmt });
      }
      if (url.endsWith(`/api/v1/billing/adjustments/${ADJ_ID}/approve`) && init?.method === 'POST') {
        return jsonResponse({
          success: true,
          data: { ...otherAdjStmt.adjustments[0]!, status: 'approved' },
        });
      }
      return jsonResponse({ success: true, data: {} });
    });
    vi.stubGlobal('fetch', fetchMock);

    render(
      <ToastProvider>
        <MemoryRouter initialEntries={[`/billing/statements/${STMT_ID}`]}>
          <Routes>
            <Route path="/billing/statements/:statementId" element={<StatementDetailPage />} />
          </Routes>
        </MemoryRouter>
      </ToastProvider>,
    );

    const approveBtn = await screen.findByRole('button', { name: 'Approve' });
    fireEvent.click(approveBtn);

    expect(await screen.findByText(/approved/i)).toBeTruthy();
  });
});
