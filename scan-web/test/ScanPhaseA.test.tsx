// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { ToastProvider } from '@ops/ui';
import { ScanDispatchPage } from '../src/features/dispatch/ScanDispatchPage.js';
import { ScanPickingPage } from '../src/features/picking/ScanPickingPage.js';

const mockRoles = ['warehouse_admin', 'picking_operator'];

vi.mock('../src/app/AuthContext.js', () => ({
  useAuth: () => ({
    status: 'authenticated',
    user: {
      id: '33333333-3333-4333-8333-333333333333',
      email: 'scan@ops.local',
      fullName: 'Scan Operator',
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
  return { ok: status >= 200 && status < 300, status, json: async () => body };
}

describe('Phase A Mobile Scan: Batch/Cluster Picking & Dispatch Loading', () => {
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it('switches to Batch / Cluster Waves mode in ScanPickingPage', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.includes('/api/v1/picking/waves')) {
          return jsonResponse({
            success: true,
            data: {
              items: [{ id: 'w1', waveNumber: 'WV-2026-01', waveType: 'cluster', status: 'released' }],
            },
          });
        }
        return jsonResponse({ success: true, data: { items: [] } });
      }),
    );

    render(
      <MemoryRouter>
        <ToastProvider>
          <ScanPickingPage />
        </ToastProvider>
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(screen.getByText('Batch / Cluster Waves')).toBeTruthy();
    });
    fireEvent.click(screen.getByText('Batch / Cluster Waves'));
    await waitFor(() => {
      expect(screen.getByText('WV-2026-01')).toBeTruthy();
    });
  });

  it('renders staged shipments and verifies LPNs in ScanDispatchPage', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.includes('/api/v1/dispatch/shipments/s1')) {
          return jsonResponse({
            success: true,
            data: { id: 's1', shipmentNumber: 'SHP-2026-01', status: 'staged', carrierName: 'BlueDart', version: 1 },
          });
        }
        if (url.includes('/api/v1/dispatch/shipments')) {
          return jsonResponse({
            success: true,
            data: {
              items: [{ id: 's1', shipmentNumber: 'SHP-2026-01', status: 'staged', carrierName: 'BlueDart', version: 1 }],
            },
          });
        }
        return jsonResponse({ success: true, data: {} });
      }),
    );

    render(
      <MemoryRouter>
        <ToastProvider>
          <ScanDispatchPage />
        </ToastProvider>
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(screen.getByText('SHP-2026-01')).toBeTruthy();
    });
    fireEvent.click(screen.getByText('Open Shipment'));
    await waitFor(() => {
      expect(screen.getByText('Confirm Dispatch')).toBeTruthy();
    });
  });
});
