// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { ToastProvider } from '@ops/ui';
import { WorkOrchestrationPage } from '../src/features/work/WorkOrchestrationPage.js';

const mockRoles = ['warehouse_admin', 'supervisor', 'operator'];

vi.mock('../src/app/AuthContext.js', () => ({
  useAuth: () => ({
    status: 'authenticated',
    user: {
      id: '33333333-3333-4333-8333-333333333333',
      email: 'sup@ops.local',
      fullName: 'Supervisor User',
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
const WORK_ID = '55555555-5555-4555-8555-555555555555';
const WORKER_ID = '99999999-9999-4999-8999-999999999999';

describe('WMS-WORK01: WorkOrchestrationPage UI', () => {
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it('renders work queue, eligible workers, and dispatches a work item', async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('/warehouses')) {
        return jsonResponse({
          success: true,
          data: {
            items: [{ id: WH_ID, code: 'WH-01', name: 'Main WH', status: 'active' }],
            pagination: { page: 1, pageSize: 100, total: 1, totalPages: 1 },
          },
        });
      }
      if (url.includes('/api/v1/work/summary')) {
        return jsonResponse({
          success: true,
          data: {
            warehouseId: WH_ID,
            queuedCount: 1,
            unassignedCount: 1,
            activeCount: 0,
            blockedCount: 0,
            overdueCount: 0,
            completedCount: 2,
            urgentOrEmergencyCount: 1,
          },
        });
      }
      if (url.includes('/api/v1/work/items') && !url.includes('/assign')) {
        return jsonResponse({
          success: true,
          data: [
            {
              id: WORK_ID,
              workNumber: 'WRK-0001',
              warehouseId: WH_ID,
              clientId: null,
              zoneId: null,
              zoneCode: null,
              workCategory: 'replenishment',
              sourceModule: 'WH-REPLENISH',
              sourceEntityType: 'replenishment_recommendation',
              sourceEntityId: '66666666-6666-4666-8666-666666666666',
              sourceReference: 'RPL-100',
              requiredSkill: 'replenishment',
              priority: 'urgent',
              priorityScore: 90,
              priorityExplanation: 'Base(urgent)=75 + Category(replenishment)=15 => 90',
              priorityOverrideReason: null,
              status: 'queued',
              assignedTo: null,
              assignedToName: null,
              assignedBy: null,
              assignedAt: null,
              acceptedAt: null,
              startedAt: null,
              completedAt: null,
              dueAt: null,
              blockedReason: null,
              cancelReason: null,
              estimatedMinutes: 15,
              sourceStatusSnapshot: 'planned',
              hasBlockingDependencies: false,
              version: 1,
              createdAt: new Date().toISOString(),
              updatedAt: new Date().toISOString(),
            },
          ],
        });
      }
      if (url.includes('/api/v1/work/my-queue')) {
        return jsonResponse({ success: true, data: [] });
      }
      if (url.includes('/api/v1/work/workers')) {
        return jsonResponse({
          success: true,
          data: [
            {
              userId: WORKER_ID,
              fullName: 'Alice Picker',
              email: 'alice@ops.local',
              primaryRole: 'operator',
              skills: ['replenishment', 'picking'],
              workforceStatus: 'active',
              attendanceStatus: 'checked_in',
              shiftName: 'Morning',
              assignedZoneId: null,
              activeTaskCount: 1,
              maxConcurrentTasks: 5,
              eligible: true,
              ineligibilityReasons: [],
            },
          ],
        });
      }
      if (url.includes('/api/v1/work/suggestions')) {
        return jsonResponse({ success: true, data: [] });
      }
      if (url.includes(`/api/v1/work/items/${WORK_ID}/assign`)) {
        return jsonResponse({
          success: true,
          data: { id: WORK_ID, workNumber: 'WRK-0001', status: 'assigned', assignedTo: WORKER_ID },
        });
      }
      return jsonResponse({ success: true, data: {} });
    });

    vi.stubGlobal('fetch', fetchMock);

    render(
      <MemoryRouter>
        <ToastProvider>
          <WorkOrchestrationPage />
        </ToastProvider>
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(screen.getByText('WRK-0001')).toBeTruthy();
    });

    fireEvent.click(screen.getByRole('button', { name: 'Assign' }));
    await waitFor(() => {
      expect(screen.getByText('Confirm Assignment')).toBeTruthy();
    });
    fireEvent.click(screen.getByRole('button', { name: 'Confirm Assignment' }));

    await waitFor(() => {
      expect(
        fetchMock.mock.calls.some(([u]) =>
          String(u).includes(`/api/v1/work/items/${WORK_ID}/assign`),
        ),
      ).toBe(true);
    });
  });
});
