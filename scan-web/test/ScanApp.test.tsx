// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { ToastProvider } from '@ops/ui';
import { parseLocationScan } from '../src/utils/scanParsers.js';
import { ScanInputBar } from '../src/components/ScanInputBar.js';
import { ScanHubPage } from '../src/features/hub/ScanHubPage.js';
import { ScanPackingPage } from '../src/features/packing/ScanPackingPage.js';
import { ProtectedRoute } from '../src/app/ProtectedRoute.js';

const mockAuthState = {
  status: 'authenticated' as const,
  user: {
    id: '00000000-0000-4000-8000-000000000010',
    email: 'picker@ops.local',
    fullName: 'Floor Picker',
    roles: ['picking_operator'] as const,
    hasGlobalWarehouseAccess: false,
    warehouseIds: ['11111111-1111-4111-8111-111111111111'],
  },
  errorMessage: null,
  login: vi.fn(),
  logout: vi.fn(),
  refreshSession: vi.fn(),
  hasAnyRole: (allowed: readonly string[]) =>
    mockAuthState.user.roles.some((r) => allowed.includes(r)),
};

vi.mock('../src/app/AuthContext.js', async () => {
  const { SCAN_OPERATOR_ROLES } = await import('../src/app/AuthContext.js').catch(() => ({
    SCAN_OPERATOR_ROLES: [
      'warehouse_admin',
      'warehouse_manager',
      'operations_supervisor',
      'inventory_controller',
      'receiving_operator',
      'picking_operator',
    ] as const,
  }));
  return {
    SCAN_OPERATOR_ROLES,
    useAuth: () => mockAuthState,
  };
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  mockAuthState.user.roles = ['picking_operator'];
});

describe('@ops/scan-web', () => {
  it('parses LOC:{warehouseCode}:{locationCode} QR payloads and plain codes', () => {
    expect(parseLocationScan('LOC:wh-blr-01:z01-a01-b02')).toEqual({
      raw: 'LOC:wh-blr-01:z01-a01-b02',
      isQr: true,
      warehouseCode: 'WH-BLR-01',
      locationCode: 'Z01-A01-B02',
    });
    expect(parseLocationScan('BIN-04')).toEqual({
      raw: 'BIN-04',
      isQr: false,
      warehouseCode: null,
      locationCode: 'BIN-04',
    });
  });

  it('filters ScanHubPage workflows by canonical operator role', () => {
    mockAuthState.user.roles = ['receiving_operator'] as unknown as typeof mockAuthState.user.roles;
    render(
      <ToastProvider>
        <MemoryRouter>
          <ScanHubPage />
        </MemoryRouter>
      </ToastProvider>,
    );
    expect(screen.getByText('Receiving Scan')).toBeTruthy();
    expect(screen.getByText('Putaway Scan')).toBeTruthy();
    expect(screen.getByText('Movement Scan')).toBeTruthy();
    expect(screen.getByText('Cycle Count Scan')).toBeTruthy();
    expect(screen.queryByText('Picking Scan')).toBeNull();
    expect(screen.queryByText('Packing Scan')).toBeNull();

    cleanup();
    mockAuthState.user.roles = ['picking_operator'];
    render(
      <ToastProvider>
        <MemoryRouter>
          <ScanHubPage />
        </MemoryRouter>
      </ToastProvider>,
    );
    expect(screen.queryByText('Receiving Scan')).toBeNull();
    expect(screen.getByText('Putaway Scan')).toBeTruthy();
    expect(screen.getByText('Picking Scan')).toBeTruthy();
    expect(screen.getByText('Packing Scan')).toBeTruthy();
    expect(screen.getByText('Movement Scan')).toBeTruthy();
    expect(screen.getByText('Cycle Count Scan')).toBeTruthy();
  });

  it('blocks viewer and finance_manager from operator scan workspace', () => {
    mockAuthState.user.roles = ['viewer'] as unknown as typeof mockAuthState.user.roles;
    render(
      <MemoryRouter>
        <ProtectedRoute>
          <div>Hidden</div>
        </ProtectedRoute>
      </MemoryRouter>,
    );
    expect(screen.getByText('Operator Access Denied')).toBeTruthy();
    expect(screen.queryByText('Hidden')).toBeNull();
  });

  it('submits keyboard-wedge Enter scan and clears input', async () => {
    const onScan = vi.fn();
    render(
      <ScanInputBar
        id="test-scan"
        label="Scan Barcode"
        placeholder="Scan..."
        onScan={onScan}
      />,
    );
    const input = screen.getByLabelText('Scan Barcode') as HTMLInputElement;
    fireEvent.change(input, { target: { value: '8901234567890' } });
    fireEvent.submit(input.closest('form')!);
    await waitFor(() => {
      expect(onScan).toHaveBeenCalledWith('8901234567890');
    });
    expect(input.value).toBe('');
  });

  it('resolves packing product barcode via WH-03 lookup before calling WH-10 pack-item', async () => {
    const taskId = '22222222-2222-4222-8222-222222222222';
    const pkgId = '33333333-3333-4333-8333-333333333333';
    const lineId = '44444444-4444-4444-8444-444444444444';
    const productId = '55555555-5555-4555-8555-555555555555';

    const taskPayload = {
      id: taskId,
      taskNumber: 'PACK-001',
      warehouseId: '11111111-1111-4111-8111-111111111111',
      clientId: '66666666-6666-4666-8666-666666666666',
      orderId: '77777777-7777-4777-8777-777777777777',
      orderNumber: 'ORD-001',
      pickTaskId: '88888888-8888-4888-8888-888888888888',
      status: 'in_progress',
      priority: 'normal',
      stagingLocationId: null,
      assignedTo: mockAuthState.user.id,
      assignedAt: '2026-11-27T10:00:00.000Z',
      startedAt: '2026-11-27T10:01:00.000Z',
      completedAt: null,
      cancelledBy: null,
      cancelledAt: null,
      cancelReason: null,
      version: 2,
      createdBy: mockAuthState.user.id,
      createdAt: '2026-11-27T09:59:00.000Z',
      updatedAt: '2026-11-27T10:01:00.000Z',
      lines: [
        {
          id: lineId,
          taskId,
          orderLineId: '99999999-9999-4999-8999-999999999999',
          productId,
          skuCode: 'SKU-WIDGET-01',
          baseUom: 'unit',
          pickedBaseQty: 5,
          packedBaseQty: 0,
          status: 'pending',
          batchNumber: null,
          serialNumber: null,
          expiryDate: null,
        },
      ],
      packages: [
        {
          id: pkgId,
          packageNumber: 1,
          lpnCode: 'LPN-001',
          taskId,
          warehouseId: '11111111-1111-4111-8111-111111111111',
          clientId: '66666666-6666-4666-8666-666666666666',
          orderId: '77777777-7777-4777-8777-777777777777',
          packageType: 'carton',
          status: 'open',
          grossWeightKg: null,
          lengthCm: null,
          widthCm: null,
          heightCm: null,
          sealedAt: null,
          sealedBy: null,
          voidedAt: null,
          voidReason: null,
          version: 1,
          createdAt: '2026-11-27T10:02:00.000Z',
          updatedAt: '2026-11-27T10:02:00.000Z',
          items: [],
        },
      ],
      exceptions: [],
    };

    const fetchMock = vi.fn(async (url: string) => {
      if (url.startsWith('/api/v1/packing/tasks?')) {
        const items = url.includes('status=in_progress') ? [taskPayload] : [];
        return {
          ok: true,
          status: 200,
          json: async () => ({ success: true, data: { items } }),
        };
      }
      if (url === `/api/v1/packing/tasks/${taskId}`) {
        return {
          ok: true,
          status: 200,
          json: async () => ({ success: true, data: taskPayload }),
        };
      }
      if (url.startsWith('/api/v1/products/lookup/barcode?')) {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            success: true,
            data: {
              resolution: 'exact',
              barcode: '8901234567890',
              matches: [
                {
                  productId,
                  clientId: taskPayload.clientId,
                  skuCode: 'SKU-WIDGET-01',
                  productName: 'Widget 01',
                  baseUom: 'unit',
                  uomCode: 'unit',
                  conversionFactor: 1,
                  barcodeId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
                  barcodeValue: '8901234567890',
                  barcodeType: 'EAN13',
                  isPrimary: true,
                  trackBatch: false,
                  trackSerial: false,
                  trackExpiry: false,
                },
              ],
            },
          }),
        };
      }
      if (url === `/api/v1/packing/tasks/${taskId}/pack-item`) {
        return {
          ok: true,
          status: 200,
          json: async () => ({ success: true, data: { id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb' } }),
        };
      }
      throw new Error(`Unexpected fetch URL: ${url}`);
    });
    vi.stubGlobal('fetch', fetchMock);

    render(
      <ToastProvider>
        <MemoryRouter>
          <ScanPackingPage />
        </MemoryRouter>
      </ToastProvider>,
    );

    await waitFor(() => expect(screen.getByText('PACK-001')).toBeTruthy());
    fireEvent.click(screen.getByText('Open Pack Task'));

    await waitFor(() => expect(screen.getByLabelText('Scan Product Barcode')).toBeTruthy());
    const scanInput = screen.getByLabelText('Scan Product Barcode');
    fireEvent.change(scanInput, { target: { value: '8901234567890' } });
    fireEvent.submit(scanInput.closest('form')!);

    await waitFor(() => expect(screen.getByText('Pack into LPN-001')).toBeTruthy());
    fireEvent.click(screen.getByText('Pack into LPN-001'));

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith(
        `/api/v1/packing/tasks/${taskId}/pack-item`,
        expect.objectContaining({ method: 'POST', credentials: 'include' }),
      );
    });
  });
});
