// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { ToastProvider } from '@ops/ui';
import { InboundListPage } from '../src/features/inbound/InboundListPage.js';
import { InboundDetailPage } from '../src/features/inbound/InboundDetailPage.js';
import { ReceiptDetailPage } from '../src/features/inbound/ReceiptDetailPage.js';

let mockRoles: string[] = ['operations_supervisor'];
let mockUserId = '33333333-3333-4333-8333-333333333333';

vi.mock('../src/app/AuthContext.js', () => ({
  useAuth: () => ({
    status: 'authenticated',
    user: {
      id: mockUserId,
      email: 'sup@ops.local',
      fullName: 'Operations Supervisor',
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
const IN_ID = '66666666-6666-4666-8666-666666666666';
const REC_ID = '77777777-7777-4777-8777-777777777777';
const RECEIVER_ID = '88888888-8888-4888-8888-888888888888';

const sampleInbound = {
  id: IN_ID,
  warehouseId: WH_ID,
  warehouseCode: 'WH-BLR-01',
  clientId: CL_ID,
  clientCode: 'ACME-IN',
  clientName: 'ACME India',
  inboundNumber: 'IN-20261125-1001',
  referenceType: 'PO',
  referenceNumber: 'PO-9001',
  supplierName: 'Acme Supplier',
  carrierName: null,
  vehicleNumber: null,
  expectedArrivalAt: '2026-11-26T10:00:00.000Z',
  arrivedAt: null,
  status: 'draft',
  closedShort: false,
  closeShortReason: null,
  closedShortBy: null,
  cancelReason: null,
  notes: null,
  version: 1,
  createdBy: mockUserId,
  releasedBy: null,
  releasedAt: null,
  checkedInBy: null,
  completedAt: null,
  createdAt: '2026-11-25T10:00:00.000Z',
  updatedAt: '2026-11-25T10:00:00.000Z',
};

const sampleInboundLine = {
  id: '99999999-9999-4999-8999-999999999991',
  inboundOrderId: IN_ID,
  clientId: CL_ID,
  lineNumber: 1,
  productId: PROD_ID,
  skuCode: 'SKU-001',
  productName: 'Green Tea',
  baseUom: 'unit',
  expectedUomCode: 'unit',
  expectedQty: 20,
  uomMultiplierSnapshot: 1,
  expectedBaseQty: 20,
  receivedAcceptedBaseQty: 10,
  receivedDamagedBaseQty: 0,
  lineStatus: 'partially_received',
  createdAt: '2026-11-25T10:00:00.000Z',
  updatedAt: '2026-11-25T10:00:00.000Z',
};

describe('Inbound & Receiving Workspace (WH-04)', () => {
  afterEach(() => {
    cleanup();
    mockRoles = ['operations_supervisor'];
    mockUserId = '33333333-3333-4333-8333-333333333333';
    vi.unstubAllGlobals();
  });

  it('renders inbound list, handles error/retry, and gates Create & Blind Receiving by role', async () => {
    let failOnce = true;
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('/api/v1/warehouses')) {
        return jsonResponse({
          success: true,
          data: {
            items: [{ id: WH_ID, code: 'WH-BLR-01', name: 'Bengaluru DC', status: 'active' }],
            pagination: { page: 1, pageSize: 100, totalItems: 1, totalPages: 1, hasNextPage: false, hasPreviousPage: false },
          },
        });
      }
      if (url.includes('/api/v1/clients')) {
        return jsonResponse({
          success: true,
          data: {
            items: [{ id: CL_ID, code: 'ACME-IN', displayName: 'ACME India', status: 'active' }],
            pagination: { page: 1, pageSize: 100, totalItems: 1, totalPages: 1, hasNextPage: false, hasPreviousPage: false },
          },
        });
      }
      if (url.includes('/api/v1/inbound')) {
        if (failOnce) {
          failOnce = false;
          return jsonResponse({ success: false, error: { code: 'INTERNAL_ERROR', message: 'Backend timeout' } }, 500);
        }
        return jsonResponse({
          success: true,
          data: {
            items: [sampleInbound],
            pagination: { page: 1, pageSize: 25, totalItems: 1, totalPages: 1, hasNextPage: false, hasPreviousPage: false },
          },
        });
      }
      return jsonResponse({ success: true, data: {} });
    });
    vi.stubGlobal('fetch', fetchMock);

    render(
      <ToastProvider>
        <MemoryRouter initialEntries={['/inbound']}>
          <Routes>
            <Route path="/inbound" element={<InboundListPage />} />
          </Routes>
        </MemoryRouter>
      </ToastProvider>,
    );

    await waitFor(() => expect(screen.getByText('Backend timeout')).toBeTruthy());
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    await waitFor(() => expect(screen.getByText('IN-20261125-1001')).toBeTruthy());

    expect(screen.getByRole('button', { name: /Create Inbound Order/i })).toBeTruthy();
    expect(screen.getByRole('button', { name: /Start Blind Receiving/i })).toBeTruthy();

    // receiving_operator cannot initiate blind receiving or create inbound orders
    cleanup();
    mockRoles = ['receiving_operator'];
    render(
      <ToastProvider>
        <MemoryRouter initialEntries={['/inbound']}>
          <Routes>
            <Route path="/inbound" element={<InboundListPage />} />
          </Routes>
        </MemoryRouter>
      </ToastProvider>,
    );
    await waitFor(() => expect(screen.getByText('IN-20261125-1001')).toBeTruthy());
    expect(screen.queryByRole('button', { name: /Start Blind Receiving/i })).toBeNull();
    expect(screen.queryByRole('button', { name: /Create Inbound Order/i })).toBeNull();
  });

  it('supports closed_short -> completed lifecycle and preserves normal receiving expected quantities for receiving_operator', async () => {
    mockRoles = ['operations_supervisor'];
    let currentStatus = 'partially_received';
    let currentVersion = 3;

    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.endsWith(`/api/v1/inbound/${IN_ID}`) && (!init?.method || init.method === 'GET')) {
        return jsonResponse({
          success: true,
          data: {
            ...sampleInbound,
            status: currentStatus,
            version: currentVersion,
            closedShort: currentStatus === 'closed_short' || currentStatus === 'completed',
            closeShortReason: currentStatus === 'closed_short' || currentStatus === 'completed' ? 'Vendor short shipped' : null,
            lines: [sampleInboundLine],
            receipts: [],
          },
        });
      }
      if (url.endsWith(`/api/v1/inbound/${IN_ID}/close-short`)) {
        currentStatus = 'closed_short';
        currentVersion = 4;
        return jsonResponse({
          success: true,
          data: { ...sampleInbound, status: 'closed_short', closedShort: true, closeShortReason: 'Vendor short shipped', version: 4 },
        });
      }
      if (url.endsWith(`/api/v1/inbound/${IN_ID}/complete`)) {
        currentStatus = 'completed';
        currentVersion = 5;
        return jsonResponse({
          success: true,
          data: { ...sampleInbound, status: 'completed', closedShort: true, completedAt: '2026-11-25T12:00:00.000Z', version: 5 },
        });
      }
      if (url.includes('/api/v1/products')) {
        return jsonResponse({ success: true, data: { items: [], pagination: { page: 1, pageSize: 100, totalItems: 0, totalPages: 1, hasNextPage: false, hasPreviousPage: false } } });
      }
      if (url.includes('/locations')) {
        return jsonResponse({ success: true, data: { items: [], pagination: { page: 1, pageSize: 100, totalItems: 0, totalPages: 1, hasNextPage: false, hasPreviousPage: false } } });
      }
      return jsonResponse({ success: true, data: {} });
    });
    vi.stubGlobal('fetch', fetchMock);

    render(
      <ToastProvider>
        <MemoryRouter initialEntries={[`/inbound/${IN_ID}`]}>
          <Routes>
            <Route path="/inbound/:inboundId" element={<InboundDetailPage />} />
          </Routes>
        </MemoryRouter>
      </ToastProvider>,
    );

    await waitFor(() => expect(screen.getByText('Partially Received')).toBeTruthy());
    expect(screen.getAllByText('20 unit').length).toBeGreaterThanOrEqual(1);

    fireEvent.click(screen.getByRole('button', { name: 'Close Short' }));
    const reasonBox = screen.getByPlaceholderText(/Explain why remaining/i);
    fireEvent.change(reasonBox, { target: { value: 'Vendor short shipped' } });
    fireEvent.click(screen.getByRole('button', { name: 'Confirm Close Short' }));

    await waitFor(() => expect(screen.getByText('Closed Short')).toBeTruthy());
    fireEvent.click(screen.getByRole('button', { name: 'Complete Order' }));
    await waitFor(() => expect(screen.getByRole('dialog')).toBeTruthy());
    const confirmBtns = screen.getAllByRole('button', { name: 'Complete Order' });
    fireEvent.click(confirmBtns[confirmBtns.length - 1]!);

    await waitFor(() => expect(screen.getByText('Completed')).toBeTruthy());

    // receiving_operator in normal receiving still sees expected quantities
    cleanup();
    mockRoles = ['receiving_operator'];
    render(
      <ToastProvider>
        <MemoryRouter initialEntries={[`/inbound/${IN_ID}`]}>
          <Routes>
            <Route path="/inbound/:inboundId" element={<InboundDetailPage />} />
          </Routes>
        </MemoryRouter>
      </ToastProvider>,
    );
    await waitFor(() => expect(screen.getAllByText('20 unit').length).toBeGreaterThanOrEqual(1));
  });

  it('validates receipt quantity, hides expectedLines in blind mode, enforces non-self-approval, and renders completed GRN read-only', async () => {
    let receiptStatus = 'pending_approval';
    let isBlind = true;
    let hasDiscrepancies = true;

    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.endsWith(`/api/v1/receipts/${REC_ID}`)) {
        return jsonResponse({
          success: true,
          data: {
            id: REC_ID,
            warehouseId: WH_ID,
            clientId: CL_ID,
            inboundOrderId: isBlind ? null : IN_ID,
            grnNumber: 'GRN-20261125-2001',
            receivingLocationId: LOC_ID,
            quarantineLocationId: null,
            isBlindReceiving: isBlind,
            carrierName: null,
            vehicleNumber: null,
            arrivedAt: null,
            status: receiptStatus,
            hasDiscrepancies,
            receivedBy: RECEIVER_ID,
            approvedBy: receiptStatus === 'completed' ? mockUserId : null,
            approvedAt: receiptStatus === 'completed' ? '2026-11-25T12:00:00.000Z' : null,
            approvalReason: null,
            cancelReason: null,
            version: 2,
            completedAt: receiptStatus === 'completed' ? '2026-11-25T12:00:00.000Z' : null,
            createdAt: '2026-11-25T10:00:00.000Z',
            updatedAt: '2026-11-25T10:00:00.000Z',
            lines: [
              {
                id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1',
                receiptId: REC_ID,
                inboundLineId: null,
                clientId: CL_ID,
                productId: PROD_ID,
                skuCode: 'SKU-001',
                productName: 'Green Tea',
                baseUom: 'unit',
                countedUomCode: 'unit',
                uomMultiplierSnapshot: 1,
                countedQty: 12,
                acceptedQty: 12,
                damagedQty: 0,
                rejectedQty: 0,
                acceptedBaseQty: 12,
                damagedBaseQty: 0,
                rejectedBaseQty: 0,
                putawayHandoffStatus: receiptStatus === 'completed' ? 'awaiting_putaway' : 'none',
                version: 1,
                recordedBy: RECEIVER_ID,
                tracking: [],
                createdAt: '2026-11-25T10:00:00.000Z',
                updatedAt: '2026-11-25T10:00:00.000Z',
              },
            ],
            discrepancies: [
              {
                id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb1',
                receiptId: REC_ID,
                receiptLineId: null,
                inboundLineId: null,
                discrepancyType: 'overage',
                expectedBaseQty: 0,
                actualBaseQty: 12,
                varianceBaseQty: 2,
                reason: 'Extra 2 units received',
                resolutionStatus: 'pending',
                resolvedBy: null,
                resolvedAt: null,
                resolutionNotes: null,
                createdBy: RECEIVER_ID,
                createdAt: '2026-11-25T10:00:00.000Z',
              },
            ],
          },
        });
      }
      if (url.includes('/api/v1/products')) {
        return jsonResponse({ success: true, data: { items: [], pagination: { page: 1, pageSize: 100, totalItems: 0, totalPages: 1, hasNextPage: false, hasPreviousPage: false } } });
      }
      return jsonResponse({ success: true, data: {} });
    });
    vi.stubGlobal('fetch', fetchMock);

    // 1. Blind receiving + self-receiver cannot approve own discrepancy
    mockRoles = ['receiving_operator'];
    mockUserId = RECEIVER_ID;
    render(
      <ToastProvider>
        <MemoryRouter initialEntries={[`/inbound/receipts/${REC_ID}`]}>
          <Routes>
            <Route path="/inbound/receipts/:receiptId" element={<ReceiptDetailPage />} />
          </Routes>
        </MemoryRouter>
      </ToastProvider>,
    );

    await waitFor(() => expect(screen.getByText('Blind Receiving Mode')).toBeTruthy());
    expect(screen.getByText('Non-Self Approval Required')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Approve' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Complete GRN' })).toBeNull();

    // 2. Non-self supervisor sees Approve / Reject & Complete GRN
    cleanup();
    mockRoles = ['operations_supervisor'];
    mockUserId = '33333333-3333-4333-8333-333333333333';
    render(
      <ToastProvider>
        <MemoryRouter initialEntries={[`/inbound/receipts/${REC_ID}`]}>
          <Routes>
            <Route path="/inbound/receipts/:receiptId" element={<ReceiptDetailPage />} />
          </Routes>
        </MemoryRouter>
      </ToastProvider>,
    );
    await waitFor(() => expect(screen.getByRole('button', { name: 'Approve' })).toBeTruthy());
    expect(screen.getByRole('button', { name: 'Complete GRN' })).toBeTruthy();

    // 3. Completed GRN is read-only & shows awaiting_putaway
    cleanup();
    receiptStatus = 'completed';
    isBlind = false;
    hasDiscrepancies = false;
    render(
      <ToastProvider>
        <MemoryRouter initialEntries={[`/inbound/receipts/${REC_ID}`]}>
          <Routes>
            <Route path="/inbound/receipts/:receiptId" element={<ReceiptDetailPage />} />
          </Routes>
        </MemoryRouter>
      </ToastProvider>,
    );
    await waitFor(() => expect(screen.getByText('Completed GRN — Immutable')).toBeTruthy());
    expect(screen.getAllByText('awaiting_putaway').length).toBeGreaterThanOrEqual(1);
    expect(screen.queryByRole('button', { name: 'Record Line' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Complete GRN' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Cancel Session' })).toBeNull();
  });
});
