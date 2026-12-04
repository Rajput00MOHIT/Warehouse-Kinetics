// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { ToastProvider } from '@ops/ui';
import { LabelsWorkspacePage } from '../src/features/labels/LabelsWorkspacePage.js';

let mockRoles: string[] = ['warehouse_admin'];
const mockUserId = '11111111-1111-4111-8111-111111111111';
const WH_ID = '22222222-2222-4222-8222-222222222222';
const TEMPLATE_ID = '33333333-3333-4333-8333-333333333333';
const LOG_ID = '44444444-4444-4444-8444-444444444444';

vi.mock('../src/app/AuthContext.js', () => ({
  useAuth: () => ({
    status: 'authenticated',
    user: {
      id: mockUserId,
      email: 'admin@ops.local',
      fullName: 'Label Admin',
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
  totalPrinted: 42,
  reprintCount: 3,
  locationLabels: 15,
  productLabels: 12,
  packageLabels: 8,
  equipmentTags: 5,
  gateBadges: 2,
};

const mockTemplates = [
  {
    id: TEMPLATE_ID,
    warehouseId: null,
    name: 'Standard Location 4x2',
    code: 'SYS-LOC-4X2',
    entityType: 'location',
    labelSize: '4x2',
    format: 'svg',
    contentTemplate: '{{title}}',
    isDefault: true,
    isActive: true,
    version: 1,
    createdAt: '2026-11-30T10:00:00Z',
    updatedAt: '2026-11-30T10:00:00Z',
  },
];

const mockLogs = [
  {
    id: LOG_ID,
    warehouseId: WH_ID,
    templateId: TEMPLATE_ID,
    entityType: 'location',
    entityId: 'A01-01-01',
    entityReference: 'A01-01-01',
    format: 'svg',
    labelSize: '4x2',
    copies: 2,
    printedBy: mockUserId,
    printedByName: 'Label Admin',
    isReprint: false,
    reprintReason: null,
    metadata: { zone: 'Z-01' },
    createdAt: '2026-11-30T11:00:00Z',
  },
];

function setupFetchMock() {
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    const url = String(input);
    const method = init?.method ?? 'GET';

    if (url.includes('/api/v1/labels/summary')) {
      return jsonResponse(mockSummary) as unknown as Response;
    }

    if (url.includes('/api/v1/labels/templates')) {
      if (method === 'POST') {
        const body = JSON.parse(String(init?.body ?? '{}'));
        return jsonResponse({
          id: 'new-tmpl-id',
          ...body,
          version: 1,
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
        }) as unknown as Response;
      }
      return jsonResponse(mockTemplates) as unknown as Response;
    }

    if (url.includes('/api/v1/labels/history')) {
      return jsonResponse({
        items: mockLogs,
        pagination: {
          page: 1,
          pageSize: 10,
          totalItems: 1,
          totalPages: 1,
          hasNextPage: false,
          hasPreviousPage: false,
        },
      }) as unknown as Response;
    }

    if (url.includes('/api/v1/labels/preview')) {
      return jsonResponse({
        entityType: 'location',
        entityId: 'A01-01-01',
        entityReference: 'A01-01-01',
        title: 'A01-01-01',
        subtitle: 'Zone: Z-01',
        barcodeValue: 'A01-01-01',
        barcodeSvg: '<svg id="barcode-mock"></svg>',
        qrSvg: '<svg id="qr-mock"></svg>',
        zplPayload: '^XA^FD A01-01-01 ^FS^XZ',
        htmlPayload: '<div>A01-01-01</div>',
        labelSize: '4x2',
        format: 'svg',
        copies: 1,
        metadata: { zone: 'Z-01' },
      }) as unknown as Response;
    }

    if (url.includes('/api/v1/warehouses')) {
      return jsonResponse([
        { id: WH_ID, code: 'WH-01', name: 'Main Facility', status: 'active' },
      ]) as unknown as Response;
    }

    return jsonResponse({}) as unknown as Response;
  });
}

function renderWorkspace() {
  return render(
    <ToastProvider>
      <MemoryRouter initialEntries={['/labels']}>
        <Routes>
          <Route path="/labels" element={<LabelsWorkspacePage />} />
        </Routes>
      </MemoryRouter>
    </ToastProvider>,
  );
}

describe('WMS-LABEL01: LabelsWorkspacePage Frontend Component Tests', () => {
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    mockRoles = ['warehouse_admin'];
  });

  it('renders workspace title and KPI summary metrics', async () => {
    setupFetchMock();
    renderWorkspace();

    expect(await screen.findByRole('heading', { level: 1, name: 'Labels & Printing Management' })).toBeDefined();

    // Verify summary KPI values
    expect(await screen.findByText('42')).toBeDefined(); // Total Printed
    expect(screen.getByText('15')).toBeDefined(); // Location
    expect(screen.getByText('12')).toBeDefined(); // Product SKU
    expect(screen.getByText('8')).toBeDefined(); // Package
    expect(screen.getByText('5')).toBeDefined(); // Equipment
    expect(screen.getByText('3')).toBeDefined(); // Reprints
  });

  it('allows generating and previewing a label', async () => {
    setupFetchMock();
    renderWorkspace();

    await screen.findByText('Labels & Printing Management');

    // Switch to package entity type (text input) and enter reference
    fireEvent.change(screen.getByLabelText(/Entity Type/i), { target: { value: 'package' } });
    const entityInput = screen.getByPlaceholderText(/e\.g\. PKG-20261130-01/i);
    fireEvent.change(entityInput, { target: { value: 'PKG-20261130-01' } });

    const previewBtn = screen.getByRole('button', { name: /Preview Label/i });
    fireEvent.click(previewBtn);

    // After preview, expect rendered card content
    await waitFor(() => {
      expect(screen.getByText('Raw ZPL II Text Stream:')).toBeDefined();
      expect(screen.getByText(/Raw ZPL II Text Stream:/).parentElement?.querySelector('pre')?.textContent).toContain('^XA');
    });
  });

  it('navigates between generator, history, and templates tabs', async () => {
    setupFetchMock();
    renderWorkspace();

    await screen.findByText('Labels & Printing Management');

    // Click Templates tab
    const templatesTab = screen.getByRole('tab', { name: /Templates/i });
    fireEvent.click(templatesTab);

    // Expect template row in DataTable
    expect(await screen.findByText('SYS-LOC-4X2')).toBeDefined();
    expect(screen.getByText('Standard Location 4x2')).toBeDefined();

    // Click History tab
    const historyTab = screen.getByRole('tab', { name: /Print & Reprint History/i });
    fireEvent.click(historyTab);

    // Expect print log row in DataTable
    expect(await screen.findByText('A01-01-01')).toBeDefined();
    expect(screen.getByText('Reprint')).toBeDefined();
  });

  it('denies mutation buttons (Add Template, Print, Reprint) for viewer role', async () => {
    mockRoles = ['viewer'];
    setupFetchMock();
    renderWorkspace();

    await screen.findByText('Labels & Printing Management');

    // Add Template should not be visible for viewer
    expect(screen.queryByRole('button', { name: /Add Template/i })).toBeNull();

    // Print Label button should not be visible for viewer
    expect(screen.queryByRole('button', { name: /Print Label/i })).toBeNull();

    // Switch to history tab
    const historyTab = screen.getByRole('tab', { name: /Print & Reprint History/i });
    fireEvent.click(historyTab);

    // Wait for log item
    expect(await screen.findByText('A01-01-01')).toBeDefined();
    // Reprint action button in row should not be visible for viewer
    expect(screen.queryByRole('button', { name: /^Reprint$/i })).toBeNull();
  });
});
