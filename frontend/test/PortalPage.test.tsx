// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { ToastProvider } from '@ops/ui';
import { ClientPortalPage } from '../src/features/portal/ClientPortalPage.js';

let mockRoles: string[] = ['client_user'];
const mockUserId = '11111111-1111-4111-8111-111111111111';
const CLIENT_ID = '22222222-2222-4222-8222-222222222222';
const WH_ID = '33333333-3333-4333-8333-333333333333';

vi.mock('../src/app/AuthContext.js', () => ({
  useAuth: () => ({
    status: 'authenticated',
    user: {
      id: mockUserId,
      email: 'client@acme.local',
      fullName: 'Acme Portal User',
      roles: mockRoles,
      hasGlobalWarehouseAccess: false,
      warehouseIds: [],
      clientIds: [CLIENT_ID],
    },
    errorMessage: null,
    login: vi.fn(),
    logout: vi.fn(),
    refreshSession: vi.fn(),
    hasAnyRole: (allowed: readonly string[]) => mockRoles.some((r) => allowed.includes(r)),
    canAccessWarehouse: () => false,
  }),
}));

function jsonResponse(body: unknown, status = 200) {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => ({
      success: true,
      data: body,
      meta: { requestId: 'req-portal', timestamp: new Date().toISOString() },
    }),
  };
}

const mockAccount = {
  user: { id: mockUserId, email: 'client@acme.local', fullName: 'Acme Portal User', roles: ['client_user'] },
  clients: [
    {
      id: CLIENT_ID,
      code: 'ACME-01',
      legalName: 'Acme Corp',
      displayName: 'Acme Corp',
      status: 'active',
      billingEmail: 'billing@acme.local',
      billingAddress: '100 Main St',
      currency: 'INR',
      clientRole: 'member',
    },
  ],
  allocatedWarehouses: [
    {
      warehouseId: WH_ID,
      warehouseCode: 'WH-MUM',
      warehouseName: 'Mumbai Hub',
      city: 'Mumbai',
      country: 'IN',
      ownershipRule: 'shared_allowed',
      isActive: true,
    },
  ],
  unreadNotificationsCount: 1,
};

const mockDashboard = {
  clientId: CLIENT_ID,
  allocatedWarehousesCount: 1,
  activeSkusCount: 14,
  availableUnitsTotal: 1250,
  quarantinedUnitsTotal: 10,
  openOrdersCount: 4,
  inProgressReceivingCount: 2,
  dispatchedShipmentsCount: 18,
  openReturnsCount: 1,
  openDamageIncidentsCount: 0,
  finalizedStatementsCount: 3,
  unreadNotificationsCount: 1,
};

function installFetchMock() {
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo | URL) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url.includes('/api/v1/portal/account')) return jsonResponse(mockAccount);
      if (url.includes('/api/v1/portal/dashboard')) return jsonResponse(mockDashboard);
      if (url.includes('/api/v1/portal/contracts')) return jsonResponse({ items: [] });
      if (url.includes('/api/v1/portal/reports/summary')) {
        return jsonResponse({
          clientId: CLIENT_ID,
          fromDate: '2026-11-01',
          toDate: '2026-12-01',
          inboundOrdersCount: 3,
          receivedUnitsTotal: 500,
          outboundOrdersCount: 22,
          shippedOrdersCount: 18,
          returnsCount: 1,
          damageIncidentsCount: 0,
          billedTotalAmount: 15000,
        });
      }
      if (url.includes('/api/v1/portal/inventory')) {
        return jsonResponse({
          items: [
            {
              balanceId: 'bal-1',
              warehouseId: WH_ID,
              warehouseCode: 'WH-MUM',
              warehouseName: 'Mumbai Hub',
              clientId: CLIENT_ID,
              clientCode: 'ACME-01',
              productId: 'prod-1',
              skuCode: 'ACME-SKU-100',
              productName: 'Acme Premium Widget',
              baseUom: 'unit',
              locationCode: 'A01-B01',
              stockState: 'available',
              batchNumber: null,
              serialNumber: null,
              expiryDate: null,
              onHandBaseQty: 1250,
              reservedBaseQty: 0,
              availableBaseQty: 1250,
            },
          ],
          pagination: { page: 1, pageSize: 20, totalItems: 1, totalPages: 1, hasNextPage: false, hasPreviousPage: false },
        });
      }
      if (url.includes('/api/v1/portal/products')) {
        return jsonResponse({ items: [], pagination: { page: 1, pageSize: 100, totalItems: 0, totalPages: 1, hasNextPage: false, hasPreviousPage: false } });
      }
      if (url.includes('/api/v1/portal/notifications')) {
        return jsonResponse({
          items: [
            {
              id: 'notif-1',
              clientId: CLIENT_ID,
              userId: null,
              category: 'order',
              severity: 'info',
              title: 'Order ORD-101 Submitted',
              message: 'Order submitted via portal.',
              entityType: 'outbound_order',
              entityId: null,
              isRead: false,
              readAt: null,
              createdAt: new Date().toISOString(),
            },
          ],
          pagination: { page: 1, pageSize: 50, totalItems: 1, totalPages: 1, hasNextPage: false, hasPreviousPage: false },
        });
      }
      if (url.includes('/api/v1/portal/memberships')) return jsonResponse({ items: [] });
      if (url.includes('/api/v1/portal/billing/statements')) {
        return jsonResponse({
          items: [
            {
              id: 'stmt-1',
              statementNumber: 'STMT-2026-001',
              warehouseId: WH_ID,
              warehouseCode: 'WH-MUM',
              clientId: CLIENT_ID,
              periodStart: '2026-11-01T00:00:00Z',
              periodEnd: '2026-11-30T23:59:59Z',
              currency: 'INR',
              chargesSubtotal: 1000,
              minimumBillingTopup: 0,
              taxAmount: 180,
              totalAmount: 1180,
              status: 'finalized',
              finalizedAt: '2026-11-30T23:59:59Z',
              createdAt: '2026-11-30T23:59:59Z',
            },
          ],
          pagination: { page: 1, pageSize: 20, totalItems: 1, totalPages: 1, hasNextPage: false, hasPreviousPage: false },
        });
      }
      return jsonResponse({ items: [], pagination: { page: 1, pageSize: 20, totalItems: 0, totalPages: 1, hasNextPage: false, hasPreviousPage: false } });
    }),
  );
}

function renderPortal() {
  return render(
    <ToastProvider>
      <MemoryRouter initialEntries={['/portal']}>
        <Routes>
          <Route path="/portal" element={<ClientPortalPage />} />
        </Routes>
      </MemoryRouter>
    </ToastProvider>,
  );
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  mockRoles = ['client_user'];
});

describe('ClientPortalPage UI Integration Tests', () => {
  it('1. Renders Client Self-Service Portal with KPI cards and 30-day summary', async () => {
    installFetchMock();
    renderPortal();

    await waitFor(() => {
      expect(screen.getByText('Client Self-Service Portal')).toBeDefined();
      expect(screen.getByText('1,250')).toBeDefined();
      expect(screen.getByText('30-Day Operational Summary')).toBeDefined();
    });
  });

  it('2. Switches to Inventory & Stock tab and displays client SKU balances', async () => {
    installFetchMock();
    renderPortal();

    await waitFor(() => {
      expect(screen.getByText('Inventory & Stock')).toBeDefined();
    });

    fireEvent.click(screen.getByText('Inventory & Stock'));

    await waitFor(() => {
      expect(screen.getByText('ACME-SKU-100')).toBeDefined();
      expect(screen.getByText('Acme Premium Widget')).toBeDefined();
    });
  });

  it('3. Role gating: client_user sees New Order button but NOT Portal User Memberships Admin', async () => {
    mockRoles = ['client_user'];
    installFetchMock();
    renderPortal();

    await waitFor(() => {
      expect(screen.getByText('New Order')).toBeDefined();
    });

    fireEvent.click(screen.getByText('Notifications & Account'));

    await waitFor(() => {
      expect(screen.getByText('Order ORD-101 Submitted')).toBeDefined();
      expect(screen.queryByText('Portal User Memberships (Admin)')).toBeNull();
    });
  });

  it('4. Role gating: warehouse_admin sees Portal User Memberships Admin section', async () => {
    mockRoles = ['warehouse_admin'];
    installFetchMock();
    renderPortal();

    await waitFor(() => {
      expect(screen.getByText('Notifications & Account')).toBeDefined();
    });

    fireEvent.click(screen.getByText('Notifications & Account'));

    await waitFor(() => {
      expect(screen.getByText('Portal User Memberships (Admin)')).toBeDefined();
    });
  });

  it('5. Renders Submit ASN button and opens Submit Inbound ASN drawer', async () => {
    mockRoles = ['client_user'];
    installFetchMock();
    renderPortal();

    await waitFor(() => {
      expect(screen.getByText('Submit ASN')).toBeDefined();
    });

    fireEvent.click(screen.getByText('Submit ASN'));

    await waitFor(() => {
      expect(screen.getByText('Submit Inbound ASN')).toBeDefined();
      expect(screen.getByLabelText(/Reference Number/i)).toBeDefined();
    });
  });

  it('6. Renders Create Return button and opens Create Return Authorization (RMA) drawer', async () => {
    mockRoles = ['client_user'];
    installFetchMock();
    renderPortal();

    await waitFor(() => {
      expect(screen.getByText('Create Return')).toBeDefined();
    });

    fireEvent.click(screen.getByText('Create Return'));

    await waitFor(() => {
      expect(screen.getByText('Create Return Authorization (RMA)')).toBeDefined();
      expect(screen.getByLabelText(/Return Reason/i)).toBeDefined();
    });
  });

  it('7. Switches to Billing & Documents tab and renders finalized statement with PDF download button', async () => {
    mockRoles = ['client_user'];
    installFetchMock();
    renderPortal();

    await waitFor(() => {
      expect(screen.getByText('Billing & Documents')).toBeDefined();
    });

    fireEvent.click(screen.getByText('Billing & Documents'));

    await waitFor(() => {
      expect(screen.getByText('STMT-2026-001')).toBeDefined();
      expect(screen.getByText('INR 1180.00')).toBeDefined();
      expect(screen.getAllByText('PDF').length).toBeGreaterThanOrEqual(2);
    });
  });

  it('8. Switches to Integrations & API tab and opens Create Integration drawer', async () => {
    mockRoles = ['client_user'];
    installFetchMock();
    renderPortal();

    await waitFor(() => {
      expect(screen.getByText('Integrations & API')).toBeDefined();
    });

    fireEvent.click(screen.getByText('Integrations & API'));

    await waitFor(() => {
      expect(screen.getByText('API Keys & Webhook Connectors')).toBeDefined();
      expect(screen.getByText('New Integration')).toBeDefined();
    });

    fireEvent.click(screen.getByText('New Integration'));

    await waitFor(() => {
      expect(screen.getByText('Create API Key / Webhook Integration')).toBeDefined();
    });
  });
});
