// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { ToastProvider } from '@ops/ui';
import { MovementsWorkspacePage } from '../src/features/movements/MovementsWorkspacePage.js';
import { MovementTaskDetailPage } from '../src/features/movements/MovementTaskDetailPage.js';

let mockRoles: string[] = ['warehouse_manager'];
let mockUserId = '33333333-3333-4333-8333-333333333333';

vi.mock('../src/app/AuthContext.js', () => ({
  useAuth: () => ({
    status: 'authenticated',
    user: {
      id: mockUserId,
      email: 'mgr@ops.local',
      fullName: 'Manager',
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
const SRC_ID = '55555555-5555-4555-8555-555555555555';
const DST_ID = '66666666-6666-4666-8666-666666666666';
const TASK_ID = '77777777-7777-4777-8777-777777777777';
const EXC_ID = '88888888-8888-4888-8888-888888888888';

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
  taskNumber: 'RPL-001',
  taskType: 'replenishment',
  warehouseId: WH_ID,
  clientId: CL_ID,
  productId: PROD_ID,
  skuCode: 'SKU-7',
  slottingRuleId: null,
  sourceLocationId: SRC_ID,
  sourceLocationCode: 'RES-1',
  suggestedSourceLocationId: SRC_ID,
  sourceOverrideReason: null,
  destinationLocationId: DST_ID,
  destinationLocationCode: 'PCK-1',
  stockState: 'available',
  batchNumber: null,
  serialNumber: null,
  expiryDate: null,
  targetQtyBase: 10,
  movedQtyBase: 0,
  shortageQtyBase: 0,
  remainingQtyBase: 10,
  status: 'in_progress',
  priority: 'normal',
  assignedTo: mockUserId,
  assignedAt: '2026-11-26T10:00:00.000Z',
  startedAt: '2026-11-26T10:05:00.000Z',
  completedAt: null,
  cancelledAt: null,
  cancelledBy: null,
  cancelReason: null,
  version: 2,
  createdBy: mockUserId,
  createdAt: '2026-11-26T10:00:00.000Z',
  updatedAt: '2026-11-26T10:05:00.000Z',
};

describe('Movements & Replenishment Workspace (WH-07)', () => {
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    mockRoles = ['warehouse_manager'];
    mockUserId = '33333333-3333-4333-8333-333333333333';
  });

  it('renders tasks, handles API error + retry, and enforces role-based action visibility', async () => {
    let calls = 0;
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        calls += 1;
        if (calls === 1) {
          return jsonResponse({ success: false, error: { code: 'INTERNAL_ERROR', message: 'Load failed' } }, 500);
        }
        return jsonResponse({ success: true, data: { items: [sampleTask], pagination: basePagination } });
      }),
    );

    render(
      <ToastProvider>
        <MemoryRouter>
          <MovementsWorkspacePage />
        </MemoryRouter>
      </ToastProvider>,
    );

    await waitFor(() => expect(screen.getByText('Unable to load movements')).toBeTruthy());
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    await waitFor(() => expect(screen.getByText('RPL-001')).toBeTruthy());
    expect(screen.getByRole('button', { name: '+ Create Movement Task' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Evaluate Replenishment' })).toBeTruthy();

    // Viewer sees zero mutation actions
    cleanup();
    mockRoles = ['viewer'];
    render(
      <ToastProvider>
        <MemoryRouter>
          <MovementsWorkspacePage />
        </MemoryRouter>
      </ToastProvider>,
    );
    await waitFor(() => expect(screen.getByText('RPL-001')).toBeTruthy());
    expect(screen.queryByRole('button', { name: '+ Create Movement Task' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Evaluate Replenishment' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Ad-Hoc Transfer' })).toBeNull();

    // picking_operator sees Ad-Hoc Transfer, not manager actions
    cleanup();
    mockRoles = ['picking_operator'];
    render(
      <ToastProvider>
        <MemoryRouter>
          <MovementsWorkspacePage />
        </MemoryRouter>
      </ToastProvider>,
    );
    await waitFor(() => expect(screen.getByText('RPL-001')).toBeTruthy());
    expect(screen.getByRole('button', { name: 'Ad-Hoc Transfer' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: '+ Create Movement Task' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Evaluate Replenishment' })).toBeNull();
  });

  it('evaluates replenishment and displays reserve shortage alerts', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        if (url.includes('/replenishment/evaluate')) {
          return jsonResponse({
            success: true,
            data: {
              rulesEvaluated: 1,
              tasksCreated: [sampleTask],
              shortageAlerts: [
                {
                  slottingRuleId: '99999999-9999-4999-8999-999999999999',
                  productId: PROD_ID,
                  pickLocationId: DST_ID,
                  deficitQtyBase: 15,
                  plannedQtyBase: 10,
                  shortageQtyBase: 5,
                },
              ],
            },
          });
        }
        return jsonResponse({ success: true, data: { items: [sampleTask], pagination: basePagination } });
      }),
    );

    render(
      <ToastProvider>
        <MemoryRouter>
          <MovementsWorkspacePage />
        </MemoryRouter>
      </ToastProvider>,
    );

    await waitFor(() => expect(screen.getByText('RPL-001')).toBeTruthy());
    fireEvent.change(screen.getByLabelText('Warehouse ID'), { target: { value: WH_ID } });
    fireEvent.click(screen.getByRole('button', { name: 'Evaluate Replenishment' }));
    await waitFor(() => expect(screen.getByText('Replenishment Reserve Shortage Alerts')).toBeTruthy());
  });

  it('executes movement task and blocks self-resolution of exceptions on detail page', async () => {
    const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
      if (url.endsWith(`/movements/tasks/${TASK_ID}`)) {
        return jsonResponse({
          success: true,
          data: {
            task: sampleTask,
            executions: [],
            exceptions: [
              {
                id: EXC_ID,
                taskId: TASK_ID,
                warehouseId: WH_ID,
                exceptionType: 'source_short',
                affectedQtyBase: 2,
                reason: 'Short bin',
                resolutionStatus: 'pending',
                reportedBy: mockUserId,
                resolvedBy: null,
                resolvedAt: null,
                resolutionNotes: null,
                createdAt: '2026-11-26T10:10:00.000Z',
              },
            ],
          },
        });
      }
      if (url.endsWith(`/movements/tasks/${TASK_ID}/execute`) && init?.method === 'POST') {
        return jsonResponse({
          success: true,
          data: {
            task: { ...sampleTask, status: 'completed', movedQtyBase: 10, remainingQtyBase: 0 },
            execution: {
              id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
              executionNumber: 'MVX-1',
              executionMode: 'replenishment',
              taskId: TASK_ID,
              warehouseId: WH_ID,
              clientId: CL_ID,
              productId: PROD_ID,
              fromLocationId: SRC_ID,
              toLocationId: DST_ID,
              stockState: 'available',
              batchNumber: null,
              serialNumber: null,
              expiryDate: null,
              movedUomCode: 'unit',
              uomMultiplierSnapshot: 1,
              movedQty: 10,
              movedBaseQty: 10,
              capacityOverrideAdvisory: false,
              reasonCode: 'replenishment',
              reasonNotes: null,
              transferGroupId: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
              outLedgerEntryId: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
              inLedgerEntryId: 'dddddddd-dddd-4ddd-8ddd-dddddddddddd',
              executedBy: mockUserId,
              executedAt: '2026-11-26T10:15:00.000Z',
            },
          },
        });
      }
      return jsonResponse({ success: true, data: {} });
    });
    vi.stubGlobal('fetch', fetchMock);

    render(
      <ToastProvider>
        <MemoryRouter initialEntries={[`/movements/tasks/${TASK_ID}`]}>
          <Routes>
            <Route path="/movements/tasks/:taskId" element={<MovementTaskDetailPage />} />
          </Routes>
        </MemoryRouter>
      </ToastProvider>,
    );

    await waitFor(() => expect(screen.getByText('Task RPL-001')).toBeTruthy());
    expect(screen.getByRole('button', { name: 'Non-self required' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Confirm Execution' }));
    await waitFor(() =>
      expect(fetchMock.mock.calls.some(([u]) => String(u).endsWith(`/movements/tasks/${TASK_ID}/execute`))).toBe(true),
    );
  });
});
