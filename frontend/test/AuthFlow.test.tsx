// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { WH01_READ_ROLES, WH02_READ_ROLES, type AuthUser } from '@ops/contracts';
import { ToastProvider } from '@ops/ui';
import { AuthProvider } from '../src/app/AuthContext.js';
import { ProtectedRoute } from '../src/app/ProtectedRoute.js';
import { LoginPage } from '../src/features/auth/LoginPage.js';
import { WarehousesListPage } from '../src/features/warehouses/WarehousesListPage.js';
import { ClientsListPage } from '../src/features/clients/ClientsListPage.js';
import { apiFetch, setCsrfToken } from '../src/services/apiClient.js';

function jsonResponse(body: unknown, status = 200) {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
  };
}

function emptyPageData() {
  return {
    success: true,
    data: {
      items: [],
      pagination: {
        page: 1,
        pageSize: 25,
        totalItems: 0,
        totalPages: 1,
        hasNextPage: false,
        hasPreviousPage: false,
      },
    },
  };
}

function renderTestApp(initialEntries: string[]) {
  return render(
    <ToastProvider>
      <AuthProvider>
        <MemoryRouter initialEntries={initialEntries}>
          <Routes>
            <Route path="/login" element={<LoginPage />} />
            <Route
              path="/warehouses"
              element={
                <ProtectedRoute allowedRoles={WH01_READ_ROLES}>
                  <WarehousesListPage />
                </ProtectedRoute>
              }
            />
            <Route
              path="/clients"
              element={
                <ProtectedRoute allowedRoles={WH02_READ_ROLES}>
                  <ClientsListPage />
                </ProtectedRoute>
              }
            />
          </Routes>
        </MemoryRouter>
      </AuthProvider>
    </ToastProvider>,
  );
}

describe('AuthFlow', () => {
  afterEach(() => {
    cleanup();
    setCsrfToken(null);
    vi.unstubAllGlobals();
    localStorage.clear();
    sessionStorage.clear();
  });

  it('redirects unauthenticated users to /login, logs in, stores CSRF in memory only, and returns to intended route', async () => {
    const adminUser: AuthUser = {
      id: '11111111-1111-4111-8111-111111111111',
      email: 'admin@ops.local',
      fullName: 'Platform Admin',
      roles: ['warehouse_admin'],
      hasGlobalWarehouseAccess: true,
      warehouseIds: [],
    };

    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.endsWith('/api/v1/auth/me')) {
        return jsonResponse({ success: false, error: { code: 'UNAUTHORIZED', message: 'No session' } }, 401);
      }
      if (url.endsWith('/api/v1/auth/login')) {
        return jsonResponse({
          success: true,
          data: {
            user: adminUser,
            csrfToken: 'csrf-secret-123',
            expiresAt: '2026-11-26T00:00:00.000Z',
          },
        });
      }
      if (url.includes('/api/v1/warehouses')) {
        expect(init?.credentials).toBe('include');
        return jsonResponse(emptyPageData());
      }
      return jsonResponse({ success: true, data: {} });
    });
    vi.stubGlobal('fetch', fetchMock);

    renderTestApp(['/warehouses']);

    await waitFor(() => {
      expect(screen.getByRole('heading', { name: 'Sign in to Warehouse Kinetics' })).toBeTruthy();
    });

    fireEvent.change(screen.getByLabelText(/Email address/i), {
      target: { value: 'admin@ops.local' },
    });
    fireEvent.change(screen.getByLabelText(/^Password/i), {
      target: { value: 'Admin123!' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Sign in' }));

    await waitFor(() => {
      expect(screen.getByRole('heading', { name: 'Warehouses' })).toBeTruthy();
      expect(screen.getByText('Platform Admin')).toBeTruthy();
      expect(screen.getByText('Scope: Global')).toBeTruthy();
    });

    // Session & CSRF tokens must never be persisted to browser storage (AppShell only stores recent routes)
    expect(localStorage.length).toBe(0);
    expect(JSON.stringify(Object.entries(sessionStorage))).not.toMatch(/csrf-token-123|token|secret/i);

    // Mutating request after login must attach x-csrf-token
    fetchMock.mockClear();
    await apiFetch('/api/v1/warehouses', { method: 'POST', body: JSON.stringify({}) });
    const postInit = fetchMock.mock.calls[0]?.[1];
    const headers = new Headers(postInit?.headers);
    expect(headers.get('x-csrf-token')).toBe('csrf-secret-123');
    expect(postInit?.credentials).toBe('include');
  });

  it('restores session on mount, signs out with CSRF, and redirects to /login', async () => {
    const scopedUser: AuthUser = {
      id: '22222222-2222-4222-8222-222222222222',
      email: 'mgr@ops.local',
      fullName: 'Scoped Manager',
      roles: ['warehouse_manager'],
      hasGlobalWarehouseAccess: false,
      warehouseIds: ['33333333-3333-4333-8333-333333333333'],
    };

    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.endsWith('/api/v1/auth/me')) {
        return jsonResponse({
          success: true,
          data: {
            user: scopedUser,
            csrfToken: 'csrf-restored-456',
            expiresAt: '2026-11-26T00:00:00.000Z',
          },
        });
      }
      if (url.endsWith('/api/v1/auth/logout')) {
        const headers = new Headers(init?.headers);
        expect(headers.get('x-csrf-token')).toBe('csrf-restored-456');
        return jsonResponse({ success: true, data: { loggedOut: true } });
      }
      if (url.includes('/api/v1/warehouses')) {
        return jsonResponse(emptyPageData());
      }
      return jsonResponse({ success: true, data: {} });
    });
    vi.stubGlobal('fetch', fetchMock);

    renderTestApp(['/warehouses']);

    await waitFor(() => {
      expect(screen.getByText('Scoped Manager')).toBeTruthy();
      expect(screen.getByText('Scope: 1 warehouse')).toBeTruthy();
    });

    fireEvent.click(screen.getByRole('button', { name: 'Sign out' }));

    await waitFor(() => {
      expect(screen.getByRole('heading', { name: 'Sign in to Warehouse Kinetics' })).toBeTruthy();
    });
  });

  it('hides unauthorized navigation and write actions based on role', async () => {
    const viewerUser: AuthUser = {
      id: '44444444-4444-4444-8444-444444444444',
      email: 'viewer@ops.local',
      fullName: 'Read-Only Viewer',
      roles: ['viewer'],
      hasGlobalWarehouseAccess: true,
      warehouseIds: [],
    };

    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.endsWith('/api/v1/auth/me')) {
        return jsonResponse({
          success: true,
          data: {
            user: viewerUser,
            csrfToken: 'csrf-view-789',
            expiresAt: '2026-11-26T00:00:00.000Z',
          },
        });
      }
      if (url.includes('/api/v1/clients')) {
        return jsonResponse(emptyPageData());
      }
      return jsonResponse({ success: true, data: {} });
    });
    vi.stubGlobal('fetch', fetchMock);

    renderTestApp(['/clients']);

    await waitFor(() => {
      expect(screen.getByRole('heading', { name: 'Clients & Contracts' })).toBeTruthy();
      expect(screen.getByText('Read-Only Viewer')).toBeTruthy();
    });

    // Viewer has read access to both modules, but no WH-02 write access
    expect(screen.getByRole('link', { name: /Warehouses/i })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Create Client' })).toBeNull();
  });

  it('hides WH-01 navigation for finance_manager and shows Access denied on /warehouses', async () => {
    const financeUser: AuthUser = {
      id: '55555555-5555-4555-8555-555555555555',
      email: 'finance@ops.local',
      fullName: 'Finance Lead',
      roles: ['finance_manager'],
      hasGlobalWarehouseAccess: false,
      warehouseIds: [],
    };

    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.endsWith('/api/v1/auth/me')) {
        return jsonResponse({
          success: true,
          data: {
            user: financeUser,
            csrfToken: 'csrf-fin-789',
            expiresAt: '2026-11-26T00:00:00.000Z',
          },
        });
      }
      if (url.includes('/api/v1/clients')) {
        return jsonResponse(emptyPageData());
      }
      return jsonResponse({ success: true, data: {} });
    });
    vi.stubGlobal('fetch', fetchMock);

    renderTestApp(['/clients']);

    await waitFor(() => {
      expect(screen.getByRole('heading', { name: 'Clients & Contracts' })).toBeTruthy();
      expect(screen.getByText('Finance Lead')).toBeTruthy();
    });

    expect(screen.queryByText('Warehouse & Location Management')).toBeNull();
    expect(screen.getByRole('button', { name: 'Create Client' })).toBeTruthy();

    cleanup();
    renderTestApp(['/warehouses']);

    await waitFor(() => {
      expect(screen.getByText('Access denied')).toBeTruthy();
    });
  });
});
