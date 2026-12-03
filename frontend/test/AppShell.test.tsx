// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { WH01_READ_ROLES, WH02_READ_ROLES } from '@ops/contracts';
import { AppShell } from '../src/layouts/AppShell.js';
import { DashboardPage } from '../src/features/dashboard/DashboardPage.js';

vi.mock('../src/app/AuthContext.js', () => ({
  useAuth: () => ({
    status: 'authenticated',
    user: {
      id: '00000000-0000-4000-8000-000000000001',
      email: 'admin@ops.local',
      fullName: 'Platform Admin',
      roles: ['warehouse_admin'],
      hasGlobalWarehouseAccess: true,
      warehouseIds: [],
    },
    errorMessage: null,
    login: vi.fn(),
    logout: vi.fn(),
    refreshSession: vi.fn(),
    hasAnyRole: (allowed: readonly string[]) =>
      allowed.some((r) => (WH01_READ_ROLES as readonly string[]).includes(r) || (WH02_READ_ROLES as readonly string[]).includes(r)),
    canAccessWarehouse: () => true,
  }),
}));

describe('AppShell', () => {
  it('renders clean operational navigation without foundation clutter', () => {
    render(
      <MemoryRouter>
        <AppShell
          title="Warehouses"
          workspaceContext="Warehouse & Location Management"
          warehouseContext="WH-BLR-01"
          breadcrumbs={[{ label: 'Operations' }, { label: 'Warehouses' }]}
        >
          <div>Content Area</div>
        </AppShell>
      </MemoryRouter>,
    );

    expect(screen.getByRole('heading', { name: 'Warehouses' })).toBeTruthy();
    expect(screen.getAllByText('Warehouse & Location Management').length).toBeGreaterThanOrEqual(1);
    expect(screen.getByText('Client & Contract Management')).toBeTruthy();
    expect(screen.getByText('Warehouse: WH-BLR-01')).toBeTruthy();
    expect(screen.getByText('Platform Admin')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Sign out' })).toBeTruthy();
    expect(screen.getByText('Content Area')).toBeTruthy();

    // Foundation tools and fake static labels must not appear in operational shell
    expect(screen.queryByText('Foundation Overview')).toBeNull();
    expect(screen.queryByText('Design System')).toBeNull();
    expect(screen.queryByText('API Health & Contracts')).toBeNull();
    expect(screen.queryByText('Workspace Architect')).toBeNull();
    expect(screen.queryByText('Phase 0: Foundation')).toBeNull();
  });

  it('renders Operations Dashboard grouped module cards for authorized roles', () => {
    render(
      <MemoryRouter>
        <DashboardPage />
      </MemoryRouter>,
    );
    expect(screen.getByRole('heading', { name: 'Operations Dashboard' })).toBeTruthy();
    expect(screen.getAllByText('Master Data & Setup').length).toBeGreaterThanOrEqual(2);
    expect(screen.getAllByText('Warehouse & Location Management').length).toBeGreaterThanOrEqual(1);
    expect(screen.getAllByText('Client & Contract Management').length).toBeGreaterThanOrEqual(1);
  });
});
