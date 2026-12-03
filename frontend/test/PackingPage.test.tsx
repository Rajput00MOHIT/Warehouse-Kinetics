// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { ToastProvider } from '@ops/ui';
import { PackingWorkspacePage } from '../src/features/packing/PackingWorkspacePage.js';
import { PackTaskDetailPage } from '../src/features/packing/PackTaskDetailPage.js';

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
const PICK_TASK_ID = '45555555-5555-4555-8555-555555555555';
const PICK_LINE_ID = '46666666-6666-4666-8666-666666666666';
const TASK_ID = '55555555-5555-4555-8555-555555555555';
const LINE_ID = '66666666-6666-4666-8666-666666666666';
const ALLOC_ID = '77777777-7777-4777-8777-777777777777';
const ORDER_LINE_ID = '88888888-8888-4888-8888-888888888888';
const PROD_ID = '99999999-9999-4999-8999-999999999999';
const PKG_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const EXC_ID = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';

const pagination = {
  page: 1,
  pageSize: 25,
  totalItems: 1,
  totalPages: 1,
  hasNextPage: false,
  hasPreviousPage: false,
};

const baseTask = {
  id: TASK_ID,
  taskNumber: 'PCK-1001',
  warehouseId: WH_ID,
  warehouseCode: 'WH-A',
  clientId: CL_ID,
  clientCode: 'CL-1',
  orderId: ORDER_ID,
  orderNumber: 'ORD-1001',
  pickTaskId: PICK_TASK_ID,
  status: 'in_progress',
  priority: 'high',
  stagingLocationId: null,
  stagingLocationCode: 'STG-01',
  assignedTo: mockUserId,
  assignedToName: 'Test Picker',
  assignedAt: '2026-11-27T09:00:00.000Z',
  startedAt: '2026-11-27T09:05:00.000Z',
  completedAt: null,
  cancelledBy: null,
  cancelledAt: null,
  cancelReason: null,
  version: 2,
  createdBy: mockUserId,
  createdAt: '2026-11-27T09:00:00.000Z',
  updatedAt: '2026-11-27T09:05:00.000Z',
  lines: [
    {
      id: LINE_ID,
      taskId: TASK_ID,
      pickTaskLineId: PICK_LINE_ID,
      orderAllocationId: ALLOC_ID,
      orderLineId: ORDER_LINE_ID,
      warehouseId: WH_ID,
      clientId: CL_ID,
      productId: PROD_ID,
      skuCode: 'SKU-100',
      productName: 'Packable Widget',
      baseUom: 'unit',
      pickedBaseQty: 5,
      packedBaseQty: 3,
      status: 'in_progress',
      batchNumber: null,
      serialNumber: null,
      expiryDate: null,
      version: 1,
      createdAt: '2026-11-27T09:00:00.000Z',
      updatedAt: '2026-11-27T09:05:00.000Z',
    },
  ],
  packages: [
    {
      id: PKG_ID,
      packageNumber: 'PKG-001',
      lpnCode: 'LPN-001',
      taskId: TASK_ID,
      warehouseId: WH_ID,
      clientId: CL_ID,
      orderId: ORDER_ID,
      cartonTypeCode: 'CTN-MED',
      status: 'open',
      weightKg: null,
      lengthCm: null,
      widthCm: null,
      heightCm: null,
      sealedBy: null,
      sealedAt: null,
      voidedBy: null,
      voidedAt: null,
      voidReason: null,
      version: 1,
      createdBy: mockUserId,
      createdAt: '2026-11-27T09:06:00.000Z',
      updatedAt: '2026-11-27T09:06:00.000Z',
      items: [
        {
          id: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
          packageId: PKG_ID,
          taskId: TASK_ID,
          taskLineId: LINE_ID,
          warehouseId: WH_ID,
          clientId: CL_ID,
          productId: PROD_ID,
          skuCode: 'SKU-100',
          productName: 'Packable Widget',
          baseUom: 'unit',
          packedQtyBase: 3,
          batchNumber: null,
          serialNumber: null,
          expiryDate: null,
          isVoided: false,
          idempotencyKey: 'k-init',
          packedBy: mockUserId,
          packedAt: '2026-11-27T09:07:00.000Z',
        },
      ],
    },
  ],
};

describe('WH-10 Packing Frontend Workspace & Detail (WH10-E01)', () => {
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    mockRoles = ['picking_operator'];
  });

  it('renders task queue, empty/error states, and role-gated Materialize button', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = String(input);
      if (url.includes('/api/v1/warehouses')) {
        return jsonResponse({ success: true, data: { items: [], pagination } }) as unknown as Response;
      }
      if (url.includes('/api/v1/packing/tasks')) {
        return jsonResponse({ success: true, data: { items: [baseTask], pagination } }) as unknown as Response;
      }
      return jsonResponse({ success: true, data: {} }) as unknown as Response;
    });

    const { rerender } = render(
      <ToastProvider>
        <MemoryRouter initialEntries={['/packing']}>
          <Routes>
            <Route path="/packing" element={<PackingWorkspacePage />} />
          </Routes>
        </MemoryRouter>
      </ToastProvider>,
    );

    await waitFor(() => expect(screen.getAllByText('PCK-1001').length).toBeGreaterThan(0));
    expect(screen.queryByText('Materialize Pack Task')).toBeNull();

    mockRoles = ['warehouse_manager'];
    rerender(
      <ToastProvider>
        <MemoryRouter initialEntries={['/packing']}>
          <Routes>
            <Route path="/packing" element={<PackingWorkspacePage />} />
          </Routes>
        </MemoryRouter>
      </ToastProvider>,
    );

    await waitFor(() => expect(screen.getByText('Materialize Pack Task')).toBeTruthy());
  });

  it('renders error state when task queue API fails and empty state when no tasks exist', async () => {
    let failMode = true;
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = String(input);
      if (url.includes('/api/v1/warehouses')) {
        return jsonResponse({ success: true, data: { items: [], pagination } }) as unknown as Response;
      }
      if (url.includes('/api/v1/packing/tasks')) {
        if (failMode) {
          return jsonResponse(
            { success: false, error: { code: 'PERMISSION_DENIED', message: 'Warehouse access denied.' } },
            403,
          ) as unknown as Response;
        }
        return jsonResponse({
          success: true,
          data: { items: [], pagination: { ...pagination, totalItems: 0 } },
        }) as unknown as Response;
      }
      return jsonResponse({ success: true, data: {} }) as unknown as Response;
    });

    render(
      <ToastProvider>
        <MemoryRouter initialEntries={['/packing']}>
          <Routes>
            <Route path="/packing" element={<PackingWorkspacePage />} />
          </Routes>
        </MemoryRouter>
      </ToastProvider>,
    );

    await waitFor(() => expect(screen.getByText('Failed to load pack tasks')).toBeTruthy());
    expect(screen.getByText('Warehouse access denied.')).toBeTruthy();

    failMode = false;
    fireEvent.click(screen.getByText('Retry'));
    await waitFor(() => expect(screen.getByText('No pack tasks found')).toBeTruthy());
  });

  it('displays picked/packed/remaining quantities, supports pack-item, seal, void confirmation, and complete', async () => {
    let currentTask = structuredClone(baseTask);
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = String(input);
      const method = init?.method ?? 'GET';
      if (url.includes('/api/v1/packing/exceptions')) {
        return jsonResponse({
          success: true,
          data: { items: [], pagination: { ...pagination, totalItems: 0 } },
        }) as unknown as Response;
      }
      if (url.endsWith(`/api/v1/packing/tasks/${TASK_ID}`) && method === 'GET') {
        return jsonResponse({ success: true, data: currentTask }) as unknown as Response;
      }
      if (url.endsWith(`/api/v1/packing/tasks/${TASK_ID}/pack-item`)) {
        currentTask = {
          ...currentTask,
          version: 3,
          lines: [{ ...currentTask.lines[0]!, packedBaseQty: 5, status: 'packed' }],
        };
        return jsonResponse({
          success: true,
          data: {
            ...currentTask.packages[0]!.items[0]!,
            id: 'dddddddd-dddd-4ddd-8ddd-dddddddddddd',
            packedQtyBase: 2,
            idempotentReplay: false,
          },
        }, 201) as unknown as Response;
      }
      if (url.endsWith(`/api/v1/packing/packages/${PKG_ID}/seal`)) {
        currentTask = {
          ...currentTask,
          packages: [{ ...currentTask.packages[0]!, status: 'sealed', version: 2 }],
        };
        return jsonResponse({ success: true, data: currentTask.packages[0] }) as unknown as Response;
      }
      if (url.endsWith(`/api/v1/packing/tasks/${TASK_ID}/complete`)) {
        currentTask = { ...currentTask, status: 'packed', version: 4 };
        return jsonResponse({ success: true, data: currentTask }) as unknown as Response;
      }
      if (url.endsWith(`/api/v1/packing/packages/${PKG_ID}/void`)) {
        currentTask = {
          ...currentTask,
          packages: [{ ...currentTask.packages[0]!, status: 'voided', voidReason: 'Damaged box' }],
          lines: [{ ...currentTask.lines[0]!, packedBaseQty: 0, status: 'pending' }],
        };
        return jsonResponse({ success: true, data: currentTask.packages[0] }) as unknown as Response;
      }
      return jsonResponse({ success: true, data: {} }) as unknown as Response;
    });

    render(
      <ToastProvider>
        <MemoryRouter initialEntries={[`/packing/tasks/${TASK_ID}`]}>
          <Routes>
            <Route path="/packing/tasks/:taskId" element={<PackTaskDetailPage />} />
          </Routes>
        </MemoryRouter>
      </ToastProvider>,
    );

    await waitFor(() => expect(screen.getAllByText('PCK-1001').length).toBeGreaterThan(0));
    expect(screen.getByText('5 unit')).toBeTruthy();
    expect(screen.getByText('3 unit')).toBeTruthy();
    expect(screen.getByText('2 unit')).toBeTruthy();

    // Open Void confirmation first and verify safety messaging
    fireEvent.click(screen.getByText('Void Package'));
    await waitFor(() => expect(screen.getByText('Irreversible Package Void')).toBeTruthy());
    expect(screen.getByText(/WH-06 inventory balances are not modified/i)).toBeTruthy();
    fireEvent.click(screen.getByText('Keep Package'));

    // Pack remaining 2 units
    fireEvent.click(screen.getByText('Pack Item'));
    await waitFor(() => expect(screen.getByText('Pack Item into Carton')).toBeTruthy());
    fireEvent.click(screen.getByText('Confirm Pack'));
    await waitFor(() => expect(fetchSpy).toHaveBeenCalledWith(
      expect.stringContaining(`/api/v1/packing/tasks/${TASK_ID}/pack-item`),
      expect.objectContaining({ method: 'POST' }),
    ));

    // Seal package
    await waitFor(() => expect(screen.getByText('Seal Package')).toBeTruthy());
    fireEvent.click(screen.getByText('Seal Package'));
    await waitFor(() => expect(screen.getByText('Confirm Seal')).toBeTruthy());
    fireEvent.click(screen.getByText('Confirm Seal'));

    // Complete packing task
    await waitFor(() => {
      const completeBtn = screen.getByRole('button', { name: 'Complete Packing' }) as HTMLButtonElement;
      expect(completeBtn.disabled).toBe(false);
    });
    fireEvent.click(screen.getByText('Complete Packing'));
    await waitFor(() => expect(screen.getByText('packed')).toBeTruthy());
  });

  it('blocks self-resolution of exceptions and surfaces API conflict errors', async () => {
    mockRoles = ['warehouse_manager'];
    const selfExc = {
      id: EXC_ID,
      taskId: TASK_ID,
      taskLineId: LINE_ID,
      packageId: null,
      warehouseId: WH_ID,
      exceptionType: 'damaged_at_pack',
      affectedQtyBase: 1,
      reason: 'Torn box',
      resolutionStatus: 'open',
      resolutionAction: null,
      reportedBy: mockUserId,
      reportedAt: '2026-11-27T09:10:00.000Z',
      resolvedBy: null,
      resolvedAt: null,
      resolutionNotes: null,
      createdAt: '2026-11-27T09:10:00.000Z',
    };
    const otherExc = { ...selfExc, id: 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee', reportedBy: otherUserId };

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = String(input);
      const method = init?.method ?? 'GET';
      if (url.includes('/api/v1/packing/exceptions') && method === 'GET') {
        return jsonResponse({
          success: true,
          data: { items: [selfExc, otherExc], pagination: { ...pagination, totalItems: 2 } },
        }) as unknown as Response;
      }
      if (url.includes('/api/v1/packing/operators')) {
        return jsonResponse({ success: true, data: { items: [] } }) as unknown as Response;
      }
      if (url.endsWith(`/api/v1/packing/tasks/${TASK_ID}`) && method === 'GET') {
        return jsonResponse({ success: true, data: { ...baseTask, status: 'exception_hold' } }) as unknown as Response;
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
        <MemoryRouter initialEntries={[`/packing/tasks/${TASK_ID}`]}>
          <Routes>
            <Route path="/packing/tasks/:taskId" element={<PackTaskDetailPage />} />
          </Routes>
        </MemoryRouter>
      </ToastProvider>,
    );

    await waitFor(() => expect(screen.getByText('Self-Resolve Blocked')).toBeTruthy());
    const resolveBtn = screen.getByText('Resolve');
    fireEvent.click(resolveBtn);
    await waitFor(() => expect(screen.getByText('Resolve Pack Exception')).toBeTruthy());

    fireEvent.change(screen.getByPlaceholderText('Supervisor resolution notes...'), {
      target: { value: 'Supervisor verified damage' },
    });
    fireEvent.click(screen.getByText('Confirm Resolution'));
    await waitFor(() => expect(screen.getByText('Exception already resolved.')).toBeTruthy());
  });
});
