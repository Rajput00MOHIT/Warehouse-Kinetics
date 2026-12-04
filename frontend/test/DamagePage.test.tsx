// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { ToastProvider } from '@ops/ui';
import { DamageWorkspacePage } from '../src/features/damage/DamageWorkspacePage.js';

let mockRoles: string[] = ['warehouse_admin'];
const mockUserId = '11111111-1111-4111-8111-111111111111';
const WH_ID = '22222222-2222-4222-8222-222222222222';
const INCIDENT_ID = '33333333-3333-4333-8333-333333333333';

vi.mock('../src/app/AuthContext.js', () => ({
  useAuth: () => ({
    status: 'authenticated',
    user: {
      id: mockUserId,
      email: 'admin@ops.local',
      fullName: 'Damage Manager',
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

const mockSummary = {
  totalIncidents: 12,
  pendingInspection: 3,
  pendingApproval: 2,
  approvedReady: 4,
  dispositioned: 3,
  totalQuarantinedQty: 125,
  totalEstimatedLoss: 4500,
};

const mockIncidents = [
  {
    id: INCIDENT_ID,
    incidentNumber: 'INC-20261130-TEST01',
    warehouseId: WH_ID,
    warehouseCode: 'WH-MAIN',
    clientId: 'cl-1',
    clientCode: 'CL-01',
    clientName: 'Premier Client',
    productId: 'p-1',
    skuCode: 'SKU-FORKLIFT-CRUSH',
    productName: 'Heavy Industrial Valve',
    baseUom: 'unit',
    locationId: 'loc-1',
    locationCode: 'BIN-A01-01',
    targetLocationId: null,
    targetLocationCode: null,
    sourceWorkflow: 'storage',
    sourceReferenceId: null,
    damageCategory: 'packaging_crush',
    damageSeverity: 'moderate',
    status: 'pending_approval',
    qtyDamagedBase: 10,
    qtyDispositionedBase: 0,
    batchNumber: 'LOT-9988',
    serialNumber: null,
    expiryDate: null,
    reasonDescription: 'Forklift crushed outer carton during storage reorganization.',
    reportedBy: 'user-operator',
    reportedByName: 'Bob Operator',
    reportedAt: '2026-11-30T10:00:00Z',
    quarantineLedgerEntryId: 'led-quar-1',
    inspectedBy: 'user-qa',
    inspectedByName: 'Alice Inspector',
    inspectedAt: '2026-11-30T11:00:00Z',
    conditionGrade: 'grade_b_reworkable',
    inspectionNotes: 'Inner valve undamaged. Repack and return to stock.',
    recommendedDisposition: 'return_to_stock',
    approvedBy: null,
    approvedByName: null,
    approvedAt: null,
    approvalStatus: null,
    approvalNotes: null,
    approvedDisposition: null,
    dispositionedBy: null,
    dispositionedByName: null,
    dispositionedAt: null,
    dispositionLedgerEntryId: null,
    dispositionNotes: null,
    estimatedLossAmount: 350.0,
    currency: 'USD',
    version: 2,
    evidence: [
      {
        id: 'ev-1',
        incidentId: INCIDENT_ID,
        evidenceType: 'photo',
        fileName: 'crushed_pallet.jpg',
        fileUrl: 'https://storage.ops.internal/damage/crushed_pallet.jpg',
        caption: 'Crushed pallet front view',
        uploadedBy: 'user-operator',
        createdAt: '2026-11-30T10:05:00Z',
      },
    ],
    timeline: [
      {
        id: 'time-1',
        incidentId: INCIDENT_ID,
        action: 'incident_reported',
        toStatus: 'reported',
        actorId: 'user-operator',
        actorName: 'Bob Operator',
        actorRole: 'inventory_controller',
        notes: 'Forklift crushed outer carton.',
        metadata: {},
        createdAt: '2026-11-30T10:00:00Z',
      },
      {
        id: 'time-2',
        incidentId: INCIDENT_ID,
        action: 'inspection_submitted',
        fromStatus: 'reported',
        toStatus: 'pending_approval',
        actorId: 'user-qa',
        actorName: 'Alice Inspector',
        actorRole: 'operations_supervisor',
        notes: 'Repack and return to stock.',
        metadata: {},
        createdAt: '2026-11-30T11:00:00Z',
      },
    ],
    createdAt: '2026-11-30T10:00:00Z',
    updatedAt: '2026-11-30T11:00:00Z',
  },
];

function setupFetchMock() {
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    const url = String(input);
    const method = init?.method ?? 'GET';

    if (url.includes('/api/v1/damage/summary')) {
      return jsonResponse(mockSummary) as unknown as Response;
    }

    if (url.includes('/api/v1/damage/incidents/') && method === 'GET') {
      return jsonResponse(mockIncidents[0]) as unknown as Response;
    }

    if (url.includes('/api/v1/damage/incidents') && method === 'GET') {
      return jsonResponse({
        items: mockIncidents,
        pagination: {
          page: 1,
          pageSize: 25,
          totalItems: mockIncidents.length,
          totalPages: 1,
          hasNextPage: false,
          hasPreviousPage: false,
        },
      }) as unknown as Response;
    }

    if (url.includes('/api/v1/warehouses')) {
      return jsonResponse([
        { id: WH_ID, code: 'WH-MAIN', name: 'Main Distribution Hub', status: 'active' },
      ]) as unknown as Response;
    }

    return jsonResponse({}) as unknown as Response;
  });
}

function renderDamagePage() {
  return render(
    <ToastProvider>
      <MemoryRouter initialEntries={['/damage']}>
        <Routes>
          <Route path="/damage" element={<DamageWorkspacePage />} />
        </Routes>
      </MemoryRouter>
    </ToastProvider>,
  );
}

describe('DamageWorkspacePage UI Integration Tests', () => {
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    mockRoles = ['warehouse_admin'];
  });

  it('1. Renders Damage & Disposition workspace with KPI cards', async () => {
    setupFetchMock();
    renderDamagePage();

    expect(await screen.findByText('Damage & Disposition Management')).toBeDefined();
    expect(screen.getByText('TOTAL INCIDENTS')).toBeDefined();
    expect(screen.getByText('PENDING INSPECTION')).toBeDefined();
    expect(screen.getByText('QUARANTINED STOCK')).toBeDefined();

    // Verify KPI values from mock
    expect(await screen.findByText('12')).toBeDefined();
    expect(await screen.findByText('125')).toBeDefined();
  });

  it('2. Lists damage incidents with incident number, SKU, location, and status', async () => {
    setupFetchMock();
    renderDamagePage();

    expect(await screen.findByText('INC-20261130-TEST01')).toBeDefined();
    expect(screen.getByText('SKU-FORKLIFT-CRUSH')).toBeDefined();
    expect(screen.getByText('BIN-A01-01')).toBeDefined();
    expect(screen.getAllByText('PENDING APPROVAL').length).toBeGreaterThanOrEqual(1);
  });

  it('3. Switches to Quarantine Inventory tab', async () => {
    setupFetchMock();
    renderDamagePage();

    const quarTab = await screen.findByRole('tab', { name: /Quarantine Inventory/i });
    fireEvent.click(quarTab);

    expect(await screen.findByText('INC-20261130-TEST01')).toBeDefined();
  });

  it('4. Opens Incident Detail Drawer on clicking incident number', async () => {
    setupFetchMock();
    renderDamagePage();

    const incidentBtn = await screen.findByText('INC-20261130-TEST01');
    fireEvent.click(incidentBtn);

    expect(await screen.findByText('Incident INC-20261130-TEST01')).toBeDefined();
    expect(screen.getByText('Forklift crushed outer carton during storage reorganization.')).toBeDefined();
    expect(screen.getByText('Alice Inspector')).toBeDefined();
    expect(screen.getByText('GRADE B REWORKABLE')).toBeDefined();
    expect(screen.getByText('RETURN TO STOCK')).toBeDefined();
    expect(screen.getByText('crushed_pallet.jpg')).toBeDefined();
  });

  it('5. Role gating: viewer does not see Report Damage button', async () => {
    mockRoles = ['viewer'];
    setupFetchMock();
    renderDamagePage();

    await screen.findByText('Damage & Disposition Management');
    expect(screen.queryByRole('button', { name: /Report Damage/i })).toBeNull();
  });
});
