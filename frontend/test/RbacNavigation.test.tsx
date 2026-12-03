// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import type { Role } from '@ops/contracts';
import { AppShell } from '../src/layouts/AppShell.js';
import { ProtectedRoute } from '../src/app/ProtectedRoute.js';
import {
  DEV_TOOL_ROLES,
  WH01_NAV_ROLES,
  WH06_NAV_ROLES,
  WH07_NAV_ROLES,
  WH08_NAV_ROLES,
  WH09_NAV_ROLES,
  resolveDefaultLandingPath,
} from '@ops/contracts';

let currentRoles: Role[] = ['warehouse_admin'];

vi.mock('../src/app/AuthContext.js', () => ({
  useAuth: () => ({
    status: 'authenticated',
    user: {
      id: '00000000-0000-4000-8000-000000000001',
      email: 'test@ops.local',
      fullName: 'Role Test User',
      roles: currentRoles,
      hasGlobalWarehouseAccess: true,
      warehouseIds: [],
    },
    errorMessage: null,
    login: vi.fn(),
    logout: vi.fn(),
    refreshSession: vi.fn(),
    hasAnyRole: (allowed: readonly Role[]) => currentRoles.some((r) => allowed.includes(r)),
    canAccessWarehouse: () => true,
  }),
}));

function renderShellWithRole(role: Role) {
  currentRoles = [role];
  return render(
    <MemoryRouter>
      <AppShell title="Workspace" breadcrumbs={[{ label: 'Operations' }]}>
        <div>Body</div>
      </AppShell>
    </MemoryRouter>,
  );
}

describe('RBAC-01 Navigation & Route Guards', () => {
  afterEach(() => {
    cleanup();
  });

  it('shows Putaway, Movements, Picking, Packing, and Dispatch to picking_operator (hides Warehouses, Clients, Products, Inbound, Inventory, Orders)', () => {
    renderShellWithRole('picking_operator');
    expect(screen.getByText('Putaway & Storage')).toBeTruthy();
    expect(screen.getByText('Movements & Replenishment')).toBeTruthy();
    expect(screen.getByText('Picking Execution')).toBeTruthy();
    expect(screen.getByText('Packing & Cartonization')).toBeTruthy();
    expect(screen.getByText('Dispatch & Shipping')).toBeTruthy();
    expect(screen.queryByText('Warehouse & Location Management')).toBeNull();
    expect(screen.queryByText('Client & Contract Management')).toBeNull();
    expect(screen.queryByText('Product & Master Data')).toBeNull();
    expect(screen.queryByText('Inbound & Receiving')).toBeNull();
    expect(screen.queryByText('Inventory Control')).toBeNull();
    expect(screen.queryByText('Order & Fulfillment')).toBeNull();
  });

  it('shows only Inbound, Putaway, and Movements to receiving_operator', () => {
    renderShellWithRole('receiving_operator');
    expect(screen.getByText('Inbound & Receiving')).toBeTruthy();
    expect(screen.getByText('Putaway & Storage')).toBeTruthy();
    expect(screen.getByText('Movements & Replenishment')).toBeTruthy();
    expect(screen.queryByText('Warehouse & Location Management')).toBeNull();
    expect(screen.queryByText('Inventory Control')).toBeNull();
    expect(screen.queryByText('Order & Fulfillment')).toBeNull();
    expect(screen.queryByText('Packing & Cartonization')).toBeNull();
    expect(screen.queryByText('Dispatch & Shipping')).toBeNull();
  });

  it('shows Clients, Inventory, and Order & Fulfillment to finance_manager (hides Movements)', () => {
    renderShellWithRole('finance_manager');
    expect(screen.getByText('Client & Contract Management')).toBeTruthy();
    expect(screen.getByText('Inventory Control')).toBeTruthy();
    expect(screen.getByText('Order & Fulfillment')).toBeTruthy();
    expect(screen.queryByText('Warehouse & Location Management')).toBeNull();
    expect(screen.queryByText('Inbound & Receiving')).toBeNull();
    expect(screen.queryByText('Putaway & Storage')).toBeNull();
    expect(screen.queryByText('Movements & Replenishment')).toBeNull();
  });

  it('shows Products, Inbound, Putaway, Inventory, and Order & Fulfillment to inventory_controller (hides Warehouses & Clients)', () => {
    renderShellWithRole('inventory_controller');
    expect(screen.getByText('Product & Master Data')).toBeTruthy();
    expect(screen.getByText('Inbound & Receiving')).toBeTruthy();
    expect(screen.getByText('Putaway & Storage')).toBeTruthy();
    expect(screen.getByText('Inventory Control')).toBeTruthy();
    expect(screen.getByText('Order & Fulfillment')).toBeTruthy();
    expect(screen.queryByText('Warehouse & Location Management')).toBeNull();
    expect(screen.queryByText('Client & Contract Management')).toBeNull();
  });

  it('denies non-admin access to /dev tools and denies operator access to /warehouses & /inventory', () => {
    currentRoles = ['picking_operator'];
    const { rerender } = render(
      <MemoryRouter>
        <ProtectedRoute allowedRoles={DEV_TOOL_ROLES}>
          <div>Dev Tools</div>
        </ProtectedRoute>
      </MemoryRouter>,
    );
    expect(screen.getByText('Access denied')).toBeTruthy();

    rerender(
      <MemoryRouter>
        <ProtectedRoute allowedRoles={WH01_NAV_ROLES}>
          <div>Warehouses</div>
        </ProtectedRoute>
      </MemoryRouter>,
    );
    expect(screen.getByText('Access denied')).toBeTruthy();

    rerender(
      <MemoryRouter>
        <ProtectedRoute allowedRoles={WH06_NAV_ROLES}>
          <div>Inventory</div>
        </ProtectedRoute>
      </MemoryRouter>,
    );
    expect(screen.getByText('Access denied')).toBeTruthy();

    currentRoles = ['finance_manager'];
    rerender(
      <MemoryRouter>
        <ProtectedRoute allowedRoles={WH07_NAV_ROLES}>
          <div>Movements</div>
        </ProtectedRoute>
      </MemoryRouter>,
    );
    expect(screen.getByText('Access denied')).toBeTruthy();

    currentRoles = ['picking_operator'];
    rerender(
      <MemoryRouter>
        <ProtectedRoute allowedRoles={WH08_NAV_ROLES}>
          <div>Orders</div>
        </ProtectedRoute>
      </MemoryRouter>,
    );
    expect(screen.getByText('Access denied')).toBeTruthy();

    currentRoles = ['receiving_operator'];
    rerender(
      <MemoryRouter>
        <ProtectedRoute allowedRoles={WH09_NAV_ROLES}>
          <div>Picking</div>
        </ProtectedRoute>
      </MemoryRouter>,
    );
    expect(screen.getByText('Access denied')).toBeTruthy();
  });

  it('resolves authoritative default landing paths for all 9 canonical roles', () => {
    const checkRole = (role: Role) => (allowed: readonly Role[]) => allowed.includes(role);

    expect(resolveDefaultLandingPath(checkRole('warehouse_admin'))).toBe('/dashboard');
    expect(resolveDefaultLandingPath(checkRole('warehouse_owner'))).toBe('/dashboard');
    expect(resolveDefaultLandingPath(checkRole('warehouse_manager'))).toBe('/dashboard');
    expect(resolveDefaultLandingPath(checkRole('operations_supervisor'))).toBe('/dashboard');
    expect(resolveDefaultLandingPath(checkRole('viewer'))).toBe('/dashboard');
    expect(resolveDefaultLandingPath(checkRole('finance_manager'))).toBe('/dashboard');
    expect(resolveDefaultLandingPath(checkRole('inventory_controller'))).toBe('/dashboard');
    expect(resolveDefaultLandingPath(checkRole('receiving_operator'))).toBe('/dashboard');
    expect(resolveDefaultLandingPath(checkRole('picking_operator'))).toBe('/dashboard');
    expect(resolveDefaultLandingPath(checkRole('client_user'))).toBe('/portal');
  });
});
