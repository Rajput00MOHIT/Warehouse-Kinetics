// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { ToastProvider } from '@ops/ui';
import { CarrierBookingPanel } from '../src/features/dispatch/CarrierBookingPanel.js';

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

const SHIPMENT_ID = '55555555-5555-4555-8555-555555555555';
const ACCOUNT_ID = '66666666-6666-4666-8666-666666666666';
const BOOKING_ID = '77777777-7777-4777-8777-777777777777';

describe('WMS-CARRIER01: CarrierBookingPanel UI', () => {
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it('quotes rates, books a carrier shipment, and displays tracking timeline & label preview', async () => {
    let booked = false;
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input.toString();
      const method = init?.method ?? 'GET';

      if (url.endsWith(`/shipments/${SHIPMENT_ID}/booking`) && method === 'GET') {
        return jsonResponse({
          success: true,
          data: booked
            ? {
                id: BOOKING_ID,
                shipmentId: SHIPMENT_ID,
                warehouseId: '11111111-1111-4111-8111-111111111111',
                clientId: '22222222-2222-4222-8222-222222222222',
                carrierAccountId: ACCOUNT_ID,
                providerCode: 'shiprocket',
                serviceCode: 'surface_std',
                executionMode: 'sandbox_fixture',
                carrierOrderRef: 'SR-ORD-1',
                carrierShipmentRef: 'SR-SHP-1',
                awbTrackingNumber: 'SR-AWB-998877',
                bookingStatus: 'label_ready',
                carrierTrackingStatus: 'shipment_created',
                labelUrl: null,
                labelFormat: 'svg',
                quotedRate: 95,
                currency: 'INR',
                errorMessage: null,
                bookedAt: '2026-12-01T10:00:00.000Z',
                cancelledAt: null,
                lastSyncedAt: '2026-12-01T10:00:00.000Z',
                events: [
                  {
                    id: '88888888-8888-4888-8888-888888888888',
                    bookingId: BOOKING_ID,
                    shipmentId: SHIPMENT_ID,
                    warehouseId: '11111111-1111-4111-8111-111111111111',
                    providerCode: 'shiprocket',
                    providerEventId: 'booking-1',
                    canonicalStatus: 'shipment_created',
                    rawStatus: 'AWB_ASSIGNED',
                    locationText: 'Origin WH',
                    description: 'Sandbox booking created',
                    eventTimestamp: '2026-12-01T10:00:00.000Z',
                    source: 'booking',
                    createdAt: '2026-12-01T10:00:00.000Z',
                  },
                ],
              }
            : null,
        });
      }

      if (url.endsWith('/carriers/accounts') && method === 'GET') {
        return jsonResponse({
          success: true,
          data: {
            items: [
              {
                id: ACCOUNT_ID,
                warehouseId: '11111111-1111-4111-8111-111111111111',
                connectorId: null,
                providerCode: 'shiprocket',
                accountName: 'Shiprocket Sandbox',
                accountCode: 'SR-SBX',
                environment: 'sandbox',
                maskedHint: '••••1234',
                defaultServiceCode: 'surface_std',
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

      if (url.includes(`/shipments/${SHIPMENT_ID}/rates`) && method === 'GET') {
        return jsonResponse({
          success: true,
          data: {
            items: [
              {
                providerCode: 'shiprocket',
                serviceCode: 'surface_std',
                serviceName: 'Shiprocket Surface Standard',
                estimatedDays: 4,
                quotedRate: 95,
                currency: 'INR',
                mode: 'sandbox_fixture',
              },
            ],
          },
        });
      }

      if (url.endsWith(`/shipments/${SHIPMENT_ID}/book`) && method === 'POST') {
        booked = true;
        return jsonResponse({ success: true, data: { id: BOOKING_ID } }, 201);
      }

      if (url.endsWith(`/bookings/${BOOKING_ID}/label`) && method === 'GET') {
        return jsonResponse({
          success: true,
          data: {
            format: 'svg',
            payload: '<svg><text>SR-AWB-998877</text></svg>',
            awb: 'SR-AWB-998877',
          },
        });
      }

      return jsonResponse({ success: true, data: {} });
    });

    vi.stubGlobal('fetch', fetchMock);

    render(
      <MemoryRouter>
        <ToastProvider>
          <CarrierBookingPanel
            shipmentId={SHIPMENT_ID}
            shipmentStatus="staged"
            onShipmentUpdated={vi.fn()}
          />
        </ToastProvider>
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(screen.getByText('No carrier booking yet')).toBeTruthy();
    });

    fireEvent.click(screen.getByRole('button', { name: 'Book Carrier Shipment' }));

    await waitFor(() => {
      expect(screen.getByText(/Shiprocket Surface Standard/)).toBeTruthy();
    });

    fireEvent.click(screen.getByRole('button', { name: 'Confirm Carrier Booking' }));

    await waitFor(() => {
      expect(screen.getByText('SR-AWB-998877')).toBeTruthy();
      expect(screen.getByText('AWB_ASSIGNED')).toBeTruthy();
    });

    fireEvent.click(screen.getByRole('button', { name: 'Shipping Label' }));
    await waitFor(() => {
      expect(screen.getByText('Download SVG Label')).toBeTruthy();
    });
  });
});
