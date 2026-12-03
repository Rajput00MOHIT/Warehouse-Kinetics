// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { ToastProvider } from '@ops/ui';
import { GateWorkspacePage } from '../src/features/gate/GateWorkspacePage.js';

let mockRoles: string[] = ['warehouse_admin'];
const mockUserId = '11111111-1111-4111-8111-111111111111';
const WH_ID = '22222222-2222-4222-8222-222222222222';
const DOCK_ID = '33333333-3333-4333-8333-333333333333';
const PASS_ID = '44444444-4444-4444-8444-444444444444';

vi.mock('../src/app/AuthContext.js', () => ({
  useAuth: () => ({
    status: 'authenticated',
    user: {
      id: mockUserId,
      email: 'admin@ops.local',
      fullName: 'Test Admin',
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
    json: async () => body,
  };
}

const pagination = {
  page: 1,
  pageSize: 20,
  totalItems: 1,
  totalPages: 1,
  hasNextPage: false,
  hasPreviousPage: false,
};

const baseGatePass = {
  id: PASS_ID,
  passNumber: 'GP-20261130-0001',
  warehouseId: WH_ID,
  warehouseCode: 'WH-TEST',
  direction: 'inbound',
  vehicleNumber: 'KA01AB1234',
  trailerNumber: null,
  vehicleType: 'truck',
  carrierName: 'FastFreight',
  driverName: 'Robert Driver',
  driverPhone: '+1 555-0100',
  driverLicenseNumber: 'DL-998877',
  status: 'registered',
  dockLocationId: null,
  dockLocationCode: null,
  yardSlot: 'SLOT-A1',
  inboundOrderId: null,
  dispatchLoadId: null,
  purposeDescription: 'PO Inbound Delivery',
  securitySealIn: null,
  securitySealOut: null,
  odometerIn: null,
  odometerOut: null,
  registeredAt: '2026-11-30T10:00:00Z',
  checkedInAt: null,
  dockAssignedAt: null,
  dockArrivedAt: null,
  workCompletedAt: null,
  checkedOutAt: null,
  dwellTimeMinutes: null,
  version: 1,
  createdBy: mockUserId,
  createdAt: '2026-11-30T10:00:00Z',
  updatedAt: '2026-11-30T10:00:00Z',
  movements: [
    {
      id: '55555555-5555-4555-8555-555555555555',
      gatePassId: PASS_ID,
      warehouseId: WH_ID,
      eventType: 'registered',
      fromStatus: 'none',
      toStatus: 'registered',
      fromLocationId: null,
      toLocationId: null,
      fromYardSlot: null,
      toYardSlot: 'SLOT-A1',
      notes: 'Initial registration',
      actorId: mockUserId,
      actorRole: 'warehouse_admin',
      createdAt: '2026-11-30T10:00:00Z',
    },
  ],
};

const baseSummary = {
  totalActiveInYard: 4,
  waitingCheckIn: 1,
  atDock: 2,
  checkedOutToday: 8,
  avgDwellTimeMinutes: 45,
};

const baseDocks = [
  {
    id: DOCK_ID,
    warehouseId: WH_ID,
    locationCode: 'DOCK-01',
    barcodeValue: 'BC-DOCK-01',
    zoneCode: 'DOCK-ZONE',
    locationStatus: 'active',
    occupancyStatus: 'available',
    currentPass: null,
  },
];

function renderGateWorkspace() {
  return render(
    <ToastProvider>
      <MemoryRouter initialEntries={['/gate']}>
        <Routes>
          <Route path="/gate" element={<GateWorkspacePage />} />
        </Routes>
      </MemoryRouter>
    </ToastProvider>,
  );
}

describe('GateWorkspacePage', () => {
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it('renders Gate & Yard Management page with KPI summary cards and table', async () => {
    mockRoles = ['warehouse_admin'];
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = String(input);
      if (url.includes('/api/v1/gate/summary')) {
        return jsonResponse({ success: true, data: baseSummary }) as Promise<Response>;
      }
      if (url.includes('/api/v1/gate/passes')) {
        return jsonResponse({
          success: true,
          data: { items: [baseGatePass], pagination },
        }) as Promise<Response>;
      }
      if (url.includes('/api/v1/warehouses')) {
        return jsonResponse({
          success: true,
          data: { items: [{ id: WH_ID, code: 'WH-TEST', name: 'Test Warehouse' }] },
        }) as Promise<Response>;
      }
      return jsonResponse({ success: true, data: [] }) as Promise<Response>;
    });

    renderGateWorkspace();

    expect(screen.getAllByText('Gate & Yard Management').length).toBeGreaterThan(0);
    await waitFor(() => {
      expect(screen.getByText('ACTIVE IN YARD')).toBeDefined();
      expect(screen.getByText('KA01AB1234')).toBeDefined();
      expect(screen.getByText('Robert Driver')).toBeDefined();
      expect(screen.getAllByText('Pre-registered').length).toBeGreaterThan(0);
    });
  });

  it('opens pass detail drawer and displays gate movement audit timeline', async () => {
    mockRoles = ['warehouse_admin'];
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = String(input);
      if (url.includes('/api/v1/gate/summary')) {
        return jsonResponse({ success: true, data: baseSummary }) as Promise<Response>;
      }
      if (url.includes(`/api/v1/gate/passes/${PASS_ID}`)) {
        return jsonResponse({ success: true, data: baseGatePass }) as Promise<Response>;
      }
      if (url.includes('/api/v1/gate/passes')) {
        return jsonResponse({
          success: true,
          data: { items: [baseGatePass], pagination },
        }) as Promise<Response>;
      }
      if (url.includes('/api/v1/warehouses')) {
        return jsonResponse({
          success: true,
          data: { items: [{ id: WH_ID, code: 'WH-TEST', name: 'Test Warehouse' }] },
        }) as Promise<Response>;
      }
      return jsonResponse({ success: true, data: [] }) as Promise<Response>;
    });

    renderGateWorkspace();

    await waitFor(() => {
      expect(screen.getByText('GP-20261130-0001')).toBeDefined();
    });

    // Click pass number to open details
    fireEvent.click(screen.getByText('GP-20261130-0001'));

    await waitFor(() => {
      expect(screen.getByText('Gate Movement History & Audit Trail')).toBeDefined();
      expect(screen.getByText('Initial registration')).toBeDefined();
    });
  });

  it('navigates to Docks Overview tab and renders dock bay occupancy', async () => {
    mockRoles = ['warehouse_admin'];
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = String(input);
      if (url.includes('/api/v1/gate/summary')) {
        return jsonResponse({ success: true, data: baseSummary }) as Promise<Response>;
      }
      if (url.includes('/api/v1/gate/docks')) {
        return jsonResponse({ success: true, data: baseDocks }) as Promise<Response>;
      }
      if (url.includes('/api/v1/gate/passes')) {
        return jsonResponse({
          success: true,
          data: { items: [baseGatePass], pagination },
        }) as Promise<Response>;
      }
      if (url.includes('/api/v1/warehouses')) {
        return jsonResponse({
          success: true,
          data: { items: [{ id: WH_ID, code: 'WH-TEST', name: 'Test Warehouse' }] },
        }) as Promise<Response>;
      }
      return jsonResponse({ success: true, data: [] }) as Promise<Response>;
    });

    renderGateWorkspace();

    await waitFor(() => {
      expect(screen.getByText('Docks & Yard Map')).toBeDefined();
    });

    fireEvent.click(screen.getByText('Docks & Yard Map'));

    await waitFor(() => {
      expect(screen.getByText('Select a Warehouse')).toBeDefined();
    });
  });

  it('restricts mutating actions for viewer role', async () => {
    mockRoles = ['viewer'];
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = String(input);
      if (url.includes('/api/v1/gate/summary')) {
        return jsonResponse({ success: true, data: baseSummary }) as Promise<Response>;
      }
      if (url.includes('/api/v1/gate/passes')) {
        return jsonResponse({
          success: true,
          data: { items: [baseGatePass], pagination },
        }) as Promise<Response>;
      }
      if (url.includes('/api/v1/warehouses')) {
        return jsonResponse({
          success: true,
          data: { items: [{ id: WH_ID, code: 'WH-TEST', name: 'Test Warehouse' }] },
        }) as Promise<Response>;
      }
      return jsonResponse({ success: true, data: [] }) as Promise<Response>;
    });

    renderGateWorkspace();

    await waitFor(() => {
      expect(screen.getByText('KA01AB1234')).toBeDefined();
    });

    // Viewers should not see Register Vehicle button
    expect(screen.queryByText('Register Vehicle')).toBeNull();
    // In table actions, viewer sees "View", not "Check In" or "Cancel"
    expect(screen.getByText('View')).toBeDefined();
    expect(screen.queryByText('Check In')).toBeNull();
  });
});
