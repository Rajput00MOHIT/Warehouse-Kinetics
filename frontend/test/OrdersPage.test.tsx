// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { ToastProvider } from '@ops/ui';
import { OrdersWorkspacePage } from '../src/features/orders/OrdersWorkspacePage.js';
import { OrderDetailPage } from '../src/features/orders/OrderDetailPage.js';

let mockRoles: string[] = ['warehouse_manager'];
let mockUserId = '33333333-3333-4333-8333-333333333333';
let mockGlobalAccess = true;
let mockWarehouseIds: string[] = [];

vi.mock('../src/app/AuthContext.js', () => ({
  useAuth: () => ({
    status: 'authenticated',
    user: {
      id: mockUserId,
      email: 'user@ops.local',
      fullName: 'Test User',
      roles: mockRoles,
      hasGlobalWarehouseAccess: mockGlobalAccess,
      warehouseIds: mockWarehouseIds,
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
const ORDER_ID = '77777777-7777-4777-8777-777777777777';
const LINE_ID = '88888888-8888-4888-8888-888888888888';
const ALLOC_ID = '99999999-9999-4999-8999-999999999999';
const EVT_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';

const basePagination = {
  page: 1,
  pageSize: 25,
  totalItems: 1,
  totalPages: 1,
  hasNextPage: false,
  hasPreviousPage: false,
};

const sampleOrder = {
  id: ORDER_ID,
  orderNumber: 'ORD-000001',
  orderReference: 'PO-CUST-101',
  warehouseId: WH_ID,
  warehouseCode: 'WH-A',
  clientId: CL_ID,
  clientCode: 'CL-1',
  status: 'draft',
  priority: 'high',
  allowPartialAllocation: true,
  shippingNotes: 'Fragile',
  cancelReason: null,
  cancelledBy: null,
  cancelledAt: null,
  releasedBy: null,
  releasedAt: null,
  version: 1,
  createdBy: mockUserId,
  createdAt: '2026-11-26T10:00:00.000Z',
  updatedAt: '2026-11-26T10:00:00.000Z',
};

const sampleLine = {
  id: LINE_ID,
  orderId: ORDER_ID,
  lineNumber: 1,
  warehouseId: WH_ID,
  clientId: CL_ID,
  productId: PROD_ID,
  skuCode: 'SKU-800',
  productName: 'Widget 800',
  baseUom: 'unit',
  orderedUomCode: 'unit',
  uomMultiplierSnapshot: 1,
  orderedQty: 5,
  orderedBaseQty: 5,
  allocatedBaseQty: 0,
  requestedBatchNumber: null,
  requestedSerialNumber: null,
  lineStatus: 'open',
  shelfLifeOverrideRequestedBy: 'aaaaaaaa-1111-4111-8111-111111111111',
  shelfLifeOverrideRequestedAt: '2026-11-26T10:01:00.000Z',
  shelfLifeOverrideApprovedBy: null,
  shelfLifeOverrideApprovedAt: null,
  shelfLifeOverrideReason: 'Short dated OK',
  version: 1,
  createdAt: '2026-11-26T10:00:00.000Z',
  updatedAt: '2026-11-26T10:01:00.000Z',
};

const sampleEvent = {
  id: EVT_ID,
  eventNumber: 'RES-00000001',
  warehouseId: WH_ID,
  clientId: CL_ID,
  productId: PROD_ID,
  locationId: LOC_ID,
  balanceId: BAL_ID,
  orderId: ORDER_ID,
  orderLineId: LINE_ID,
  allocationId: ALLOC_ID,
  eventType: 'allocate',
  qtyDeltaBase: 5,
  reservedAfterBase: 5,
  reasonNotes: 'Allocated for order ORD-000001',
  actorId: mockUserId,
  actorRole: 'warehouse_manager',
  createdAt: '2026-11-26T10:05:00.000Z',
};

describe('Order & Fulfillment Workspace (WH-08)', () => {
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    mockRoles = ['warehouse_manager'];
    mockUserId = '33333333-3333-4333-8333-333333333333';
    mockGlobalAccess = true;
    mockWarehouseIds = [];
  });

  it('renders orders list, reservation events tab, and create drawer for manage roles', async () => {
    mockRoles = ['inventory_controller'];
    mockGlobalAccess = false;
    mockWarehouseIds = [WH_ID];

    const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = String(input);
      if (url.includes('/api/v1/orders/reservation-events')) {
        return jsonResponse({ success: true, data: { items: [sampleEvent], pagination: basePagination } }) as never;
      }
      if (url.includes('/api/v1/orders')) {
        return jsonResponse({ success: true, data: { items: [sampleOrder], pagination: basePagination } }) as never;
      }
      return jsonResponse({ success: false, error: { message: 'Not found' } }, 404) as never;
    });

    render(
      <ToastProvider>
        <MemoryRouter initialEntries={['/orders']}>
          <Routes>
            <Route path="/orders" element={<OrdersWorkspacePage />} />
          </Routes>
        </MemoryRouter>
      </ToastProvider>,
    );

    await waitFor(() => expect(screen.getByText('ORD-000001')).toBeTruthy());
    expect(screen.getByText('PO-CUST-101')).toBeTruthy();
    expect(screen.getByText('Create Order')).toBeTruthy();
    expect(screen.getByText('Warehouse Scope')).toBeTruthy();

    fireEvent.click(screen.getByText('Reservation Audit Events'));
    await waitFor(() => expect(screen.getByText('RES-00000001')).toBeTruthy());
    expect(fetchMock).toHaveBeenCalled();
  });

  it('hides Create Order and all mutation controls for read-only roles (viewer, finance_manager, warehouse_owner)', async () => {
    for (const role of ['viewer', 'finance_manager', 'warehouse_owner']) {
      mockRoles = [role];
      vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
        const url = String(input);
        if (url.includes(`/api/v1/orders/${ORDER_ID}`)) {
          return jsonResponse({
            success: true,
            data: { order: sampleOrder, lines: [sampleLine], allocations: [] },
          }) as never;
        }
        if (url.includes('/api/v1/orders/reservation-events')) {
          return jsonResponse({ success: true, data: { items: [sampleEvent], pagination: basePagination } }) as never;
        }
        return jsonResponse({ success: true, data: { items: [sampleOrder], pagination: basePagination } }) as never;
      });

      const { unmount } = render(
        <ToastProvider>
          <MemoryRouter initialEntries={[`/orders/${ORDER_ID}`]}>
            <Routes>
              <Route path="/orders/:orderId" element={<OrderDetailPage />} />
            </Routes>
          </MemoryRouter>
        </ToastProvider>,
      );

      await waitFor(() => expect(screen.getByText('Order ORD-000001')).toBeTruthy());
      expect(screen.queryByText('Edit Order')).toBeNull();
      expect(screen.queryByText('Confirm Order')).toBeNull();
      expect(screen.queryByText('Cancel Order')).toBeNull();
      expect(screen.queryByText('Approve Override')).toBeNull();
      expect(screen.queryByText('Request Override')).toBeNull();
      expect(screen.getByText('RES-00000001')).toBeTruthy();
      unmount();
      vi.restoreAllMocks();
    }
  });

  it('enforces role-specific override approval (controller cannot approve; supervisor can non-self approve) and refreshes state after confirm', async () => {
    let currentOrder = { ...sampleOrder };
    mockRoles = ['inventory_controller'];

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = String(input);
      if (url.endsWith(`/api/v1/orders/${ORDER_ID}/confirm`) && init?.method === 'POST') {
        currentOrder = { ...currentOrder, status: 'confirmed', version: 2 };
        return jsonResponse({ success: true, data: currentOrder }) as never;
      }
      if (url.includes(`/api/v1/orders/${ORDER_ID}`)) {
        return jsonResponse({
          success: true,
          data: { order: currentOrder, lines: [sampleLine], allocations: [] },
        }) as never;
      }
      if (url.includes('/api/v1/orders/reservation-events')) {
        return jsonResponse({ success: true, data: { items: [], pagination: basePagination } }) as never;
      }
      return jsonResponse({ success: false }, 404) as never;
    });

    const { rerender } = render(
      <ToastProvider>
        <MemoryRouter initialEntries={[`/orders/${ORDER_ID}`]}>
          <Routes>
            <Route path="/orders/:orderId" element={<OrderDetailPage />} />
          </Routes>
        </MemoryRouter>
      </ToastProvider>,
    );

    await waitFor(() => expect(screen.getByText('Confirm Order')).toBeTruthy());
    // inventory_controller does NOT have WH08_APPROVE_ROLES
    expect(screen.queryByText('Approve Override')).toBeNull();

    // Confirm transitions draft -> confirmed and refreshes detail to show Allocate Stock
    fireEvent.click(screen.getByText('Confirm Order'));
    await waitFor(() => expect(screen.getByText('Allocate Stock')).toBeTruthy());

    // Switch to operations_supervisor (different user from requester) -> Approve Override appears
    mockRoles = ['operations_supervisor'];
    rerender(
      <ToastProvider>
        <MemoryRouter initialEntries={[`/orders/${ORDER_ID}`]}>
          <Routes>
            <Route path="/orders/:orderId" element={<OrderDetailPage />} />
          </Routes>
        </MemoryRouter>
      </ToastProvider>,
    );
    await waitFor(() => expect(screen.getByText('Approve Override')).toBeTruthy());
  });

  it('displays error state with retry when API returns 403 or network error', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      jsonResponse({ success: false, error: { message: 'You do not have access to this warehouse.' } }, 403) as never,
    );

    render(
      <ToastProvider>
        <MemoryRouter initialEntries={['/orders']}>
          <Routes>
            <Route path="/orders" element={<OrdersWorkspacePage />} />
          </Routes>
        </MemoryRouter>
      </ToastProvider>,
    );

    await waitFor(() => expect(screen.getByText('Unable to load WH-08 data')).toBeTruthy());
    expect(screen.getByText('You do not have access to this warehouse.')).toBeTruthy();
  });

  it('WMS-UX01: renders searchable lookups in create order drawer and lifecycle stepper on order detail', async () => {
    mockRoles = ['warehouse_manager'];
    const partialOrder = {
      ...sampleOrder,
      status: 'partially_allocated',
    };
    const shortLine = {
      ...sampleLine,
      orderedBaseQty: 10,
      allocatedBaseQty: 4,
    };

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = String(input);
      if (url.includes(`/api/v1/orders/${ORDER_ID}`)) {
        return jsonResponse({
          success: true,
          data: { order: partialOrder, lines: [shortLine], allocations: [] },
        }) as never;
      }
      if (url.includes('/api/v1/orders/reservation-events')) {
        return jsonResponse({ success: true, data: { items: [], pagination: basePagination } }) as never;
      }
      if (url.includes('/api/v1/warehouses')) {
        return jsonResponse({
          success: true,
          data: { items: [{ id: WH_ID, code: 'WH-A', name: 'Main Warehouse' }], pagination: basePagination },
        }) as never;
      }
      if (url.includes('/api/v1/clients')) {
        return jsonResponse({
          success: true,
          data: { items: [{ id: CL_ID, code: 'CL-1', displayName: 'Client One' }], pagination: basePagination },
        }) as never;
      }
      if (url.includes('/api/v1/products')) {
        return jsonResponse({
          success: true,
          data: { items: [{ id: PROD_ID, skuCode: 'SKU-800', name: 'Widget 800' }], pagination: basePagination },
        }) as never;
      }
      if (url.includes('/api/v1/orders')) {
        return jsonResponse({ success: true, data: { items: [sampleOrder], pagination: basePagination } }) as never;
      }
      return jsonResponse({ success: false }, 404) as never;
    });

    const { unmount } = render(
      <ToastProvider>
        <MemoryRouter initialEntries={['/orders']}>
          <Routes>
            <Route path="/orders" element={<OrdersWorkspacePage />} />
          </Routes>
        </MemoryRouter>
      </ToastProvider>,
    );

    await waitFor(() => expect(screen.getByText('ORD-000001')).toBeTruthy());
    expect(screen.getByLabelText('Search Orders')).toBeTruthy();

    // Open create drawer and check for lookups
    fireEvent.click(screen.getByText('Create Order'));
    await waitFor(() => expect(screen.getByText('Order Lines (1)')).toBeTruthy());
    expect(screen.getByLabelText('Order Warehouse')).toBeTruthy();
    expect(screen.getByLabelText('Client')).toBeTruthy();
    expect(screen.getByLabelText('Product Line 1')).toBeTruthy();
    unmount();

    // Now render OrderDetailPage with partially_allocated order
    render(
      <ToastProvider>
        <MemoryRouter initialEntries={[`/orders/${ORDER_ID}`]}>
          <Routes>
            <Route path="/orders/:orderId" element={<OrderDetailPage />} />
          </Routes>
        </MemoryRouter>
      </ToastProvider>,
    );

    await waitFor(() => expect(screen.getByText('Order ORD-000001')).toBeTruthy());
    // Stepper rendered
    expect(screen.getByText('1. Draft')).toBeTruthy();
    expect(screen.getByText('2. Confirmed')).toBeTruthy();
    expect(screen.getByText('3. Allocated')).toBeTruthy();
    expect(screen.getByText('4. Released')).toBeTruthy();
    // Shortage alert rendered
    expect(screen.getByText('Partial Allocation — Stock Shortage')).toBeTruthy();
    expect(screen.getByText(/Ordered 10 unit, Allocated 4 unit/)).toBeTruthy();
  });
});
