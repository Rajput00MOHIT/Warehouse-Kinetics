// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { ToastProvider } from '@ops/ui';
import { WaveDetailPage } from '../src/features/picking/WaveDetailPage.js';

const mockRoles = ['warehouse_admin'];

vi.mock('../src/app/AuthContext.js', () => ({
  useAuth: () => ({
    status: 'authenticated',
    user: {
      id: '33333333-3333-4333-8333-333333333333',
      email: 'adm@ops.local',
      fullName: 'Admin User',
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

const WAVE_ID = '55555555-5555-4555-8555-555555555555';
const WH_ID = '11111111-1111-4111-8111-111111111111';
const LOC_ID = '22222222-2222-4222-8222-222222222222';
const PROD_ID = '44444444-4444-4444-8444-444444444444';

describe('WMS-WAVE01: WaveDetailPage UI', () => {
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it('releases a draft wave and confirms consolidated batch pick', async () => {
    let status: 'draft' | 'released' | 'completed' = 'draft';
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input.toString();
      const method = init?.method ?? 'GET';

      if (url.endsWith(`/waves/${WAVE_ID}`) && method === 'GET') {
        return jsonResponse({
          success: true,
          data: {
            id: WAVE_ID,
            waveNumber: 'WAV-20261201-001',
            warehouseId: WH_ID,
            warehouseCode: 'WH-BLR-01',
            waveType: 'cluster',
            status,
            priority: 'high',
            cutoffAt: null,
            assignedTo: null,
            notes: null,
            releasedAt: status === 'draft' ? null : '2026-12-01T12:00:00.000Z',
            completedAt: status === 'completed' ? '2026-12-01T12:05:00.000Z' : null,
            cancelledAt: null,
            cancelReason: null,
            version: 1,
            createdAt: '2026-12-01T11:55:00.000Z',
            orders: [
              {
                id: '66666666-6666-4666-8666-666666666666',
                waveId: WAVE_ID,
                orderId: '77777777-7777-4777-8777-777777777777',
                orderNumber: 'ORD-1001',
                orderStatus: status === 'completed' ? 'picked' : 'released_to_picking',
                clientId: '88888888-8888-4888-8888-888888888888',
                toteCode: 'TOTE-01',
                pickTaskId: status === 'draft' ? null : '99999999-9999-4999-8999-999999999999',
                pickTaskNumber: status === 'draft' ? null : 'PCK-1001',
                pickTaskStatus: status === 'draft' ? null : status === 'completed' ? 'completed' : 'pending',
              },
            ],
            consolidatedLines:
              status === 'draft'
                ? []
                : [
                    {
                      key: `${LOC_ID}:${PROD_ID}:`,
                      locationId: LOC_ID,
                      locationCode: 'A01-R01-B01',
                      productId: PROD_ID,
                      skuCode: 'SKU-WAVE-1',
                      productName: 'Wave Test Item',
                      batchNumber: null,
                      totalRequiredQty: 5,
                      totalPickedQty: status === 'completed' ? 5 : 0,
                      remainingQty: status === 'completed' ? 0 : 5,
                      allocations: [
                        {
                          pickTaskId: '99999999-9999-4999-8999-999999999999',
                          pickTaskLineId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
                          orderId: '77777777-7777-4777-8777-777777777777',
                          orderNumber: 'ORD-1001',
                          toteCode: 'TOTE-01',
                          requiredQty: 5,
                          pickedQty: status === 'completed' ? 5 : 0,
                          remainingQty: status === 'completed' ? 0 : 5,
                          lineVersion: 1,
                        },
                      ],
                    },
                  ],
          },
        });
      }

      if (url.endsWith(`/waves/${WAVE_ID}/release`) && method === 'POST') {
        status = 'released';
        return jsonResponse({ success: true, data: { id: WAVE_ID, status: 'released' } });
      }

      if (url.endsWith(`/waves/${WAVE_ID}/confirm-pick`) && method === 'POST') {
        status = 'completed';
        return jsonResponse({ success: true, data: { id: WAVE_ID, status: 'completed' } });
      }

      return jsonResponse({ success: true, data: {} });
    });

    vi.stubGlobal('fetch', fetchMock);

    render(
      <MemoryRouter initialEntries={[`/picking/waves/${WAVE_ID}`]}>
        <ToastProvider>
          <Routes>
            <Route path="/picking/waves/:waveId" element={<WaveDetailPage />} />
          </Routes>
        </ToastProvider>
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(screen.getByText('No consolidated pick lines yet')).toBeTruthy();
    });

    fireEvent.click(screen.getByRole('button', { name: 'Release Wave' }));

    await waitFor(() => {
      expect(screen.getByText('A01-R01-B01')).toBeTruthy();
      expect(screen.getByText('SKU-WAVE-1')).toBeTruthy();
    });

    fireEvent.click(screen.getByRole('button', { name: 'Confirm Batch Pick' }));

    await waitFor(() => {
      expect(screen.getByLabelText(/Picked Quantity/)).toBeTruthy();
    });

    const submitButtons = screen.getAllByRole('button', { name: 'Confirm Batch Pick' });
    fireEvent.click(submitButtons[submitButtons.length - 1]!);

    await waitFor(() => {
      expect(screen.getByText('Picked')).toBeTruthy();
    });
  });
});
