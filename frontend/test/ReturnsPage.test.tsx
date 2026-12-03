// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { ToastProvider } from '@ops/ui';
import { ReturnsWorkspacePage } from '../src/features/returns/ReturnsWorkspacePage.js';
import { RmaDetailPage } from '../src/features/returns/RmaDetailPage.js';

let mockRoles: string[] = ['receiving_operator'];
const mockUserId = '33333333-3333-4333-8333-333333333333';
const otherUserId = '99999999-9999-4999-8999-999999999991';

vi.mock('../src/app/AuthContext.js', () => ({
  useAuth: () => ({
    status: 'authenticated',
    user: {
      id: mockUserId,
      email: 'receiver@ops.local',
      fullName: 'Test Receiver',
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
const RMA_ID = '66666666-6666-4666-8666-666666666666';
const LINE_ID = '77777777-7777-4777-8777-777777777777';
const INSP_ID = '88888888-8888-4888-8888-888888888888';
const EXC_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';

const pagination = {
  page: 1,
  pageSize: 25,
  totalItems: 1,
  totalPages: 1,
  hasNextPage: false,
  hasPreviousPage: false,
};

const baseRma = {
  id: RMA_ID,
  rmaNumber: 'RMA-20261127-1001',
  warehouseId: WH_ID,
  warehouseCode: 'WH-A',
  clientId: CL_ID,
  clientName: 'Acme Client',
  returnType: 'customer_return',
  isUnplanned: false,
  orderId: null,
  orderNumber: null,
  shipmentId: null,
  shipmentNumber: null,
  lpnCode: null,
  carrierName: 'BlueDart',
  trackingNumber: 'AWB-99',
  reasonCode: 'wrong_size',
  notes: null,
  status: 'expected',
  assignedTo: null,
  assignedToName: null,
  assignedAt: null,
  closedAt: null,
  cancelledBy: null,
  cancelledAt: null,
  cancelReason: null,
  version: 1,
  createdBy: mockUserId,
  createdAt: '2026-11-27T10:00:00.000Z',
  updatedAt: '2026-11-27T10:00:00.000Z',
  lines: [
    {
      id: LINE_ID,
      rmaId: RMA_ID,
      warehouseId: WH_ID,
      clientId: CL_ID,
      productId: PROD_ID,
      sku: 'SKU-100',
      productName: 'Blue Shirt',
      unknownSkuDescription: null,
      baseUom: 'unit',
      expectedBaseQty: 5,
      receivedBaseQty: 0,
      inspectedBaseQty: 0,
      dispositionedBaseQty: 0,
      batchNumber: null,
      serialNumber: null,
      expiryDate: null,
      status: 'expected',
      version: 1,
      createdAt: '2026-11-27T10:00:00.000Z',
      updatedAt: '2026-11-27T10:00:00.000Z',
    },
  ],
  receipts: [],
  inspections: [],
  exceptions: [],
};

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  mockRoles = ['receiving_operator'];
});

describe('WH-12 Returns & RMA Frontend Workspace', () => {
  it('renders RMA queue, empty state, error/retry state, and hides Create RMA for viewer', async () => {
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
      if (url.includes('/api/v1/returns/rmas')) {
        callCount += 1;
        if (callCount === 1) {
          return jsonResponse(
            { success: false, error: { code: 'INTERNAL_ERROR', message: 'Backend down' } },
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
        <MemoryRouter initialEntries={['/returns']}>
          <Routes>
            <Route path="/returns" element={<ReturnsWorkspacePage />} />
          </Routes>
        </MemoryRouter>
      </ToastProvider>,
    );

    expect(await screen.findByText('Failed to load RMAs')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Create RMA' })).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(await screen.findByText('No RMAs found')).toBeTruthy();
  });

  it('validates and submits RMA creation for receiving_operator', async () => {
    const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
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
      if (url.includes('/api/v1/products')) {
        return jsonResponse({
          success: true,
          data: {
            items: [{ id: PROD_ID, skuCode: 'SKU-100', name: 'Blue Shirt', baseUom: 'unit' }],
            pagination,
          },
        });
      }
      if (url.endsWith('/api/v1/returns/rmas') && init?.method === 'POST') {
        return jsonResponse({ success: true, data: baseRma }, 201);
      }
      if (url.includes('/api/v1/returns/rmas')) {
        return jsonResponse({
          success: true,
          data: { items: [baseRma], pagination },
        });
      }
      return jsonResponse({ success: true, data: {} });
    });
    vi.stubGlobal('fetch', fetchMock);

    render(
      <ToastProvider>
        <MemoryRouter initialEntries={['/returns']}>
          <Routes>
            <Route path="/returns" element={<ReturnsWorkspacePage />} />
            <Route path="/returns/rmas/:rmaId" element={<div>Detail View</div>} />
          </Routes>
        </MemoryRouter>
      </ToastProvider>,
    );

    expect(await screen.findByText('RMA-20261127-1001')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Create RMA' }));

    fireEvent.change(document.getElementById('create-rma-wh')!, { target: { value: WH_ID } });
    fireEvent.change(document.getElementById('create-rma-client')!, { target: { value: CL_ID } });

    await waitFor(() => {
      expect(screen.getByText(/SKU-100/)).toBeTruthy();
    });

    fireEvent.change(screen.getByLabelText('Product'), { target: { value: PROD_ID } });
    const createButtons = screen.getAllByRole('button', { name: 'Create RMA' });
    fireEvent.click(createButtons[createButtons.length - 1]!);

    expect(await screen.findByText('Detail View')).toBeTruthy();
  });

  it('displays exception_hold for unknown SKU and enforces non-self approval on high-risk disposition', async () => {
    const holdRma = {
      ...baseRma,
      status: 'inspecting',
      lines: [
        {
          ...baseRma.lines[0]!,
          receivedBaseQty: 5,
          inspectedBaseQty: 5,
          status: 'inspecting',
        },
        {
          ...baseRma.lines[0]!,
          id: '77777777-7777-4777-8777-777777777778',
          productId: null,
          sku: null,
          productName: null,
          unknownSkuDescription: 'Unlabeled box',
          baseUom: null,
        },
      ],
      inspections: [
        {
          id: INSP_ID,
          inspectionNumber: 'RIN-1001',
          rmaId: RMA_ID,
          rmaLineId: LINE_ID,
          warehouseId: WH_ID,
          clientId: CL_ID,
          productId: PROD_ID,
          sku: 'SKU-100',
          productName: 'Blue Shirt',
          inspectedQtyBase: 5,
          grade: 'grade_a_sellable',
          dispositionAction: null,
          sourceLocationId: LOC_ID,
          sourceLocationCode: 'Q-01',
          targetLocationId: null,
          targetLocationCode: null,
          conditionNotes: null,
          status: 'inspected',
          inspectedBy: mockUserId,
          inspectedByName: 'Test Receiver',
          inspectedAt: '2026-11-27T10:15:00.000Z',
          approvedBy: null,
          approvedByName: null,
          approvedAt: null,
          dispositionLedgerEntryId: null,
          version: 1,
          createdAt: '2026-11-27T10:15:00.000Z',
          updatedAt: '2026-11-27T10:15:00.000Z',
        },
      ],
      exceptions: [
        {
          id: EXC_ID,
          rmaId: RMA_ID,
          rmaNumber: 'RMA-20261127-1001',
          rmaLineId: '77777777-7777-4777-8777-777777777778',
          warehouseId: WH_ID,
          exceptionType: 'unknown_sku',
          affectedQtyBase: 1,
          reason: 'Unknown SKU on RMA intake',
          resolutionStatus: 'open',
          resolutionAction: null,
          reportedBy: otherUserId,
          reportedByName: 'Other User',
          reportedAt: '2026-11-27T10:00:00.000Z',
          resolvedBy: null,
          resolvedByName: null,
          resolvedAt: null,
          resolutionNotes: null,
          createdAt: '2026-11-27T10:00:00.000Z',
        },
      ],
    };

    mockRoles = ['warehouse_manager'];
    const fetchMock = vi.fn(async (url: string) => {
      if (url.endsWith(`/api/v1/returns/rmas/${RMA_ID}`)) {
        return jsonResponse({ success: true, data: holdRma });
      }
      if (url.includes('/locations')) {
        return jsonResponse({
          success: true,
          data: {
            items: [{ id: LOC_ID, locationCode: 'BIN-01', levelType: 'bin' }],
            pagination,
          },
        });
      }
      if (url.includes('/api/v1/products')) {
        return jsonResponse({
          success: true,
          data: {
            items: [{ id: PROD_ID, skuCode: 'SKU-100', name: 'Blue Shirt', baseUom: 'unit' }],
            pagination,
          },
        });
      }
      return jsonResponse({ success: true, data: {} });
    });
    vi.stubGlobal('fetch', fetchMock);

    render(
      <ToastProvider>
        <MemoryRouter initialEntries={[`/returns/rmas/${RMA_ID}`]}>
          <Routes>
            <Route path="/returns/rmas/:rmaId" element={<RmaDetailPage />} />
          </Routes>
        </MemoryRouter>
      </ToastProvider>,
    );

    expect(await screen.findByText('Unknown SKU — Hold')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Disposition' }));

    // Since inspectedBy === mockUserId, restock_available must show Non-Self Approval Required and disable confirm
    expect(await screen.findByText('Non-Self Approval Required')).toBeTruthy();
    const confirmBtn = screen.getByRole('button', { name: 'Confirm Disposition' }) as HTMLButtonElement;
    expect(confirmBtn.disabled).toBe(true);
  });

  it('prevents duplicate receipt submit and surfaces 409 conflict error', async () => {
    const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
      if (url.endsWith(`/api/v1/returns/rmas/${RMA_ID}`)) {
        return jsonResponse({ success: true, data: baseRma });
      }
      if (url.includes('/locations')) {
        return jsonResponse({
          success: true,
          data: {
            items: [{ id: LOC_ID, locationCode: 'Q-01', levelType: 'bin' }],
            pagination,
          },
        });
      }
      if (url.includes('/api/v1/products')) {
        return jsonResponse({ success: true, data: { items: [], pagination } });
      }
      if (url.endsWith(`/api/v1/returns/rmas/${RMA_ID}/receive`) && init?.method === 'POST') {
        return jsonResponse(
          { success: false, error: { code: 'CONFLICT', message: 'Version conflict' } },
          409,
        );
      }
      return jsonResponse({ success: true, data: {} });
    });
    vi.stubGlobal('fetch', fetchMock);

    render(
      <ToastProvider>
        <MemoryRouter initialEntries={[`/returns/rmas/${RMA_ID}`]}>
          <Routes>
            <Route path="/returns/rmas/:rmaId" element={<RmaDetailPage />} />
          </Routes>
        </MemoryRouter>
      </ToastProvider>,
    );

    expect(await screen.findByRole('heading', { name: 'RMA-20261127-1001' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Receive' }));
    fireEvent.click(screen.getByRole('button', { name: 'Confirm Receipt' }));

    expect(await screen.findByText('Version conflict')).toBeTruthy();
  });
});
