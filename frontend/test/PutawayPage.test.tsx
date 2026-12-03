// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { ToastProvider } from '@ops/ui';
import { PutawayWorkspacePage } from '../src/features/putaway/PutawayWorkspacePage.js';
import { PutawayTaskDetailPage } from '../src/features/putaway/PutawayTaskDetailPage.js';

let mockRoles: string[] = ['operations_supervisor'];
let mockUserId = '33333333-3333-4333-8333-333333333333';
let mockAccessibleWarehouses: string[] = ['11111111-1111-4111-8111-111111111111'];
let mockGlobalAccess = true;

vi.mock('../src/app/AuthContext.js', () => ({
  useAuth: () => ({
    status: 'authenticated',
    user: {
      id: mockUserId,
      email: 'sup@ops.local',
      fullName: 'Operations Supervisor',
      roles: mockRoles,
      hasGlobalWarehouseAccess: mockGlobalAccess,
      warehouseIds: mockAccessibleWarehouses,
    },
    errorMessage: null,
    login: vi.fn(),
    logout: vi.fn(),
    refreshSession: vi.fn(),
    hasAnyRole: (allowed: readonly string[]) => mockRoles.some((r) => allowed.includes(r)),
    canAccessWarehouse: (whId: string) =>
      mockGlobalAccess || mockAccessibleWarehouses.includes(whId),
  }),
}));

function jsonResponse(body: unknown, status = 200) {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
  };
}

const WH_A = '11111111-1111-4111-8111-111111111111';
const WH_B = '11111111-1111-4111-8111-111111111112';
const CL_ID = '22222222-2222-4222-8222-222222222222';
const PROD_ID = '44444444-4444-4444-8444-444444444444';
const RCV_LOC_ID = '55555555-5555-4555-8555-555555555551';
const BIN_A_ID = '55555555-5555-4555-8555-555555555552';
const BIN_B_ID = '55555555-5555-4555-8555-555555555553';
const QRN_ID = '55555555-5555-4555-8555-555555555554';
const REC_ID = '66666666-6666-4666-8666-666666666666';
const LINE_ID = '77777777-7777-4777-8777-777777777777';
const TASK_ID = '88888888-8888-4888-8888-888888888888';
const OTHER_USER_ID = '99999999-9999-4999-8999-999999999999';

const basePagination = {
  page: 1,
  pageSize: 25,
  totalItems: 1,
  totalPages: 1,
  hasNextPage: false,
  hasPreviousPage: false,
};

const sampleTask = {
  id: TASK_ID,
  taskNumber: 'PUT-20261126-1001',
  warehouseId: WH_A,
  clientId: CL_ID,
  receiptId: REC_ID,
  receiptLineId: LINE_ID,
  grnNumber: 'GRN-1001',
  productId: PROD_ID,
  skuCode: 'SKU-PUT-01',
  productName: 'Cold Brew Pack',
  baseUom: 'unit',
  sourceLocationId: RCV_LOC_ID,
  sourceLocationCode: 'RCV-01',
  plannedLocationId: BIN_A_ID,
  plannedLocationCode: 'BIN-A1',
  status: 'pending' as const,
  priority: 'high' as const,
  targetQtyBase: 10,
  placedQtyBase: 0,
  adjustmentPendingQtyBase: 0,
  reconciledQtyBase: 0,
  outstandingQtyBase: 10,
  wh06ReconciliationRefId: null,
  assignedTo: null,
  assignedToName: null,
  assignedAt: null,
  startedAt: null,
  completedAt: null,
  cancelledAt: null,
  cancelledBy: null,
  cancelReason: null,
  version: 1,
  createdBy: OTHER_USER_ID,
  createdAt: '2026-11-26T08:00:00.000Z',
  updatedAt: '2026-11-26T08:00:00.000Z',
};

const sampleLocations = [
  {
    id: BIN_A_ID,
    warehouseId: WH_A,
    zoneId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    locationCode: 'BIN-A1',
    locationType: 'storage',
    levelType: 'bin',
    isLeafStorable: true,
    isPutawayEligible: true,
    isPickingEligible: true,
    capacityEnforcement: 'advisory',
    status: 'active',
  },
  {
    id: BIN_B_ID,
    warehouseId: WH_A,
    zoneId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    locationCode: 'BIN-B1',
    locationType: 'storage',
    levelType: 'bin',
    isLeafStorable: true,
    isPutawayEligible: true,
    isPickingEligible: true,
    capacityEnforcement: 'strict',
    status: 'active',
  },
  {
    id: QRN_ID,
    warehouseId: WH_A,
    zoneId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    locationCode: 'QRN-01',
    locationType: 'quarantine',
    levelType: 'floor_bay',
    isLeafStorable: true,
    isPutawayEligible: false,
    isPickingEligible: false,
    capacityEnforcement: 'none',
    status: 'active',
  },
];

describe('Putaway & Storage Workspace (WH-05)', () => {
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    mockRoles = ['operations_supervisor'];
    mockUserId = '33333333-3333-4333-8333-333333333333';
    mockAccessibleWarehouses = [WH_A];
    mockGlobalAccess = true;
  });

  it('renders queue, applies status filter, scopes warehouses, and handles API failure + retry', async () => {
    mockGlobalAccess = false;
    mockAccessibleWarehouses = [WH_A];
    let failFirst = true;

    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('/api/v1/warehouses?')) {
        return jsonResponse({
          success: true,
          data: {
            items: [
              { id: WH_A, code: 'WH-A', name: 'Warehouse A' },
              { id: WH_B, code: 'WH-B', name: 'Warehouse B' },
            ],
            pagination: basePagination,
          },
        });
      }
      if (url.includes('/api/v1/clients?')) {
        return jsonResponse({
          success: true,
          data: { items: [{ id: CL_ID, code: 'ACME', displayName: 'ACME' }], pagination: basePagination },
        });
      }
      if (url.includes('/api/v1/putaway/tasks')) {
        if (failFirst) {
          failFirst = false;
          return jsonResponse({ success: false, error: { message: 'Queue service unavailable' } }, 503);
        }
        return jsonResponse({
          success: true,
          data: { items: [sampleTask], pagination: basePagination },
        });
      }
      return jsonResponse({ success: true, data: { items: [], pagination: basePagination } });
    });
    vi.stubGlobal('fetch', fetchMock);

    render(
      <ToastProvider>
        <MemoryRouter initialEntries={['/putaway']}>
          <Routes>
            <Route path="/putaway" element={<PutawayWorkspacePage />} />
          </Routes>
        </MemoryRouter>
      </ToastProvider>,
    );

    expect(await screen.findByText(/Unable to load putaway task queue/i)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /Retry/i }));

    expect(await screen.findByText('PUT-20261126-1001')).toBeTruthy();
    // Warehouse B should be filtered out by canAccessWarehouse
    expect(screen.queryByText(/Warehouse B/)).toBeNull();

    // Status filter triggers API call with status=in_progress
    fireEvent.change(screen.getByLabelText('Status'), { target: { value: 'in_progress' } });
    await waitFor(() => {
      expect(
        fetchMock.mock.calls.some((call) => String(call[0]).includes('status=in_progress')),
      ).toBe(true);
    });
  });

  it('materializes a putaway task from Awaiting Putaway tab', async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.includes('/api/v1/warehouses/') && url.includes('/locations')) {
        return jsonResponse({
          success: true,
          data: { items: sampleLocations, pagination: basePagination },
        });
      }
      if (url.includes('/api/v1/warehouses?')) {
        return jsonResponse({
          success: true,
          data: { items: [{ id: WH_A, code: 'WH-A', name: 'Warehouse A' }], pagination: basePagination },
        });
      }
      if (url.includes('/api/v1/clients?')) {
        return jsonResponse({
          success: true,
          data: { items: [{ id: CL_ID, code: 'ACME', displayName: 'ACME' }], pagination: basePagination },
        });
      }
      if (url.includes('/api/v1/putaway/awaiting')) {
        return jsonResponse({
          success: true,
          data: {
            items: [
              {
                receiptLineId: LINE_ID,
                receiptId: REC_ID,
                grnNumber: 'GRN-1001',
                warehouseId: WH_A,
                warehouseCode: 'WH-A',
                warehouseName: 'Warehouse A',
                clientId: CL_ID,
                clientCode: 'ACME',
                clientName: 'ACME India',
                productId: PROD_ID,
                skuCode: 'SKU-PUT-01',
                productName: 'Cold Brew Pack',
                baseUom: 'unit',
                trackBatch: true,
                trackSerial: false,
                trackExpiry: true,
                sourceLocationId: RCV_LOC_ID,
                sourceLocationCode: 'RCV-01',
                acceptedBaseQty: 10,
                allocatedTaskQtyBase: 0,
                remainingUnassignedBaseQty: 10,
                completedAt: '2026-11-26T08:00:00.000Z',
              },
            ],
            pagination: basePagination,
          },
        });
      }
      if (url === '/api/v1/putaway/tasks' && init?.method === 'POST') {
        return jsonResponse({ success: true, data: sampleTask }, 201);
      }
      if (url.includes('/api/v1/putaway/tasks/')) {
        return jsonResponse({
          success: true,
          data: { ...sampleTask, placements: [], exceptions: [] },
        });
      }
      return jsonResponse({ success: true, data: { items: [], pagination: basePagination } });
    });
    vi.stubGlobal('fetch', fetchMock);

    render(
      <ToastProvider>
        <MemoryRouter initialEntries={['/putaway']}>
          <Routes>
            <Route path="/putaway" element={<PutawayWorkspacePage />} />
            <Route path="/putaway/tasks/:taskId" element={<PutawayTaskDetailPage />} />
          </Routes>
        </MemoryRouter>
      </ToastProvider>,
    );

    fireEvent.click(await screen.findByRole('tab', { name: /Awaiting Putaway/i }));
    expect(await screen.findByText('GRN-1001')).toBeTruthy();
    expect(screen.getByText('Batch')).toBeTruthy();
    expect(screen.getByText('Expiry')).toBeTruthy();
    expect(screen.getByText(/Src: RCV-01/)).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: /Materialize Task/i }));
    fireEvent.click(await screen.findByRole('button', { name: /Create Putaway Task/i }));

    await waitFor(() => {
      expect(
        fetchMock.mock.calls.some(
          (c) => String(c[0]).endsWith('/api/v1/putaway/tasks') && c[1]?.method === 'POST',
        ),
      ).toBe(true);
    });
  });

  it('enforces role visibility, supports claim/start/multi-bin placement with serial tracking, and shows distinct handoff states', async () => {
    mockRoles = ['receiving_operator'];
    let currentTask = {
      ...sampleTask,
      status: 'pending' as 'pending' | 'assigned' | 'in_progress' | 'completed',
      assignedTo: null as string | null,
      placedQtyBase: 0,
      outstandingQtyBase: 2,
      targetQtyBase: 2,
      placements: [] as Array<Record<string, unknown>>,
      exceptions: [] as Array<Record<string, unknown>>,
    };

    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.endsWith(`/api/v1/putaway/tasks/${TASK_ID}`) && (!init?.method || init.method === 'GET')) {
        return jsonResponse({ success: true, data: currentTask });
      }
      if (url.includes('/api/v1/warehouses/') && url.includes('/locations')) {
        return jsonResponse({ success: true, data: { items: sampleLocations, pagination: basePagination } });
      }
      if (url.includes('/api/v1/warehouses?')) {
        return jsonResponse({
          success: true,
          data: { items: [{ id: WH_A, code: 'WH-A', name: 'Warehouse A' }], pagination: basePagination },
        });
      }
      if (url.includes('/api/v1/clients?')) {
        return jsonResponse({
          success: true,
          data: { items: [{ id: CL_ID, code: 'ACME', displayName: 'ACME' }], pagination: basePagination },
        });
      }
      if (url.endsWith(`/api/v1/products/${PROD_ID}`)) {
        return jsonResponse({
          success: true,
          data: {
            id: PROD_ID,
            skuCode: 'SKU-PUT-01',
            name: 'Cold Brew Pack',
            baseUom: 'unit',
            environmentType: 'ambient',
            hazardClass: 'non_hazardous',
            trackBatch: false,
            trackSerial: true,
            trackExpiry: false,
            uoms: [{ id: '1', uomCode: 'unit', baseQuantityMultiplier: 1, isBaseUom: true }],
            barcodes: [],
          },
        });
      }
      if (url.endsWith(`/api/v1/putaway/tasks/${TASK_ID}/claim`)) {
        currentTask = { ...currentTask, status: 'assigned', assignedTo: mockUserId, version: 2 };
        return jsonResponse({ success: true, data: currentTask });
      }
      if (url.endsWith(`/api/v1/putaway/tasks/${TASK_ID}/start`)) {
        currentTask = { ...currentTask, status: 'in_progress', version: 3 };
        return jsonResponse({ success: true, data: currentTask });
      }
      if (url.endsWith(`/api/v1/putaway/tasks/${TASK_ID}/placements`)) {
        const body = JSON.parse(String(init?.body)) as { actualLocationId: string; placedQty: number };
        const newPlacement = {
          id: `pl-${currentTask.placements.length + 1}`,
          taskId: TASK_ID,
          receiptLineId: LINE_ID,
          warehouseId: WH_A,
          clientId: CL_ID,
          productId: PROD_ID,
          sourceLocationId: RCV_LOC_ID,
          plannedLocationId: BIN_A_ID,
          actualLocationId: body.actualLocationId,
          placedUomCode: 'unit',
          uomMultiplierSnapshot: 1,
          placedQty: body.placedQty,
          placedBaseQty: body.placedQty,
          capacityOverrideAdvisory: false,
          wh06PostingStatus: 'pending',
          wh06PostedAt: null,
          wh06LedgerRefId: null,
          placedBy: mockUserId,
          placedAt: '2026-11-26T09:00:00.000Z',
          tracking: [
            {
              id: 'tr-1',
              placementId: 'pl-1',
              sourceTrackingId: null,
              productId: PROD_ID,
              batchNumber: null,
              serialNumber: 'SN-1',
              expiryDate: null,
              qtyBase: 1,
            },
          ],
        };
        const placed = currentTask.placedQtyBase + body.placedQty;
        const outstanding = 2 - placed;
        currentTask = {
          ...currentTask,
          placedQtyBase: placed,
          outstandingQtyBase: outstanding,
          status: outstanding === 0 ? 'completed' : 'in_progress',
          version: currentTask.version + 1,
          placements: [...currentTask.placements, newPlacement],
        };
        return jsonResponse({ success: true, data: newPlacement }, 201);
      }
      return jsonResponse({ success: true, data: {} });
    });
    vi.stubGlobal('fetch', fetchMock);

    render(
      <ToastProvider>
        <MemoryRouter initialEntries={[`/putaway/tasks/${TASK_ID}`]}>
          <Routes>
            <Route path="/putaway/tasks/:taskId" element={<PutawayTaskDetailPage />} />
          </Routes>
        </MemoryRouter>
      </ToastProvider>,
    );

    // Operator sees Claim Task, does NOT see Assign / Reassign or Cancel Remainder
    expect(await screen.findByRole('button', { name: /Claim Task/i })).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Assign \/ Reassign/i })).toBeNull();
    expect(screen.queryByRole('button', { name: /Cancel Remainder/i })).toBeNull();

    // Claim -> Start
    fireEvent.click(screen.getByRole('button', { name: /Claim Task/i }));
    fireEvent.click(await screen.findByRole('button', { name: /Start Task/i }));

    // Record first partial placement (1 unit into BIN-A1)
    fireEvent.click(await screen.findByRole('button', { name: /Record Placement/i }));
    fireEvent.change(screen.getByLabelText('Placed Quantity'), { target: { value: '1' } });
    // Validation check: missing serial numbers -> error
    fireEvent.click(screen.getByRole('button', { name: 'Submit Placement' }));
    expect(await screen.findByText(/Serial-tracked products require a serial number/i)).toBeTruthy();

    // Remove second serial row, fill first serial, submit
    fireEvent.click(screen.getByRole('button', { name: 'Remove tracking row 2' }));
    fireEvent.change(screen.getByLabelText('Tracking row 1 serial'), { target: { value: 'SN-101' } });
    fireEvent.click(screen.getByRole('button', { name: 'Submit Placement' }));

    expect(await screen.findByText('Physical Placement Recorded')).toBeTruthy();
    expect(screen.getAllByText('WH-06 Posting Pending').length).toBeGreaterThan(0);

    // Record second placement (1 unit into BIN-B1) -> task completed, WH-06 still pending
    fireEvent.click(await screen.findByRole('button', { name: /Record Placement/i }));
    fireEvent.change(screen.getByLabelText('Actual Destination Bin'), { target: { value: BIN_B_ID } });
    fireEvent.change(screen.getByLabelText('Tracking row 1 serial'), { target: { value: 'SN-102' } });
    fireEvent.click(screen.getByRole('button', { name: 'Submit Placement' }));

    expect(await screen.findByText('Putaway Task Completed')).toBeTruthy();
    expect(screen.getAllByText('WH-06 Posting Pending').length).toBeGreaterThan(0);
  });

  it('supports exception creation, non-self resolution block, and cancellation confirmation', async () => {
    mockRoles = ['operations_supervisor'];
    const currentTask = {
      ...sampleTask,
      status: 'exception_hold' as const,
      assignedTo: mockUserId,
      adjustmentPendingQtyBase: 2,
      outstandingQtyBase: 8,
      placements: [],
      exceptions: [
        {
          id: 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeee1',
          taskId: TASK_ID,
          warehouseId: WH_A,
          exceptionType: 'shortfall' as const,
          affectedQtyBase: 2,
          quarantineLocationId: null,
          reason: '2 units missing from staging',
          resolutionStatus: 'pending' as const,
          wh06ReconciliationRefId: null,
          reportedBy: mockUserId,
          resolvedBy: null,
          resolvedAt: null,
          resolutionNotes: null,
          createdAt: '2026-11-26T08:30:00.000Z',
        },
        {
          id: 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeee2',
          taskId: TASK_ID,
          warehouseId: WH_A,
          exceptionType: 'damaged_in_staging' as const,
          affectedQtyBase: 1,
          quarantineLocationId: QRN_ID,
          reason: 'Carton crushed',
          resolutionStatus: 'pending' as const,
          wh06ReconciliationRefId: null,
          reportedBy: OTHER_USER_ID,
          resolvedBy: null,
          resolvedAt: null,
          resolutionNotes: null,
          createdAt: '2026-11-26T08:35:00.000Z',
        },
      ],
    };

    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.endsWith(`/api/v1/putaway/tasks/${TASK_ID}`)) {
        return jsonResponse({ success: true, data: currentTask });
      }
      if (url.includes('/api/v1/putaway/operators')) {
        return jsonResponse({
          success: true,
          data: {
            items: [
              { id: OTHER_USER_ID, fullName: 'Receiving Operator 1', roles: ['receiving_operator'] },
            ],
          },
        });
      }
      if (url.endsWith('/assign')) {
        return jsonResponse({
          success: true,
          data: { ...currentTask, assignedTo: OTHER_USER_ID, assignedToName: 'Receiving Operator 1' },
        });
      }
      if (url.includes('/resolve')) {
        return jsonResponse({
          success: true,
          data: { ...currentTask.exceptions[1], resolutionStatus: 'escalated_to_wh06' },
        });
      }
      if (url.endsWith('/cancel')) {
        return jsonResponse({ success: true, data: { ...currentTask, status: 'cancelled' } });
      }
      return jsonResponse({ success: true, data: { items: [], pagination: basePagination } });
    });
    vi.stubGlobal('fetch', fetchMock);

    render(
      <ToastProvider>
        <MemoryRouter initialEntries={[`/putaway/tasks/${TASK_ID}`]}>
          <Routes>
            <Route path="/putaway/tasks/:taskId" element={<PutawayTaskDetailPage />} />
          </Routes>
        </MemoryRouter>
      </ToastProvider>,
    );

    // Self-reported exception shows blocked message; other user's exception has Resolve button
    expect(await screen.findByText('Self-resolution blocked')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Resolve' }));
    fireEvent.change(screen.getByLabelText('Resolution Notes'), {
      target: { value: 'Escalated to WH-06 inventory adjustment' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Confirm Resolution' }));

    await waitFor(() => {
      expect(fetchMock.mock.calls.some((c) => String(c[0]).includes('/resolve'))).toBe(true);
    });

    // Cancel remainder with ConfirmationDialog
    fireEvent.click(screen.getByRole('button', { name: /Cancel Remainder/i }));
    fireEvent.change(screen.getByLabelText('Cancellation Reason'), {
      target: { value: 'Short-closed remainder after supervisor audit' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Review Cancellation/i }));
    expect(await screen.findByText('Confirm Putaway Task Cancellation')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Cancel Task' }));

    await waitFor(() => {
      expect(fetchMock.mock.calls.some((c) => String(c[0]).endsWith('/cancel'))).toBe(true);
    });
  });

  it('allows supervisor assignment via warehouse-scoped operator select without UUID entry', async () => {
    mockRoles = ['operations_supervisor'];
    const currentTask = {
      ...sampleTask,
      status: 'pending' as const,
      placements: [],
      exceptions: [],
    };
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.endsWith(`/api/v1/putaway/tasks/${TASK_ID}`)) {
        return jsonResponse({ success: true, data: currentTask });
      }
      if (url.includes('/api/v1/putaway/operators')) {
        return jsonResponse({
          success: true,
          data: {
            items: [
              { id: OTHER_USER_ID, fullName: 'Receiving Operator 1', roles: ['receiving_operator'] },
            ],
          },
        });
      }
      if (url.endsWith('/assign')) {
        return jsonResponse({
          success: true,
          data: { ...currentTask, status: 'assigned', assignedTo: OTHER_USER_ID, assignedToName: 'Receiving Operator 1' },
        });
      }
      return jsonResponse({ success: true, data: { items: [], pagination: basePagination } });
    });
    vi.stubGlobal('fetch', fetchMock);

    render(
      <ToastProvider>
        <MemoryRouter initialEntries={[`/putaway/tasks/${TASK_ID}`]}>
          <Routes>
            <Route path="/putaway/tasks/:taskId" element={<PutawayTaskDetailPage />} />
          </Routes>
        </MemoryRouter>
      </ToastProvider>,
    );

    fireEvent.click(await screen.findByRole('button', { name: /Assign \/ Reassign/i }));
    expect(await screen.findByText(/Receiving Operator 1/)).toBeTruthy();
    fireEvent.change(screen.getByLabelText('Operator'), { target: { value: OTHER_USER_ID } });
    fireEvent.click(screen.getByRole('button', { name: 'Save Assignment' }));

    await waitFor(() => {
      expect(fetchMock.mock.calls.some((c) => String(c[0]).endsWith('/assign'))).toBe(true);
    });
  });
});
