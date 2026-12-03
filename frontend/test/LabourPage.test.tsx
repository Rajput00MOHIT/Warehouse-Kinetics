// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { ToastProvider } from '@ops/ui';
import { LabourWorkspacePage } from '../src/features/labour/LabourWorkspacePage.js';

let mockRoles: string[] = ['warehouse_admin'];
const mockUserId = '11111111-1111-4111-8111-111111111111';
const WH_ID = '22222222-2222-4222-8222-222222222222';
const SHIFT_ID = '33333333-3333-4333-8333-333333333333';
const ASSIGNMENT_ID = '44444444-4444-4444-8444-444444444444';

vi.mock('../src/app/AuthContext.js', () => ({
  useAuth: () => ({
    status: 'authenticated',
    user: {
      id: mockUserId,
      email: 'admin@ops.local',
      fullName: 'Labour Admin',
      roles: mockRoles,
      hasGlobalWarehouseAccess: true,
      warehouseIds: [WH_ID],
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
    json: async () => ({
      success: true,
      data: body,
      meta: { requestId: 'req-test', timestamp: new Date().toISOString() },
    }),
  };
}

const pagination = {
  page: 1,
  pageSize: 25,
  totalItems: 1,
  totalPages: 1,
  hasNextPage: false,
  hasPreviousPage: false,
};

const baseShiftSchedule = {
  id: SHIFT_ID,
  warehouseId: WH_ID,
  warehouseCode: 'WH-01',
  shiftName: 'Morning Wave Shift',
  scheduleDate: '2026-11-30',
  startTime: '06:00',
  endTime: '14:30',
  supervisorId: mockUserId,
  supervisorName: 'Supervisor Jane',
  targetHeadcount: 8,
  actualHeadcount: 1,
  status: 'scheduled',
  notes: 'High-volume outbound wave',
  version: 1,
  createdAt: '2026-11-30T06:00:00Z',
  updatedAt: '2026-11-30T06:00:00Z',
  assignments: [
    {
      id: ASSIGNMENT_ID,
      shiftScheduleId: SHIFT_ID,
      warehouseId: WH_ID,
      userId: mockUserId,
      workerName: 'Labour Admin',
      workerEmail: 'admin@ops.local',
      assignedRole: 'picking_operator',
      assignedZoneId: null,
      assignedZoneCode: null,
      attendanceStatus: 'scheduled',
      clockInAt: null,
      clockOutAt: null,
      breakMinutes: 0,
      workedMinutes: 0,
      handoverNotes: null,
      version: 1,
      createdAt: '2026-11-30T06:00:00Z',
      updatedAt: '2026-11-30T06:00:00Z',
    },
  ],
};

const baseWorkforce = [
  {
    userId: mockUserId,
    fullName: 'Labour Admin',
    email: 'admin@ops.local',
    roles: ['warehouse_admin'],
    warehouseIds: [WH_ID],
    hasGlobalAccess: true,
    badgeNumber: 'BADGE-001',
    phoneNumber: '+15551234567',
    primaryRole: 'operations_supervisor',
    skills: ['forklift_certified', 'rf_scanning'],
    employmentType: 'full_time',
    status: 'active',
    hourlyRate: 32.50,
    emergencyContactName: 'John Doe',
    emergencyContactPhone: '+15559876543',
    notes: 'Key holder',
    createdAt: '2026-11-30T00:00:00Z',
    updatedAt: '2026-11-30T00:00:00Z',
  },
];

const baseSummary = {
  totalScheduledWorkers: 12,
  activeClockedIn: 8,
  onBreak: 2,
  completedShiftsToday: 3,
  totalHoursLoggedToday: 64,
};

describe('WMS-LABOUR01: Labour & Shift Management Workspace Page', () => {
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    mockRoles = ['warehouse_admin'];
  });

  it('renders operational KPIs and shift schedules list', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = String(input);
      if (url.includes('/api/v1/labour/summary')) {
        return jsonResponse(baseSummary);
      }
      if (url.includes('/api/v1/labour/schedules')) {
        return jsonResponse({
          items: [baseShiftSchedule],
          pagination,
        });
      }
      if (url.includes('/api/v1/labour/workforce')) {
        return jsonResponse({
          items: baseWorkforce,
          pagination,
        });
      }
      if (url.includes('/api/v1/warehouses')) {
        return jsonResponse({
          items: [{ id: WH_ID, code: 'WH-01', name: 'Primary Distribution Center' }],
          pagination,
        });
      }
      return jsonResponse({});
    });

    render(
      <ToastProvider>
        <MemoryRouter initialEntries={['/labour']}>
          <Routes>
            <Route path="/labour" element={<LabourWorkspacePage />} />
          </Routes>
        </MemoryRouter>
      </ToastProvider>,
    );

    // Verify main page elements
    const titles = await screen.findAllByText('Labour & Shift Management');
    expect(titles.length).toBeGreaterThanOrEqual(1);
    expect(await screen.findByText('SCHEDULED TODAY')).toBeTruthy();
    expect(await screen.findByText('ACTIVE CLOCKED IN')).toBeTruthy();
    expect(await screen.findByText('ON BREAK')).toBeTruthy();

    // Verify Shift Schedule row rendered
    expect(await screen.findByText('Morning Wave Shift')).toBeTruthy();
    expect(await screen.findByText('06:00 – 14:30')).toBeTruthy();
    expect(await screen.findByText('Supervisor Jane')).toBeTruthy();
  });

  it('switches tabs to Workforce Directory and renders workers', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = String(input);
      if (url.includes('/api/v1/labour/summary')) {
        return jsonResponse(baseSummary);
      }
      if (url.includes('/api/v1/labour/schedules')) {
        return jsonResponse({ items: [baseShiftSchedule], pagination });
      }
      if (url.includes('/api/v1/labour/workforce')) {
        return jsonResponse({ items: baseWorkforce, pagination });
      }
      return jsonResponse({});
    });

    render(
      <ToastProvider>
        <MemoryRouter initialEntries={['/labour']}>
          <Routes>
            <Route path="/labour" element={<LabourWorkspacePage />} />
          </Routes>
        </MemoryRouter>
      </ToastProvider>,
    );

    // Click Workforce Directory tab
    const tabBtn = await screen.findByRole('tab', { name: /Workforce Directory/i });
    fireEvent.click(tabBtn);

    // Verify worker directory rendered
    expect(await screen.findByText('BADGE-001')).toBeTruthy();
    const names = await screen.findAllByText('Labour Admin');
    expect(names.length).toBeGreaterThanOrEqual(1);
    expect(await screen.findByText('forklift certified')).toBeTruthy();
  });

  it('enforces view-only restrictions for viewer role', async () => {
    mockRoles = ['viewer'];

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = String(input);
      if (url.includes('/api/v1/labour/summary')) {
        return jsonResponse(baseSummary);
      }
      if (url.includes('/api/v1/labour/schedules')) {
        return jsonResponse({ items: [baseShiftSchedule], pagination });
      }
      return jsonResponse({});
    });

    render(
      <ToastProvider>
        <MemoryRouter initialEntries={['/labour']}>
          <Routes>
            <Route path="/labour" element={<LabourWorkspacePage />} />
          </Routes>
        </MemoryRouter>
      </ToastProvider>,
    );

    const titles = await screen.findAllByText('Labour & Shift Management');
    expect(titles.length).toBeGreaterThanOrEqual(1);
    // Viewer should NOT see management buttons
    expect(screen.queryByRole('button', { name: /Schedule Shift/i })).toBeNull();
    expect(screen.queryByRole('button', { name: /Log Activity/i })).toBeNull();
  });
});
