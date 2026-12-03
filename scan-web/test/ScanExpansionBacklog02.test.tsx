// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { ToastProvider } from '@ops/ui';
import { ScanHubPage } from '../src/features/hub/ScanHubPage.js';
import { ScanMovementsPage } from '../src/features/movements/ScanMovementsPage.js';
import { ScanReturnsPage } from '../src/features/returns/ScanReturnsPage.js';

const mockRoles = [
  'warehouse_admin',
  'receiving_operator',
  'picking_operator',
  'packing_operator',
  'inventory_controller',
  'returns_operator',
  'operator',
];

vi.mock('../src/app/AuthContext.js', () => ({
  useAuth: () => ({
    status: 'authenticated',
    user: {
      id: '33333333-3333-4333-8333-333333333333',
      email: 'floor@ops.local',
      fullName: 'Floor Operator',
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
const PROD_ID = '22222222-2222-4222-8222-222222222222';
const SRC_LOC_ID = '44444444-4444-4444-8444-444444444444';
const DST_LOC_ID = '55555555-5555-4555-8555-555555555555';
const RPL_ID = '66666666-6666-4666-8666-666666666666';
const RMA_ID = '77777777-7777-4777-8777-777777777777';
const RMA_LINE_ID = '88888888-8888-4888-8888-888888888888';

describe('Task #41 (Backlog 02): Mobile Scan Web Expansion', () => {
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it('shows RMA Intake Scan tile alongside existing scan workflows on ScanHubPage', () => {
    render(
      <MemoryRouter>
        <ToastProvider>
          <ScanHubPage />
        </ToastProvider>
      </MemoryRouter>,
    );
    expect(screen.getByText('Cycle Count Scan')).toBeTruthy();
    expect(screen.getByText('Movement Scan')).toBeTruthy();
    expect(screen.getByText('RMA Intake Scan')).toBeTruthy();
  });

  it('executes intelligent replenishment through ScanMovementsPage', async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('/api/v1/movements/tasks')) {
        return jsonResponse({ success: true, data: { items: [] } });
      }
      if (url.includes('/api/v1/replenishment/recommendations') && !url.includes('/execute') && !url.includes('/start')) {
        return jsonResponse({
          success: true,
          data: [
            {
              id: RPL_ID,
              recommendationNumber: 'RPL-MOB-01',
              warehouseId: WH_ID,
              clientId: '99999999-9999-4999-8999-999999999999',
              productId: PROD_ID,
              sku: 'SKU-RPL',
              destinationLocationId: DST_LOC_ID,
              destinationLocationCode: 'FP-01',
              suggestedSourceLocationId: SRC_LOC_ID,
              suggestedSourceLocationCode: 'RES-01',
              recommendedQtyBase: 10,
              movedQtyBase: 0,
              remainingQtyBase: 10,
              priority: 'urgent',
              status: 'planned',
            },
          ],
        });
      }
      if (url.includes('/locations')) {
        const isRes = url.includes('RES-01');
        return jsonResponse({
          success: true,
          data: {
            items: [
              {
                id: isRes ? SRC_LOC_ID : DST_LOC_ID,
                warehouseId: WH_ID,
                locationCode: isRes ? 'RES-01' : 'FP-01',
                barcodeValue: isRes ? 'RES-01' : 'FP-01',
                qrPayload: isRes ? 'LOC:RES-01' : 'LOC:FP-01',
                status: 'active',
              },
            ],
          },
        });
      }
      if (url.includes('/api/v1/products/lookup/barcode')) {
        return jsonResponse({
          success: true,
          data: {
            barcode: 'SKU-RPL',
            resolution: 'exact',
            matches: [{ productId: PROD_ID, skuCode: 'SKU-RPL' }],
          },
        });
      }
      if (url.includes(`/api/v1/replenishment/recommendations/${RPL_ID}/start`)) {
        return jsonResponse({ success: true, data: { id: RPL_ID, status: 'in_progress' } });
      }
      if (url.includes(`/api/v1/replenishment/recommendations/${RPL_ID}/execute`)) {
        return jsonResponse({
          success: true,
          data: { id: RPL_ID, status: 'completed', remainingQtyBase: 0 },
        });
      }
      return jsonResponse({ success: true, data: {} });
    });

    vi.stubGlobal('fetch', fetchMock);

    render(
      <MemoryRouter>
        <ToastProvider>
          <ScanMovementsPage />
        </ToastProvider>
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(screen.getByText('Replenishment (1)')).toBeTruthy();
    });
    fireEvent.click(screen.getByText('Replenishment (1)'));
    fireEvent.click(screen.getByRole('button', { name: 'Execute Replenishment' }));

    const scanInput = await screen.findByLabelText('Scan Source Location');
    fireEvent.change(scanInput, { target: { value: 'RES-01' } });
    fireEvent.submit(scanInput.closest('form')!);

    await waitFor(() => {
      expect(screen.getByLabelText('Scan SKU Barcode')).toBeTruthy();
    });
    const skuInput = screen.getByLabelText('Scan SKU Barcode');
    fireEvent.change(skuInput, { target: { value: 'SKU-RPL' } });
    fireEvent.submit(skuInput.closest('form')!);

    await waitFor(() => {
      expect(screen.getByLabelText('Scan Destination Pick Bin')).toBeTruthy();
    });
    const dstInput = screen.getByLabelText('Scan Destination Pick Bin');
    fireEvent.change(dstInput, { target: { value: 'FP-01' } });
    fireEvent.submit(dstInput.closest('form')!);

    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Confirm Replenishment' })).toBeTruthy();
    });
    fireEvent.click(screen.getByRole('button', { name: 'Confirm Replenishment' }));

    await waitFor(() => {
      expect(
        fetchMock.mock.calls.some(([u]) =>
          String(u).includes(`/api/v1/replenishment/recommendations/${RPL_ID}/execute`),
        ),
      ).toBe(true);
    });
  });

  it('completes RMA physical intake through ScanReturnsPage', async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('/api/v1/returns/rmas?')) {
        return jsonResponse({
          success: true,
          data: {
            items: [
              {
                id: RMA_ID,
                rmaNumber: 'RMA-MOB-01',
                warehouseId: WH_ID,
                clientId: '99999999-9999-4999-8999-999999999999',
                returnType: 'customer_return',
                status: 'expected',
                version: 1,
              },
            ],
          },
        });
      }
      if (url.includes(`/api/v1/returns/rmas/${RMA_ID}`) && !url.includes('/receive')) {
        return jsonResponse({
          success: true,
          data: {
            id: RMA_ID,
            rmaNumber: 'RMA-MOB-01',
            warehouseId: WH_ID,
            clientId: '99999999-9999-4999-8999-999999999999',
            returnType: 'customer_return',
            status: 'expected',
            version: 1,
            lines: [
              {
                id: RMA_LINE_ID,
                productId: PROD_ID,
                sku: 'SKU-RET',
                expectedBaseQty: 3,
                receivedBaseQty: 0,
                status: 'expected',
                batchNumber: null,
              },
            ],
          },
        });
      }
      if (url.includes('/locations')) {
        return jsonResponse({
          success: true,
          data: {
            items: [
              {
                id: SRC_LOC_ID,
                warehouseId: WH_ID,
                locationCode: 'QRN-01',
                barcodeValue: 'QRN-01',
                qrPayload: 'LOC:QRN-01',
                status: 'active',
              },
            ],
          },
        });
      }
      if (url.includes('/api/v1/products/lookup/barcode')) {
        return jsonResponse({
          success: true,
          data: {
            barcode: 'SKU-RET',
            resolution: 'exact',
            matches: [{ productId: PROD_ID, skuCode: 'SKU-RET' }],
          },
        });
      }
      if (url.includes(`/api/v1/returns/rmas/${RMA_ID}/receive`)) {
        return jsonResponse({
          success: true,
          data: {
            rma: { id: RMA_ID, rmaNumber: 'RMA-MOB-01', status: 'received', version: 2, lines: [] },
            receipt: { receiptNumber: 'RR-001' },
          },
        });
      }
      return jsonResponse({ success: true, data: {} });
    });

    vi.stubGlobal('fetch', fetchMock);

    render(
      <MemoryRouter>
        <ToastProvider>
          <ScanReturnsPage />
        </ToastProvider>
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(screen.getByText('RMA-MOB-01')).toBeTruthy();
    });
    fireEvent.click(screen.getByRole('button', { name: 'Open RMA' }));

    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Receive Line' })).toBeTruthy();
    });
    fireEvent.click(screen.getByRole('button', { name: 'Receive Line' }));

    const locInput = await screen.findByLabelText('Scan Quarantine Location');
    fireEvent.change(locInput, { target: { value: 'QRN-01' } });
    fireEvent.submit(locInput.closest('form')!);

    await waitFor(() => {
      expect(screen.getByLabelText('Scan Returned SKU Barcode')).toBeTruthy();
    });
    const skuInput = screen.getByLabelText('Scan Returned SKU Barcode');
    fireEvent.change(skuInput, { target: { value: 'SKU-RET' } });
    fireEvent.submit(skuInput.closest('form')!);

    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Confirm Intake' })).toBeTruthy();
    });
    fireEvent.click(screen.getByRole('button', { name: 'Confirm Intake' }));

    await waitFor(() => {
      expect(
        fetchMock.mock.calls.some(([u]) =>
          String(u).includes(`/api/v1/returns/rmas/${RMA_ID}/receive`),
        ),
      ).toBe(true);
    });
  });
});
