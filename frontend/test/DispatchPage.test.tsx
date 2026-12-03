// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { ToastProvider } from '@ops/ui';
import { DispatchWorkspacePage } from '../src/features/dispatch/DispatchWorkspacePage.js';
import { ShipmentDetailPage } from '../src/features/dispatch/ShipmentDetailPage.js';

let mockRoles: string[] = ['picking_operator'];
const mockUserId = '33333333-3333-4333-8333-333333333333';
const otherUserId = '99999999-9999-4999-8999-999999999991';

vi.mock('../src/app/AuthContext.js', () => ({
  useAuth: () => ({
    status: 'authenticated',
    user: {
      id: mockUserId,
      email: 'picker@ops.local',
      fullName: 'Test Picker',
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
const ORDER_ID = '44444444-4444-4444-8444-444444444444';
const PACK_TASK_ID = '45555555-5555-4555-8555-555555555555';
const SHIPMENT_ID = '55555555-5555-4555-8555-555555555555';
const PKG_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const SP_ID = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const EXC_ID = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';

const pagination = {
  page: 1,
  pageSize: 25,
  totalItems: 1,
  totalPages: 1,
  hasNextPage: false,
  hasPreviousPage: false,
};

const baseShipment = {
  id: SHIPMENT_ID,
  shipmentNumber: 'SHP-1001',
  warehouseId: WH_ID,
  warehouseCode: 'WH-A',
  clientId: CL_ID,
  clientCode: 'CL-1',
  orderId: ORDER_ID,
  orderNumber: 'ORD-1001',
  packTaskId: PACK_TASK_ID,
  loadId: null,
  loadNumber: null,
  dispatchLocationId: null,
  dispatchLocationCode: null,
  status: 'loading',
  consigneeName: 'Acme Buyer',
  consigneePhone: null,
  consigneeEmail: null,
  deliveryAddressLine1: '42 Harbor Rd',
  deliveryAddressLine2: null,
  deliveryCity: 'Bengaluru',
  deliveryState: null,
  deliveryPostalCode: null,
  deliveryCountry: null,
  carrierName: 'BlueDart',
  serviceLevel: null,
  trackingNumber: 'AWB-123',
  vehicleNumber: null,
  driverName: null,
  handoverNotes: null,
  assignedTo: mockUserId,
  assignedToName: 'Test Picker',
  assignedAt: '2026-11-27T10:00:00.000Z',
  startedAt: '2026-11-27T10:05:00.000Z',
  dispatchedBy: null,
  dispatchedAt: null,
  cancelledBy: null,
  cancelledAt: null,
  cancelReason: null,
  version: 2,
  createdBy: mockUserId,
  createdAt: '2026-11-27T10:00:00.000Z',
  updatedAt: '2026-11-27T10:05:00.000Z',
  packages: [
    {
      id: SP_ID,
      shipmentId: SHIPMENT_ID,
      packageId: PKG_ID,
      packageNumber: 'PKG-001',
      warehouseId: WH_ID,
      clientId: CL_ID,
      lpnCode: 'LPN-001',
      cartonTypeCode: 'CTN-MED',
      weightKg: 2.5,
      isActive: true,
      verifiedLpnCode: null,
      verifiedBy: null,
      verifiedAt: null,
      createdAt: '2026-11-27T10:00:00.000Z',
    },
  ],
};

describe('WH-11 Dispatch Frontend Workspace & Detail (WH11-E01)', () => {
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    mockRoles = ['picking_operator'];
  });

  it('renders shipment queue, role-gated Create Shipment/Load buttons, error retry, and empty state', async () => {
    let mode: 'ok' | 'err' | 'empty' = 'ok';
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = String(input);
      if (url.includes('/api/v1/warehouses')) {
        return jsonResponse({ success: true, data: { items: [], pagination } }) as unknown as Response;
      }
      if (url.includes('/api/v1/dispatch/shipments')) {
        if (mode === 'err') {
          return jsonResponse(
            { success: false, error: { code: 'PERMISSION_DENIED', message: 'Scope denied.' } },
            403,
          ) as unknown as Response;
        }
        if (mode === 'empty') {
          return jsonResponse({
            success: true,
            data: { items: [], pagination: { ...pagination, totalItems: 0 } },
          }) as unknown as Response;
        }
        return jsonResponse({
          success: true,
          data: { items: [baseShipment], pagination },
        }) as unknown as Response;
      }
      return jsonResponse({ success: true, data: {} }) as unknown as Response;
    });

    const { rerender } = render(
      <ToastProvider>
        <MemoryRouter initialEntries={['/dispatch']}>
          <Routes>
            <Route path="/dispatch" element={<DispatchWorkspacePage />} />
          </Routes>
        </MemoryRouter>
      </ToastProvider>,
    );

    await waitFor(() => expect(screen.getByText('SHP-1001')).toBeTruthy());
    expect(screen.queryByText('Create Shipment')).toBeNull();

    mockRoles = ['warehouse_manager'];
    mode = 'err';
    rerender(
      <ToastProvider>
        <MemoryRouter initialEntries={['/dispatch']}>
          <Routes>
            <Route path="/dispatch" element={<DispatchWorkspacePage />} />
          </Routes>
        </MemoryRouter>
      </ToastProvider>,
    );
    await waitFor(() => expect(screen.getByText('Create Shipment')).toBeTruthy());

    // Trigger reload via filter change to observe error -> retry -> empty
    fireEvent.change(screen.getAllByRole('combobox')[1]!, { target: { value: 'staged' } });
    await waitFor(() => expect(screen.getByText('Failed to load shipments')).toBeTruthy());

    mode = 'empty';
    fireEvent.click(screen.getByText('Retry'));
    await waitFor(() => expect(screen.getByText('No shipments found')).toBeTruthy());
  });

  it('supports LPN verification, dispatch confirmation, summary view, and terminal read-only state', async () => {
    let currentShipment = structuredClone(baseShipment);
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = String(input);
      const method = init?.method ?? 'GET';
      if (url.includes('/api/v1/dispatch/exceptions')) {
        return jsonResponse({
          success: true,
          data: { items: [], pagination: { ...pagination, totalItems: 0 } },
        }) as unknown as Response;
      }
      if (url.endsWith(`/api/v1/dispatch/shipments/${SHIPMENT_ID}/summary`)) {
        return jsonResponse({
          success: true,
          data: {
            shipmentId: SHIPMENT_ID,
            shipmentNumber: 'SHP-1001',
            orderId: ORDER_ID,
            orderNumber: 'ORD-1001',
            warehouseId: WH_ID,
            clientId: CL_ID,
            status: currentShipment.status,
            packageCount: 1,
            verifiedPackageCount: 1,
            totalWeightKg: 2.5,
            carrierName: 'BlueDart',
            serviceLevel: null,
            trackingNumber: 'AWB-123',
            vehicleNumber: null,
            driverName: null,
            consigneeName: 'Acme Buyer',
            deliveryAddressLine1: '42 Harbor Rd',
            deliveryCity: 'Bengaluru',
            deliveryState: null,
            deliveryPostalCode: null,
            deliveryCountry: null,
            dispatchedBy: mockUserId,
            dispatchedAt: '2026-11-27T10:15:00.000Z',
            handoverNotes: 'Handed over',
            packages: currentShipment.packages,
          },
        }) as unknown as Response;
      }
      if (url.endsWith(`/api/v1/dispatch/shipments/${SHIPMENT_ID}`) && method === 'GET') {
        return jsonResponse({ success: true, data: currentShipment }) as unknown as Response;
      }
      if (url.endsWith(`/api/v1/dispatch/shipments/${SHIPMENT_ID}/verify-lpn`)) {
        currentShipment = {
          ...currentShipment,
          version: 3,
          packages: [
            {
              ...currentShipment.packages[0]!,
              verifiedLpnCode: 'LPN-001',
              verifiedBy: mockUserId,
              verifiedAt: '2026-11-27T10:10:00.000Z',
            },
          ],
        };
        return jsonResponse({ success: true, data: currentShipment }) as unknown as Response;
      }
      if (url.endsWith(`/api/v1/dispatch/shipments/${SHIPMENT_ID}/confirm`)) {
        currentShipment = {
          ...currentShipment,
          status: 'dispatched',
          dispatchedBy: mockUserId,
          dispatchedAt: '2026-11-27T10:15:00.000Z',
          version: 4,
        };
        return jsonResponse({ success: true, data: { ...currentShipment, idempotentReplay: false } }) as unknown as Response;
      }
      return jsonResponse({ success: true, data: {} }) as unknown as Response;
    });

    render(
      <ToastProvider>
        <MemoryRouter initialEntries={[`/dispatch/shipments/${SHIPMENT_ID}`]}>
          <Routes>
            <Route path="/dispatch/shipments/:shipmentId" element={<ShipmentDetailPage />} />
          </Routes>
        </MemoryRouter>
      </ToastProvider>,
    );

    await waitFor(() => expect(screen.getAllByText('SHP-1001').length).toBeGreaterThan(0));
    expect(screen.getByText('Pending Scan')).toBeTruthy();

    // Verify LPN
    fireEvent.click(screen.getByText('Verify LPN'));
    await waitFor(() => expect(screen.getByText('Confirm LPN Verification')).toBeTruthy());
    fireEvent.change(screen.getByPlaceholderText('LPN-001'), { target: { value: 'LPN-001' } });
    fireEvent.click(screen.getByText('Confirm LPN Verification'));
    await waitFor(() => expect(screen.getByText('Verified')).toBeTruthy());

    // Confirm Dispatch
    fireEvent.click(screen.getByText('Confirm Dispatch'));
    await waitFor(() => expect(screen.getByText('Submit Dispatch Confirmation')).toBeTruthy());
    fireEvent.click(screen.getByText('Submit Dispatch Confirmation'));
    await waitFor(() => expect(screen.getByText('Terminal Shipment')).toBeTruthy());

    // Terminal state hides mutation actions
    expect(screen.queryByText('Edit Carrier / Consignee')).toBeNull();
    expect(screen.queryByText('Confirm Dispatch')).toBeNull();

    // Open Dispatch Summary
    fireEvent.click(screen.getByText('Dispatch Summary'));
    await waitFor(() => expect(screen.getByText('Internal Dispatch Summary')).toBeTruthy());
    expect(screen.getByText('Total Weight: 2.5 kg')).toBeTruthy();
  });

  it('shows pre-dispatch cancel warning, blocks self-resolution, and surfaces 409 conflict errors', async () => {
    mockRoles = ['warehouse_manager'];
    const selfExc = {
      id: EXC_ID,
      shipmentId: SHIPMENT_ID,
      packageId: PKG_ID,
      warehouseId: WH_ID,
      exceptionType: 'damaged_at_dock',
      reason: 'Dented carton',
      resolutionStatus: 'open',
      resolutionAction: null,
      reportedBy: mockUserId,
      reportedAt: '2026-11-27T10:10:00.000Z',
      resolvedBy: null,
      resolvedAt: null,
      resolutionNotes: null,
      createdAt: '2026-11-27T10:10:00.000Z',
    };
    const otherExc = { ...selfExc, id: 'dddddddd-dddd-4ddd-8ddd-dddddddddddd', reportedBy: otherUserId };

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = String(input);
      const method = init?.method ?? 'GET';
      if (url.includes('/api/v1/dispatch/exceptions') && method === 'GET') {
        return jsonResponse({
          success: true,
          data: { items: [selfExc, otherExc], pagination: { ...pagination, totalItems: 2 } },
        }) as unknown as Response;
      }
      if (url.includes('/api/v1/dispatch/operators')) {
        return jsonResponse({ success: true, data: { items: [] } }) as unknown as Response;
      }
      if (url.endsWith(`/api/v1/dispatch/shipments/${SHIPMENT_ID}`) && method === 'GET') {
        return jsonResponse({
          success: true,
          data: { ...baseShipment, status: 'exception_hold' },
        }) as unknown as Response;
      }
      if (url.includes('/resolve')) {
        return jsonResponse(
          { success: false, error: { code: 'CONFLICT', message: 'Exception already resolved.' } },
          409,
        ) as unknown as Response;
      }
      return jsonResponse({ success: true, data: {} }) as unknown as Response;
    });

    render(
      <ToastProvider>
        <MemoryRouter initialEntries={[`/dispatch/shipments/${SHIPMENT_ID}`]}>
          <Routes>
            <Route path="/dispatch/shipments/:shipmentId" element={<ShipmentDetailPage />} />
          </Routes>
        </MemoryRouter>
      </ToastProvider>,
    );

    await waitFor(() => expect(screen.getByText('Self-Resolve Blocked')).toBeTruthy());

    // Pre-dispatch cancel confirmation copy
    fireEvent.click(screen.getByText('Cancel Shipment'));
    await waitFor(() => expect(screen.getByText('Pre-Dispatch Cancellation')).toBeTruthy());
    fireEvent.click(screen.getByText('Keep Shipment'));

    // Resolve other user's exception -> 409 error surfaced
    fireEvent.click(screen.getByText('Resolve'));
    await waitFor(() => expect(screen.getByText('Resolve Dispatch Exception')).toBeTruthy());
    fireEvent.change(screen.getByPlaceholderText('Supervisor resolution notes...'), {
      target: { value: 'Supervisor verified' },
    });
    fireEvent.click(screen.getByText('Confirm Resolution'));
    await waitFor(() => expect(screen.getByText('Exception already resolved.')).toBeTruthy());
  });
});
