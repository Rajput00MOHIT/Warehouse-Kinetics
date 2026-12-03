// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { ToastProvider } from '@ops/ui';
import { EquipmentWorkspacePage } from '../src/features/equipment/EquipmentWorkspacePage.js';

let mockRoles: string[] = ['warehouse_admin'];
const mockUserId = '11111111-1111-4111-8111-111111111111';
const WH_ID = '22222222-2222-4222-8222-222222222222';
const EQ_ID = '33333333-3333-4333-8333-333333333333';

vi.mock('../src/app/AuthContext.js', () => ({
  useAuth: () => ({
    status: 'authenticated',
    user: {
      id: mockUserId,
      email: 'admin@ops.local',
      fullName: 'Equip Admin',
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

const baseEquipment = {
  id: EQ_ID,
  warehouseId: WH_ID,
  warehouseCode: 'WH-01',
  assetTag: 'FL-01',
  name: 'Toyota 8FBCU25 Forklift',
  category: 'forklift',
  status: 'available',
  condition: 'good',
  serialNumber: 'SN-12345',
  modelNumber: '8FBCU25',
  manufacturer: 'Toyota',
  assignedUserId: null,
  assignedUserName: null,
  assignedZoneId: null,
  assignedZoneCode: null,
  operatingHours: 145.5,
  batteryChargePercent: 92,
  lastInspectionAt: '2026-11-29T08:00:00Z',
  nextInspectionDue: '2026-12-05',
  notes: 'Sideshifter equipped',
  version: 1,
  createdAt: '2026-11-01T00:00:00Z',
  updatedAt: '2026-11-29T08:00:00Z',
};

const baseSummary = {
  totalAssets: 14,
  availableCount: 9,
  assignedCount: 3,
  underMaintenanceCount: 1,
  damagedCount: 1,
  inspectionsDueCount: 2,
};

const baseMaintenanceLog = {
  id: '55555555-5555-5555-5555-555555555555',
  equipmentId: EQ_ID,
  equipmentAssetTag: 'FL-01',
  equipmentName: 'Toyota 8FBCU25 Forklift',
  warehouseId: WH_ID,
  type: 'breakdown',
  status: 'in_progress',
  priority: 'high',
  title: 'Hydraulic lift cylinder seal leakage',
  description: 'Leak detected during morning inbound unloading',
  reportedBy: mockUserId,
  reportedByName: 'Equip Admin',
  technicianName: 'Bob Tech',
  vendorName: 'Toyota Service',
  cost: 350.0,
  downtimeMinutes: 90,
  createdAt: '2026-11-30T09:00:00Z',
  updatedAt: '2026-11-30T09:30:00Z',
};

function setupFetchMock() {
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);

      if (url.includes('/api/v1/equipment/summary')) {
        return jsonResponse(baseSummary);
      }
      if (url.includes('/api/v1/equipment/maintenance')) {
        return jsonResponse([baseMaintenanceLog]);
      }
      if (url.includes(`/api/v1/equipment/${EQ_ID}/inspections`)) {
        return jsonResponse([]);
      }
      if (url.includes('/api/v1/equipment?')) {
        return jsonResponse({
          items: [baseEquipment],
          pagination,
        });
      }
      if (url.includes('/api/v1/warehouses')) {
        return jsonResponse({
          items: [{ id: WH_ID, code: 'WH-01', name: 'Main Distribution Center' }],
          pagination,
        });
      }

      return jsonResponse({});
    }),
  );
}

function renderWorkspace() {
  return render(
    <ToastProvider>
      <MemoryRouter initialEntries={['/equipment']}>
        <Routes>
          <Route path="/equipment" element={<EquipmentWorkspacePage />} />
        </Routes>
      </MemoryRouter>
    </ToastProvider>,
  );
}

describe('WMS-EQUIP01: Equipment & Asset Management Frontend Workspace', () => {
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    mockRoles = ['warehouse_admin'];
  });

  it('renders workspace title, KPI metrics, and equipment table', async () => {
    setupFetchMock();
    renderWorkspace();

    expect(screen.getByRole('heading', { level: 1, name: 'Equipment & Asset Management' })).toBeDefined();

    // Verify KPI summary cards
    await waitFor(() => {
      expect(screen.getByText('TOTAL ASSETS')).toBeDefined();
      expect(screen.getByText('14')).toBeDefined();
      expect(screen.getByText('AVAILABLE')).toBeDefined();
      expect(screen.getByText('9')).toBeDefined();
      expect(screen.getByText('ASSIGNED / IN-USE')).toBeDefined();
      expect(screen.getByText('UNDER MAINTENANCE')).toBeDefined();
      expect(screen.getByText('DAMAGED')).toBeDefined();
      expect(screen.getByText('INSPECTION DUE')).toBeDefined();
    });

    // Verify Fleet table content
    await waitFor(() => {
      expect(screen.getByText('FL-01')).toBeDefined();
      expect(screen.getByText(/Toyota 8FBCU25 Forklift/)).toBeDefined();
      expect(screen.getByText('Checkout')).toBeDefined();
    });
  });

  it('allows switching between Fleet, Inspections, and Maintenance tabs', async () => {
    setupFetchMock();
    renderWorkspace();

    await waitFor(() => {
      expect(screen.getByText('FL-01')).toBeDefined();
    });

    // Switch to Maintenance & Repairs tab
    const maintTab = screen.getByRole('tab', { name: /Maintenance & Repairs/i });
    fireEvent.click(maintTab);

    await waitFor(() => {
      expect(screen.getByText('Hydraulic lift cylinder seal leakage')).toBeDefined();
      expect(screen.getByText(/Toyota Service/)).toBeDefined();
    });

    // Switch to Safety Inspections tab
    const inspTab = screen.getByRole('tab', { name: /Safety Inspections/i });
    fireEvent.click(inspTab);

    await waitFor(() => {
      expect(screen.getByText('Select an Equipment Asset')).toBeDefined();
    });
  });

  it('respects RBAC: hides Register Asset button for viewer role', async () => {
    mockRoles = ['viewer'];
    setupFetchMock();
    renderWorkspace();

    await waitFor(() => {
      expect(screen.getByRole('heading', { level: 1, name: 'Equipment & Asset Management' })).toBeDefined();
    });

    // Register Asset and Checkout should not be visible for viewer
    expect(screen.queryByText('Register Asset')).toBeNull();
    expect(screen.queryByText('Safety Check')).toBeNull();
    expect(screen.queryByText('Checkout')).toBeNull();
  });
});
