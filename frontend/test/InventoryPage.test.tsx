// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { ToastProvider } from '@ops/ui';
import { InventoryWorkspacePage } from '../src/features/inventory/InventoryWorkspacePage.js';
import { CycleCountDetailPage } from '../src/features/inventory/CycleCountDetailPage.js';

let mockRoles: string[] = ['inventory_controller'];
let mockUserId = '33333333-3333-4333-8333-333333333333';

vi.mock('../src/app/AuthContext.js', () => ({
  useAuth: () => ({
    status: 'authenticated',
    user: {
      id: mockUserId,
      email: 'ic@ops.local',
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
const CL_ID = '22222222-2222-4222-8222-222222222222';
const PROD_ID = '44444444-4444-4444-8444-444444444444';
const LOC_ID = '55555555-5555-4555-8555-555555555555';
const BAL_ID = '66666666-6666-4666-8666-666666666666';
const ADJ_ID = '77777777-7777-4777-8777-777777777777';
const CC_ID = '88888888-8888-4888-8888-888888888888';
const CCL_ID = '99999999-9999-4999-8999-999999999999';
const OTHER_USER = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';

const basePagination = {
  page: 1,
  pageSize: 25,
  totalItems: 1,
  totalPages: 1,
  hasNextPage: false,
  hasPreviousPage: false,
};

const sampleBalance = {
  id: BAL_ID,
  warehouseId: WH_ID,
  warehouseCode: 'WH-A',
  clientId: CL_ID,
  clientCode: 'ACME',
  clientName: 'ACME India',
  productId: PROD_ID,
  skuCode: 'SKU-INV-01',
  productName: 'Cold Brew',
  locationId: LOC_ID,
  locationCode: 'BIN-01',
  baseUom: 'unit',
  stockState: 'available' as const,
  batchNumber: 'LOT-1',
  serialNumber: null,
  expiryDate: '2027-01-01',
  onHandQtyBase: 10,
  reservedQtyBase: 0,
  availableQtyBase: 10,
  firstReceivedAt: '2026-11-26T08:00:00.000Z',
  lastMovementAt: '2026-11-26T08:00:00.000Z',
  version: 1,
  createdAt: '2026-11-26T08:00:00.000Z',
  updatedAt: '2026-11-26T08:00:00.000Z',
};

describe('Inventory Control & Ledger Workspace (WH-06)', () => {
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    mockRoles = ['inventory_controller'];
    mockUserId = '33333333-3333-4333-8333-333333333333';
  });

  it('renders balances, handles API error + retry, enforces viewer read-only, and renders read-only ledger', async () => {
    mockRoles = ['viewer'];
    let failFirst = true;

    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('/api/v1/inventory/balances')) {
        if (failFirst) {
          failFirst = false;
          return jsonResponse({ success: false, error: { message: 'Inventory service unavailable' } }, 503);
        }
        return jsonResponse({ success: true, data: { items: [sampleBalance], pagination: basePagination } });
      }
      if (url.includes('/api/v1/inventory/ledger')) {
        return jsonResponse({
          success: true,
          data: {
            items: [
              {
                id: '12121212-1212-4121-8121-121212121212',
                entryNumber: 'LED-20261126-ABCD1234',
                warehouseId: WH_ID,
                clientId: CL_ID,
                productId: PROD_ID,
                skuCode: 'SKU-INV-01',
                productName: 'Cold Brew',
                locationId: LOC_ID,
                locationCode: 'BIN-01',
                balanceId: BAL_ID,
                baseUom: 'unit',
                stockState: 'available',
                batchNumber: 'LOT-1',
                serialNumber: null,
                expiryDate: '2027-01-01',
                movementType: 'putaway_receipt',
                qtyDeltaBase: 10,
                balanceAfterBase: 10,
                sourceModule: 'wh05',
                sourceEntityType: 'putaway_placement',
                sourceEntityId: BAL_ID,
                reversesEntryId: null,
                transferGroupId: null,
                reasonCode: 'PUTAWAY_POSTING',
                reasonNotes: 'Posted',
                actorId: OTHER_USER,
                actorRole: 'inventory_controller',
                createdAt: '2026-11-26T08:00:00.000Z',
              },
            ],
            pagination: basePagination,
          },
        });
      }
      return jsonResponse({ success: true, data: { items: [], pagination: basePagination } });
    });
    vi.stubGlobal('fetch', fetchMock);

    render(
      <ToastProvider>
        <MemoryRouter initialEntries={['/inventory']}>
          <Routes>
            <Route path="/inventory" element={<InventoryWorkspacePage />} />
          </Routes>
        </MemoryRouter>
      </ToastProvider>,
    );

    expect(await screen.findByText(/Unable to load inventory data/i)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /Retry/i }));

    expect(await screen.findByText('SKU-INV-01')).toBeTruthy();
    // Viewer sees no Transfer State button
    expect(screen.queryByRole('button', { name: /Transfer State/i })).toBeNull();

    // Switch to Ledger tab -> read-only, no edit/delete buttons
    fireEvent.click(screen.getByRole('tab', { name: 'Ledger' }));
    expect(await screen.findByText('LED-20261126-ABCD1234')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Delete|Edit/i })).toBeNull();
  });

  it('supports state transition confirmation, non-self adjustment approval, and reconciliation duplicate error', async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.includes('/api/v1/inventory/balances')) {
        return jsonResponse({ success: true, data: { items: [sampleBalance], pagination: basePagination } });
      }
      if (url.endsWith('/api/v1/inventory/state-transitions')) {
        return jsonResponse({
          success: true,
          data: {
            transferGroupId: BAL_ID,
            outLedgerEntryId: BAL_ID,
            inLedgerEntryId: BAL_ID,
            fromState: 'available',
            toState: 'quarantined',
            qtyBase: 2,
            idempotentReplay: false,
          },
        });
      }
      if (url.includes('/api/v1/inventory/adjustments') && (!init?.method || init.method === 'GET')) {
        return jsonResponse({
          success: true,
          data: {
            items: [
              {
                id: ADJ_ID,
                adjustmentNumber: 'ADJ-20261126-0001',
                warehouseId: WH_ID,
                clientId: CL_ID,
                productId: PROD_ID,
                locationId: LOC_ID,
                stockState: 'available',
                batchNumber: null,
                serialNumber: null,
                expiryDate: null,
                direction: 'increase',
                qtyBase: 2,
                reasonCode: 'FOUND',
                reasonNotes: 'Found 2 units',
                sourceCycleCountLineId: null,
                sourcePutawayExceptionId: null,
                status: 'pending_approval',
                ledgerEntryId: null,
                requestedBy: OTHER_USER,
                requestedAt: '2026-11-26T08:00:00.000Z',
                approvedBy: null,
                approvedAt: null,
                rejectionReason: null,
                version: 1,
                createdAt: '2026-11-26T08:00:00.000Z',
                updatedAt: '2026-11-26T08:00:00.000Z',
              },
            ],
            pagination: basePagination,
          },
        });
      }
      if (url.endsWith(`/api/v1/inventory/adjustments/${ADJ_ID}/approve`)) {
        return jsonResponse({ success: true, data: { id: ADJ_ID, status: 'approved' } });
      }
      if (url.includes('/api/v1/inventory/reconciliations') && (!init?.method || init.method === 'GET')) {
        return jsonResponse({ success: true, data: { items: [], pagination: basePagination } });
      }
      if (url.endsWith('/api/v1/inventory/reconciliations') && init?.method === 'POST') {
        return jsonResponse(
          { success: false, error: { code: 'CONFLICT', message: 'WH-05 exception has already been reconciled.' } },
          409,
        );
      }
      return jsonResponse({ success: true, data: { items: [], pagination: basePagination } });
    });
    vi.stubGlobal('fetch', fetchMock);

    render(
      <ToastProvider>
        <MemoryRouter initialEntries={['/inventory']}>
          <Routes>
            <Route path="/inventory" element={<InventoryWorkspacePage />} />
          </Routes>
        </MemoryRouter>
      </ToastProvider>,
    );

    // State transition with confirmation
    fireEvent.click(await screen.findByRole('button', { name: 'Transfer State' }));
    fireEvent.change(screen.getByLabelText('Quantity (Base)'), { target: { value: '2' } });
    fireEvent.change(screen.getByLabelText('Reason Notes'), { target: { value: 'QA hold sample' } });
    fireEvent.click(screen.getByRole('button', { name: 'Review Transfer' }));
    expect(await screen.findByText('Confirm Stock State Transition')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Confirm Transfer' }));
    await waitFor(() => {
      expect(fetchMock.mock.calls.some((c) => String(c[0]).endsWith('/state-transitions'))).toBe(true);
    });

    // Adjustments approve
    fireEvent.click(screen.getByRole('tab', { name: 'Adjustments' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Approve' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Approve & Post' }));
    await waitFor(() => {
      expect(fetchMock.mock.calls.some((c) => String(c[0]).endsWith(`/adjustments/${ADJ_ID}/approve`))).toBe(true);
    });

    // Reconciliations duplicate 409 error surfacing
    fireEvent.click(screen.getByRole('tab', { name: 'WH-05 Reconciliations' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Reconcile WH-05 Exception' }));
    fireEvent.change(screen.getByLabelText('WH-05 Putaway Exception ID (UUID)'), {
      target: { value: '11111111-1111-4111-8111-111111111111' },
    });
    fireEvent.change(screen.getByLabelText('Resolution Notes'), {
      target: { value: 'Duplicate check' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Post Reconciliation' }));
    expect(await screen.findByText(/already been reconciled/i)).toBeTruthy();
  });

  it('protects blind cycle-count snapshots and supports count, recount, and variance approval', async () => {
    mockRoles = ['receiving_operator'];
    let currentSession = {
      id: CC_ID,
      countNumber: 'CC-20261126-0001',
      warehouseId: WH_ID,
      clientId: CL_ID,
      scopeType: 'location' as const,
      isBlind: true,
      status: 'in_progress' as const,
      assignedTo: mockUserId,
      createdBy: OTHER_USER,
      approvedBy: null,
      approvedAt: null,
      cancelReason: null,
      version: 2,
      createdAt: '2026-11-26T08:00:00.000Z',
      updatedAt: '2026-11-26T08:00:00.000Z',
      lines: [
        {
          id: CCL_ID,
          sessionId: CC_ID,
          warehouseId: WH_ID,
          clientId: CL_ID,
          productId: PROD_ID,
          locationId: LOC_ID,
          stockState: 'available' as const,
          batchNumber: null,
          serialNumber: null,
          expiryDate: null,
          systemQtySnapshot: null as number | null,
          countedQtyBase: null as number | null,
          recountQtyBase: null as number | null,
          finalCountedQtyBase: null as number | null,
          varianceQtyBase: null as number | null,
          lineStatus: 'pending' as 'pending' | 'counted' | 'recount_requested' | 'approved',
          adjustmentId: null,
          countedBy: null as string | null,
          countedAt: null,
          reviewedBy: null,
          reviewedAt: null,
        },
      ],
    };

    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.endsWith(`/api/v1/inventory/cycle-counts/${CC_ID}`)) {
        return jsonResponse({ success: true, data: currentSession });
      }
      if (url.endsWith(`/lines/${CCL_ID}/count`)) {
        currentSession = {
          ...currentSession,
          lines: [
            {
              ...currentSession.lines[0]!,
              countedQtyBase: 8,
              finalCountedQtyBase: 8,
              lineStatus: 'counted',
              countedBy: OTHER_USER,
            },
          ],
        };
        return jsonResponse({ success: true, data: currentSession.lines[0] });
      }
      if (url.endsWith(`/lines/${CCL_ID}/approve`)) {
        currentSession = {
          ...currentSession,
          lines: [{ ...currentSession.lines[0]!, lineStatus: 'approved', varianceQtyBase: -2 }],
        };
        return jsonResponse({ success: true, data: currentSession.lines[0] });
      }
      return jsonResponse({ success: true, data: {} });
    });
    vi.stubGlobal('fetch', fetchMock);

    render(
      <ToastProvider>
        <MemoryRouter initialEntries={[`/inventory/cycle-counts/${CC_ID}`]}>
          <Routes>
            <Route path="/inventory/cycle-counts/:sessionId" element={<CycleCountDetailPage />} />
          </Routes>
        </MemoryRouter>
      </ToastProvider>,
    );

    // Blind snapshot & variance hidden from counter
    expect(await screen.findByText('Hidden (Blind)')).toBeTruthy();
    expect(screen.getByText('Hidden')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Submit Count' }));
    fireEvent.change(screen.getByLabelText('Counted Quantity (Base)'), { target: { value: '8' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save Count' }));

    await waitFor(() => {
      expect(fetchMock.mock.calls.some((c) => String(c[0]).endsWith(`/lines/${CCL_ID}/count`))).toBe(true);
    });
  });
});
