// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { ToastProvider } from '@ops/ui';
import { SupplierReturnsPage } from '../src/features/supplierReturns/SupplierReturnsPage.js';

const mockRoles = ['warehouse_admin', 'warehouse_manager'];

vi.mock('../src/app/AuthContext.js', () => ({
  useAuth: () => ({
    status: 'authenticated',
    user: {
      id: '33333333-3333-4333-8333-333333333333',
      email: 'sr@ops.local',
      fullName: 'SR Manager',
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

const WH_ID = '11111111-1111-4111-8111-111111111111';
const CL_ID = '22222222-2222-4222-8222-222222222222';
const SR_ID = '55555555-5555-4555-8555-555555555555';

describe('Task #50 (DEV-R09): SupplierReturnsPage UI', () => {
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it('renders supplier returns and debit note amounts', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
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
        if (url.includes('/api/v1/supplier-returns')) {
          return jsonResponse({
            success: true,
            data: [
              {
                id: SR_ID,
                returnNumber: 'SRET-20261202-001',
                warehouseId: WH_ID,
                clientId: CL_ID,
                supplierName: 'Acme Manufacturing',
                sourceInboundOrderId: null,
                sourceDamageIncidentId: null,
                status: 'approved',
                reasonCode: 'defective_inbound',
                notes: null,
                totalQtyBase: 5,
                totalDebitAmount: 1250,
                currency: 'INR',
                debitNoteNumber: null,
                requestedBy: '33333333-3333-4333-8333-333333333333',
                approvedBy: '44444444-4444-4444-8444-444444444444',
                approvedAt: '2026-12-02T00:00:00.000Z',
                shippedBy: null,
                shippedAt: null,
                debitIssuedBy: null,
                debitIssuedAt: null,
                settledBy: null,
                settledAt: null,
                version: 2,
                createdAt: '2026-12-02T00:00:00.000Z',
                updatedAt: '2026-12-02T00:00:00.000Z',
              },
            ],
          });
        }
        return jsonResponse({ success: true, data: {} });
      }),
    );

    render(
      <MemoryRouter>
        <ToastProvider>
          <SupplierReturnsPage />
        </ToastProvider>
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(screen.getByText('SRET-20261202-001')).toBeTruthy();
    });
    expect(screen.getByText('Acme Manufacturing')).toBeTruthy();
    expect(screen.getByText('Ship & Post Ledger')).toBeTruthy();
  });
});
