// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { ToastProvider } from '@ops/ui';
import { IntegrationsWorkspacePage } from '../src/features/integrations/IntegrationsWorkspacePage.js';

let mockRoles: string[] = ['warehouse_admin'];

vi.mock('../src/app/AuthContext.js', () => ({
  useAuth: () => ({
    status: 'authenticated',
    user: {
      id: '33333333-3333-4333-8333-333333333333',
      email: 'admin@ops.local',
      fullName: 'Test Admin',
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

const pagination = { page: 1, pageSize: 25, totalItems: 1, totalPages: 1, hasNextPage: false, hasPreviousPage: false };

const sampleConnector = {
  id: '11111111-1111-4111-8111-111111111111',
  warehouseId: '22222222-2222-4222-8222-222222222222',
  clientId: null,
  connectorCode: 'ERP-01',
  name: 'ERP Webhook',
  connectorType: 'bidirectional',
  authMode: 'hmac_sha256',
  endpointUrl: 'https://erp.example.com/hook',
  subscribedEvents: ['order.dispatched'],
  status: 'active',
  configMetadata: {},
  version: 1,
  credentialHints: [{ credentialKind: 'signing_secret', keyVersion: 1, maskedHint: 'whs...1234', status: 'active' }],
  createdAt: '2026-11-27T10:00:00.000Z',
  updatedAt: '2026-11-27T10:00:00.000Z',
};

const sampleDlq = {
  id: '44444444-4444-4444-8444-444444444444',
  warehouseId: '22222222-2222-4222-8222-222222222222',
  clientId: null,
  connectorId: sampleConnector.id,
  eventType: 'order.dispatched',
  eventVersion: 1,
  aggregateType: 'shipment',
  aggregateId: '55555555-5555-4555-8555-555555555555',
  idempotencyKey: 'out-1',
  status: 'dead_letter',
  attemptCount: 5,
  maxAttempts: 5,
  nextAttemptAt: '2026-11-27T10:05:00.000Z',
  lastHttpStatus: 502,
  lastError: 'Target returned HTTP 502',
  correlationId: 'corr-1',
  deliveredAt: null,
  payloadPurgedAt: null,
  createdAt: '2026-11-27T10:00:00.000Z',
};

function setupFetchMock() {
  const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    if (url.includes('/api/v1/warehouses')) {
      return jsonResponse({ success: true, data: { items: [], pagination } });
    }
    if (url.includes('/api/v1/integrations/connectors') && (!init?.method || init.method === 'GET')) {
      return jsonResponse({ success: true, data: [sampleConnector], pagination });
    }
    if (url.includes('/api/v1/integrations/inbound-events')) {
      return jsonResponse({ success: true, data: [], pagination });
    }
    if (url.includes('/api/v1/integrations/outbox') && url.includes('status=dead_letter')) {
      return jsonResponse({ success: true, data: [sampleDlq], pagination });
    }
    if (url.includes('/api/v1/integrations/outbox') && (!init?.method || init.method === 'GET')) {
      return jsonResponse({ success: true, data: [sampleDlq], pagination });
    }
    if (url.includes('/replay')) {
      return jsonResponse({ success: true, data: { ...sampleDlq, status: 'pending', attemptCount: 0 } });
    }
    return jsonResponse({ success: true, data: {} });
  });
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

function renderPage() {
  return render(
    <ToastProvider>
      <MemoryRouter initialEntries={['/integrations']}>
        <Routes>
          <Route path="/integrations" element={<IntegrationsWorkspacePage />} />
        </Routes>
      </MemoryRouter>
    </ToastProvider>,
  );
}

describe('WH-15 IntegrationsWorkspacePage', () => {
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it('renders masked credentials and allows warehouse_admin to replay DLQ with confirmation', async () => {
    mockRoles = ['warehouse_admin'];
    const fetchMock = setupFetchMock();
    renderPage();

    expect(await screen.findByText('ERP-01')).toBeTruthy();
    expect(screen.getByText(/whs\.\.\.1234/)).toBeTruthy();
    expect(screen.getByRole('button', { name: /New Connector/i })).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: /Dead-Letter Queue/i }));
    expect(await screen.findByText(/Target returned HTTP 502/i)).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Replay' }));
    expect(await screen.findByText(/Replay Dead-Letter Event/i)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Confirm Replay' }));

    await vi.waitFor(() => {
      expect(fetchMock.mock.calls.some(([u]) => String(u).includes('/replay'))).toBe(true);
    });
  });

  it('hides manage/rotate/replay actions from warehouse_manager (read-only)', async () => {
    mockRoles = ['warehouse_manager'];
    setupFetchMock();
    renderPage();

    expect(await screen.findByText('ERP-01')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /New Connector/i })).toBeNull();
    expect(screen.queryByRole('button', { name: /Rotate Secret/i })).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: /Dead-Letter Queue/i }));
    expect(await screen.findByText(/Target returned HTTP 502/i)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Replay' })).toBeNull();
  });

  it('displays error with retry when API returns 503 SERVICE_UNAVAILABLE', async () => {
    mockRoles = ['warehouse_admin'];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        if (String(input).includes('/api/v1/warehouses')) {
          return jsonResponse({ success: true, data: { items: [], pagination } });
        }
        return jsonResponse(
          { success: false, error: { code: 'SERVICE_UNAVAILABLE', message: 'INTEGRATION_SECRET_KEY is not configured' } },
          503,
        );
      }),
    );
    renderPage();

    expect(await screen.findByText(/INTEGRATION_SECRET_KEY is not configured/i)).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Retry' })).toBeTruthy();
  });
});
