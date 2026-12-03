// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { ToastProvider } from '@ops/ui';
import { ReverseShipmentPanel } from '../src/features/returns/ReverseShipmentPanel.js';

const mockRoles = ['operations_supervisor'];

vi.mock('../src/app/AuthContext.js', () => ({
  useAuth: () => ({
    status: 'authenticated',
    user: {
      id: '33333333-3333-4333-8333-333333333333',
      email: 'sup@ops.local',
      fullName: 'Supervisor User',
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

const RMA_ID = '55555555-5555-4555-8555-555555555555';
const WH_ID = '11111111-1111-4111-8111-111111111111';
const ACCT_ID = '66666666-6666-4666-8666-666666666666';
const REV_ID = '77777777-7777-4777-8777-777777777777';

describe('WMS-REVERSE01: ReverseShipmentPanel UI', () => {
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it('books a reverse pickup, displays tracking timeline, and opens return label preview', async () => {
    let booked = false;
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input.toString();
      const method = init?.method ?? 'GET';

      if (url.endsWith(`/returns/${RMA_ID}/reverse-shipment`) && method === 'GET') {
        return jsonResponse({
          success: true,
          data: booked
            ? {
                id: REV_ID,
                reverseShipmentNumber: 'RSHP-20261201-ABC123',
                rmaId: RMA_ID,
                warehouseId: WH_ID,
                clientId: '22222222-2222-4222-8222-222222222222',
                orderId: null,
                carrierAccountId: ACCT_ID,
                providerCode: 'shiprocket',
                serviceCode: 'SR_SURFACE',
                executionMode: 'sandbox_fixture',
                carrierOrderRef: 'SR-RET-1',
                carrierShipmentRef: 'SR-RSHP-1',
                awbTrackingNumber: 'REV1234567890',
                bookingStatus: 'label_ready',
                pickupStatus: 'pickup_requested',
                warehouseArrivalStatus: 'not_arrived',
                gatePassId: null,
                pickupContactName: 'Priya Nair',
                pickupContactPhone: '+919876543210',
                pickupAddressLine1: '12 Indiranagar',
                pickupCity: 'Bengaluru',
                pickupState: 'KA',
                pickupPostalCode: '560038',
                pickupCountry: 'IN',
                packageCount: 1,
                weightKg: 1.5,
                lengthCm: null,
                widthCm: null,
                heightCm: null,
                scheduledPickupDate: null,
                labelFormat: 'svg',
                labelUrl: null,
                labelReprintCount: 0,
                quotedRate: 72,
                currency: 'INR',
                errorMessage: null,
                bookedAt: '2026-12-01T12:00:00.000Z',
                cancelledAt: null,
                cancelReason: null,
                lastSyncedAt: '2026-12-01T12:00:00.000Z',
                events: [
                  {
                    id: '88888888-8888-4888-8888-888888888888',
                    reverseShipmentId: REV_ID,
                    rmaId: RMA_ID,
                    warehouseId: WH_ID,
                    providerCode: 'shiprocket',
                    providerEventId: 'rev-book-1',
                    canonicalStatus: 'pickup_requested',
                    rawStatus: 'PICKUP_REQUESTED',
                    locationText: 'Bengaluru, KA',
                    description: 'Reverse pickup booked',
                    eventTimestamp: '2026-12-01T12:00:00.000Z',
                    source: 'booking',
                    createdAt: '2026-12-01T12:00:00.000Z',
                  },
                ],
              }
            : null,
        });
      }

      if (url.includes('/carriers/accounts') && method === 'GET') {
        return jsonResponse({
          success: true,
          data: {
            items: [
              {
                id: ACCT_ID,
                warehouseId: WH_ID,
                connectorId: null,
                providerCode: 'shiprocket',
                accountName: 'Shiprocket Sandbox',
                accountCode: 'SR-SBX',
                environment: 'sandbox',
                maskedHint: null,
                defaultServiceCode: 'SR_SURFACE',
                supportedServices: [],
                isActive: true,
                version: 1,
                createdAt: '2026-12-01T09:00:00.000Z',
                updatedAt: '2026-12-01T09:00:00.000Z',
              },
            ],
          },
        });
      }

      if (url.endsWith(`/returns/${RMA_ID}/reverse-pickup`) && method === 'POST') {
        booked = true;
        return jsonResponse({ success: true, data: { id: REV_ID } }, 201);
      }

      if (url.endsWith(`/reverse-shipments/${REV_ID}/label`) && method === 'GET') {
        return jsonResponse({
          success: true,
          data: {
            format: 'svg',
            payload: '<svg><text>REV1234567890</text></svg>',
            awb: 'REV1234567890',
            reprintCount: 1,
          },
        });
      }

      return jsonResponse({ success: true, data: {} });
    });

    vi.stubGlobal('fetch', fetchMock);

    render(
      <MemoryRouter>
        <ToastProvider>
          <ReverseShipmentPanel
            rmaId={RMA_ID}
            warehouseId={WH_ID}
            rmaStatus="expected"
            onRmaUpdated={vi.fn()}
          />
        </ToastProvider>
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(screen.getByText('No reverse pickup booked')).toBeTruthy();
    });

    fireEvent.click(screen.getByRole('button', { name: 'Book Reverse Pickup' }));

    fireEvent.change(screen.getByLabelText(/Pickup Contact Name/), { target: { value: 'Priya Nair' } });
    fireEvent.change(screen.getByLabelText(/Pickup Address/), { target: { value: '12 Indiranagar' } });
    fireEvent.change(screen.getByLabelText(/^City/), { target: { value: 'Bengaluru' } });
    fireEvent.change(screen.getByLabelText(/^State/), { target: { value: 'KA' } });
    fireEvent.change(screen.getByLabelText(/Postal Code/), { target: { value: '560038' } });

    fireEvent.click(screen.getByRole('button', { name: 'Confirm Reverse Pickup' }));

    await waitFor(() => {
      expect(screen.getByText('REV1234567890')).toBeTruthy();
      expect(screen.getByText('PICKUP_REQUESTED')).toBeTruthy();
    });

    fireEvent.click(screen.getByRole('button', { name: 'Return Label' }));
    await waitFor(() => {
      expect(screen.getByText('Download Return Label')).toBeTruthy();
    });
  });
});
