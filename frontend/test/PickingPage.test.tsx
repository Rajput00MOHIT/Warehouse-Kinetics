// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { ToastProvider } from '@ops/ui';
import { PickingWorkspacePage } from '../src/features/picking/PickingWorkspacePage.js';
import { PickTaskDetailPage } from '../src/features/picking/PickTaskDetailPage.js';

let mockRoles: string[] = ['picking_operator'];
const mockUserId = '33333333-3333-4333-8333-333333333333';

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
const TASK_ID = '55555555-5555-4555-8555-555555555555';
const LINE_ID = '66666666-6666-4666-8666-666666666666';
const ALLOC_ID = '77777777-7777-4777-8777-777777777777';
const ORDER_LINE_ID = '88888888-8888-4888-8888-888888888888';
const PROD_ID = '99999999-9999-4999-8999-999999999999';
const LOC_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';

const pagination = {
  page: 1,
  pageSize: 25,
  totalItems: 1,
  totalPages: 1,
  hasNextPage: false,
  hasPreviousPage: false,
};

const sampleTask = {
  id: TASK_ID,
  taskNumber: 'PCK-001',
  warehouseId: WH_ID,
  warehouseCode: 'WH-A',
  clientId: CL_ID,
  clientCode: 'CL-1',
  orderId: ORDER_ID,
  orderNumber: 'ORD-001',
  status: 'in_progress',
  priority: 'high',
  stagingLocationId: null,
  assignedTo: mockUserId,
  assignedToName: 'Test Picker',
  assignedAt: '2026-11-26T10:00:00.000Z',
  startedAt: '2026-11-26T10:05:00.000Z',
  completedAt: null,
  cancelledBy: null,
  cancelledAt: null,
  cancelReason: null,
  version: 2,
  createdBy: mockUserId,
  createdAt: '2026-11-26T10:00:00.000Z',
  updatedAt: '2026-11-26T10:05:00.000Z',
  lines: [
    {
      id: LINE_ID,
      taskId: TASK_ID,
      orderAllocationId: ALLOC_ID,
      orderLineId: ORDER_LINE_ID,
      warehouseId: WH_ID,
      clientId: CL_ID,
      productId: PROD_ID,
      skuCode: 'SKU-900',
      productName: 'Pick Widget',
      locationId: LOC_ID,
      locationCode: 'A01-B01',
      baseUom: 'unit',
      targetBaseQty: 5,
      pickedBaseQty: 2,
      status: 'in_progress',
      batchNumber: null,
      serialNumber: null,
      expiryDate: null,
      version: 1,
      createdAt: '2026-11-26T10:00:00.000Z',
      updatedAt: '2026-11-26T10:05:00.000Z',
    },
  ],
};

describe('WH-09 Picking Frontend Workspace & Detail (M09-E01)', () => {
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    mockRoles = ['picking_operator'];
  });

  it('renders loading, task list, and role-gated Materialize button visibility', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = String(input);
      if (url.includes('/api/v1/warehouses')) {
        return jsonResponse({ success: true, data: { items: [], pagination } }) as unknown as Response;
      }
      if (url.includes('/api/v1/picking/tasks')) {
        return jsonResponse({ success: true, data: { items: [sampleTask], pagination } }) as unknown as Response;
      }
      return jsonResponse({ success: false, error: { code: 'NOT_FOUND', message: 'Not found' } }, 404) as unknown as Response;
    });

    render(
      <ToastProvider>
        <MemoryRouter initialEntries={['/picking']}>
          <Routes>
            <Route path="/picking" element={<PickingWorkspacePage />} />
          </Routes>
        </MemoryRouter>
      </ToastProvider>,
    );

    expect(screen.getByText('Loading pick tasks...')).toBeTruthy();
    await waitFor(() => expect(screen.getByText('PCK-001')).toBeTruthy());
    // picking_operator cannot see Materialize Pick Task
    expect(screen.queryByText('Materialize Pick Task')).toBeNull();
  });

  it('renders empty state and API error state with retry', async () => {
    let failNext = true;
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = String(input);
      if (url.includes('/api/v1/warehouses')) {
        return jsonResponse({ success: true, data: { items: [], pagination } }) as unknown as Response;
      }
      if (failNext) {
        return jsonResponse({ success: false, error: { code: 'INTERNAL_ERROR', message: 'DB unavailable' } }, 500) as unknown as Response;
      }
      return jsonResponse({ success: true, data: { items: [], pagination: { ...pagination, totalItems: 0 } } }) as unknown as Response;
    });

    render(
      <ToastProvider>
        <MemoryRouter initialEntries={['/picking']}>
          <Routes>
            <Route path="/picking" element={<PickingWorkspacePage />} />
          </Routes>
        </MemoryRouter>
      </ToastProvider>,
    );

    await waitFor(() => expect(screen.getByText('DB unavailable')).toBeTruthy());
    failNext = false;
    fireEvent.click(screen.getByText('Retry'));
    await waitFor(() => expect(screen.getByText('No pick tasks found')).toBeTruthy());
  });

  it('renders PickTaskDetailPage, validates confirm-pick quantity, and surfaces server error without false success', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = String(input);
      if (url.includes(`/api/v1/picking/tasks/${TASK_ID}/confirm-pick`) && init?.method === 'POST') {
        return jsonResponse(
          { success: false, error: { code: 'CONFLICT', message: 'Task version conflict' } },
          409,
        ) as unknown as Response;
      }
      if (url.includes(`/api/v1/picking/tasks/${TASK_ID}`)) {
        return jsonResponse({ success: true, data: sampleTask }) as unknown as Response;
      }
      if (url.includes('/api/v1/picking/executions')) {
        return jsonResponse({ success: true, data: { items: [], pagination } }) as unknown as Response;
      }
      if (url.includes('/api/v1/picking/exceptions')) {
        return jsonResponse({ success: true, data: { items: [], pagination } }) as unknown as Response;
      }
      return jsonResponse({ success: false, error: { code: 'NOT_FOUND', message: 'Not found' } }, 404) as unknown as Response;
    });

    render(
      <ToastProvider>
        <MemoryRouter initialEntries={[`/picking/tasks/${TASK_ID}`]}>
          <Routes>
            <Route path="/picking/tasks/:taskId" element={<PickTaskDetailPage />} />
          </Routes>
        </MemoryRouter>
      </ToastProvider>,
    );

    await waitFor(() => expect(screen.getByText('A01-B01')).toBeTruthy());
    expect(screen.getByText('SKU-900 — Pick Widget')).toBeTruthy();

    // Open Confirm Pick drawer
    fireEvent.click(screen.getByText('Confirm Pick'));
    const qtyInput = screen.getByDisplayValue('3') as HTMLInputElement;

    // Client-side over-pick guard
    fireEvent.change(qtyInput, { target: { value: '10' } });
    fireEvent.submit(qtyInput.closest('form')!);
    await waitFor(() =>
      expect(screen.getByText('Picked quantity (10) cannot exceed remaining (3).')).toBeTruthy(),
    );

    // Valid qty -> server 409 conflict displayed cleanly
    fireEvent.change(qtyInput, { target: { value: '3' } });
    fireEvent.submit(qtyInput.closest('form')!);
    await waitFor(() => expect(screen.getByText('Task version conflict')).toBeTruthy());
  });

  it('WMS-UX01: renders quick status pills, searchable OrderLookup in materialize drawer, and task lifecycle progression', async () => {
    mockRoles = ['warehouse_manager'];

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = String(input);
      if (url.includes('/api/v1/warehouses')) {
        return jsonResponse({
          success: true,
          data: { items: [{ id: WH_ID, code: 'WH-A', name: 'Main Warehouse' }], pagination },
        }) as unknown as Response;
      }
      if (url.includes('/api/v1/orders')) {
        return jsonResponse({
          success: true,
          data: {
            items: [
              {
                id: ORDER_ID,
                orderNumber: 'ORD-001',
                orderReference: 'PO-99',
                warehouseId: WH_ID,
                status: 'released_to_picking',
              },
            ],
            pagination,
          },
        }) as unknown as Response;
      }
      if (url.includes(`/api/v1/picking/tasks/${TASK_ID}`)) {
        return jsonResponse({ success: true, data: sampleTask }) as unknown as Response;
      }
      if (url.includes('/api/v1/picking/executions')) {
        return jsonResponse({ success: true, data: { items: [], pagination } }) as unknown as Response;
      }
      if (url.includes('/api/v1/picking/exceptions')) {
        return jsonResponse({ success: true, data: { items: [], pagination } }) as unknown as Response;
      }
      if (url.includes('/api/v1/picking/operators')) {
        return jsonResponse({ success: true, data: { items: [] } }) as unknown as Response;
      }
      if (url.includes('/api/v1/picking/tasks')) {
        return jsonResponse({
          success: true,
          data: { items: [sampleTask], pagination },
        }) as unknown as Response;
      }
      return jsonResponse({ success: false }, 404) as unknown as Response;
    });

    const { unmount } = render(
      <ToastProvider>
        <MemoryRouter initialEntries={['/picking']}>
          <Routes>
            <Route path="/picking" element={<PickingWorkspacePage />} />
          </Routes>
        </MemoryRouter>
      </ToastProvider>,
    );

    // Quick status pills
    await waitFor(() => expect(screen.getByText('PCK-001')).toBeTruthy());
    expect(screen.getByText('All Tasks')).toBeTruthy();
    expect(screen.getByText('Pending Claim')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'In Progress' })).toBeTruthy();
    expect(screen.getByText('Materialize Pick Task')).toBeTruthy();

    // Open Materialize Pick Task Drawer
    fireEvent.click(screen.getByText('Materialize Pick Task'));
    await waitFor(() => expect(screen.getByLabelText('Released Outbound Order')).toBeTruthy());
    unmount();

    // Render PickTaskDetailPage to check lifecycle bar
    render(
      <ToastProvider>
        <MemoryRouter initialEntries={[`/picking/tasks/${TASK_ID}`]}>
          <Routes>
            <Route path="/picking/tasks/:taskId" element={<PickTaskDetailPage />} />
          </Routes>
        </MemoryRouter>
      </ToastProvider>,
    );

    await waitFor(() => expect(screen.getByText('Pick Task PCK-001')).toBeTruthy());
    expect(screen.getByText('1. Pending')).toBeTruthy();
    expect(screen.getByText('2. Assigned')).toBeTruthy();
    expect(screen.getByText('3. In Progress')).toBeTruthy();
    expect(screen.getByText('4. Completed')).toBeTruthy();

    // Open confirm pick drawer to check verification card
    fireEvent.click(screen.getByText('Confirm Pick'));
    expect(screen.getByText('Source Bin:')).toBeTruthy();
    expect(screen.getByText('Pick Full Remaining (3)')).toBeTruthy();
  });
});
