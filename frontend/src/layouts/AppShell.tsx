import { useState, type ReactNode } from 'react';
import { NavLink, useNavigate } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowDownToLine,
  ArrowLeftRight,
  BarChart3,
  Boxes,
  Building2,
  ChevronLeft,
  ChevronRight,
  ClipboardList,
  Layers,
  LayoutGrid,
  LogOut,
  Menu,
  Package,
  PackageCheck,
  PackageOpen,
  Printer,
  Receipt,
  RotateCcw,
  Truck,
  User,
  Users,
  Warehouse,
  Webhook,
  Wrench,
} from 'lucide-react';
import {
  DAMAGE_NAV_ROLES,
  EQUIPMENT_NAV_ROLES,
  GATE_NAV_ROLES,
  LABEL_NAV_ROLES,
  LABOUR_NAV_ROLES,
  PORTAL_NAV_ROLES,
  USER_NAV_ROLES,
  WH01_NAV_ROLES,
  WH02_NAV_ROLES,
  WH03_NAV_ROLES,
  WH04_NAV_ROLES,
  WH05_NAV_ROLES,
  WH06_NAV_ROLES,
  WH07_NAV_ROLES,
  WH08_NAV_ROLES,
  WH09_NAV_ROLES,
  WH10_NAV_ROLES,
  WH11_NAV_ROLES,
  WH12_NAV_ROLES,
  WH13_NAV_ROLES,
  WH14_FIN_READ_ROLES,
  WH14_OP_READ_ROLES,
  WH15_READ_ROLES,
  type Role,
} from '@ops/contracts';
import { Breadcrumbs, Button, IconButton, StatusBadge, cn, type BreadcrumbItem } from '@ops/ui';
import { useAuth } from '../app/AuthContext.js';

interface AppShellProps {
  title: string;
  subtitle?: string;
  breadcrumbs: BreadcrumbItem[];
  workspaceContext?: string;
  warehouseContext?: string;
  headerActions?: ReactNode;
  children: ReactNode;
}

export interface OperationalNavItem {
  to: string;
  label: string;
  moduleCode: string;
  description: string;
  icon: typeof Warehouse;
  allowedRoles: readonly Role[];
}

export interface OperationalNavGroup {
  id: string;
  label: string;
  items: OperationalNavItem[];
}

export const OPERATIONAL_NAV_GROUPS: OperationalNavGroup[] = [
  {
    id: 'master-data',
    label: 'Master Data & Setup',
    items: [
      {
        to: '/warehouses',
        label: 'Warehouse & Location Management',
        moduleCode: 'WH-01',
        description: 'Configure warehouses, zones, aisles, racks, bins, and capacity rules.',
        icon: Warehouse,
        allowedRoles: WH01_NAV_ROLES,
      },
      {
        to: '/routing',
        label: 'Spatial & Pick-Path Routing',
        moduleCode: 'WH-ROUTE',
        description: 'Manage location coordinates, pathway graphs, and optimized pick routes.',
        icon: Warehouse,
        allowedRoles: WH01_NAV_ROLES,
      },
      {
        to: '/clients',
        label: 'Client & Contract Management',
        moduleCode: 'WH-02',
        description: 'Manage 3PL clients, warehouse allocations, and commercial contracts.',
        icon: Building2,
        allowedRoles: WH02_NAV_ROLES,
      },
      {
        to: '/products',
        label: 'Product & Master Data',
        moduleCode: 'WH-03',
        description: 'Maintain client SKUs, packaging UOMs, barcodes, and CSV imports.',
        icon: Package,
        allowedRoles: WH03_NAV_ROLES,
      },
      {
        to: '/users',
        label: 'Employee & Access Management',
        moduleCode: 'WH-USERS',
        description: 'Manage internal employees, canonical roles, warehouse scopes, and invitations.',
        icon: Users,
        allowedRoles: USER_NAV_ROLES,
      },
    ],
  },
  {
    id: 'inbound-inventory',
    label: 'Inbound & Inventory',
    items: [
      {
        to: '/gate',
        label: 'Gate & Yard Management',
        moduleCode: 'WH-GATE',
        description: 'Vehicle check-in, dock scheduling, live yard occupancy, and dwell-time monitoring.',
        icon: Truck,
        allowedRoles: GATE_NAV_ROLES,
      },
      {
        to: '/labour',
        label: 'Labour & Shift Management',
        moduleCode: 'WH-LABOUR',
        description: 'Workforce directory, shift scheduling, live attendance roster, and task productivity.',
        icon: Users,
        allowedRoles: LABOUR_NAV_ROLES,
      },
      {
        to: '/equipment',
        label: 'Equipment & Asset Management',
        moduleCode: 'WH-EQUIP',
        description: 'MHE registry, operator checkouts, pre-shift safety checklists, and maintenance logs.',
        icon: Wrench,
        allowedRoles: EQUIPMENT_NAV_ROLES,
      },
      {
        to: '/labels',
        label: 'Labels & Printing',
        moduleCode: 'WH-LABEL',
        description: 'Industrial barcode, QR-code, and ZPL II label generation, print previews, and audit reprinting.',
        icon: Printer,
        allowedRoles: LABEL_NAV_ROLES,
      },
      {
        to: '/inbound',
        label: 'Inbound & Receiving',
        moduleCode: 'WH-04',
        description: 'Receive inbound ASNs, record GRNs, and resolve receiving discrepancies.',
        icon: ArrowDownToLine,
        allowedRoles: WH04_NAV_ROLES,
      },
      {
        to: '/inbound-operations',
        label: 'Containers, Pallets & QC',
        moduleCode: 'WH-INBOUND-OPS',
        description: 'Container unloading, dock LPN/SSCC palletization, and inbound quality inspections.',
        icon: Boxes,
        allowedRoles: WH04_NAV_ROLES,
      },
      {
        to: '/putaway',
        label: 'Putaway & Storage',
        moduleCode: 'WH-05',
        description: 'Assign and execute multi-bin putaway tasks from receiving staging.',
        icon: Boxes,
        allowedRoles: WH05_NAV_ROLES,
      },
      {
        to: '/inventory',
        label: 'Inventory Control',
        moduleCode: 'WH-06',
        description: 'Inspect stock balances, immutable ledger entries, adjustments, and cycle counts.',
        icon: Layers,
        allowedRoles: WH06_NAV_ROLES,
      },
      {
        to: '/count-governance',
        label: 'Count Governance',
        moduleCode: 'WH-COUNT-GOV',
        description: 'ABC periodic count policies, perpetual triggers, wall-to-wall freezes, and dual-blind verification.',
        icon: Layers,
        allowedRoles: WH06_NAV_ROLES,
      },
      {
        to: '/order-promise',
        label: 'Order Promise',
        moduleCode: 'WH-ORDER-PROMISE',
        description: 'Customer shelf-life eligibility, delivery cutoff prioritization, and capacity-throttled release.',
        icon: Layers,
        allowedRoles: WH08_NAV_ROLES,
      },
      {
        to: '/movements',
        label: 'Movements & Replenishment',
        moduleCode: 'WH-07',
        description: 'Manage slotting rules, forward-pick replenishment, and bin transfers.',
        icon: ArrowLeftRight,
        allowedRoles: WH07_NAV_ROLES,
      },
      {
        to: '/slotting',
        label: 'Dynamic Slotting',
        moduleCode: 'WH-SLOT',
        description: 'Velocity-driven bin slotting analysis, compatibility checks, and re-slotting execution.',
        icon: Layers,
        allowedRoles: WH07_NAV_ROLES,
      },
      {
        to: '/replenishment',
        label: 'Replenishment',
        moduleCode: 'WH-REPLENISH',
        description: 'Intelligent forward-pick replenishment policies, wave readiness, and reserve-to-pick transfers.',
        icon: ArrowLeftRight,
        allowedRoles: WH07_NAV_ROLES,
      },
      {
        to: '/work',
        label: 'Work Orchestration',
        moduleCode: 'WH-WORK',
        description: 'Unified work queue, labor eligibility dispatch, dependency tracking, and operator execution.',
        icon: Layers,
        allowedRoles: WH07_NAV_ROLES,
      },
      {
        to: '/cross-docking',
        label: 'Cross-Docking',
        moduleCode: 'WH-CROSSDOCK',
        description: 'Opportunistic and planned inbound-to-outbound direct staging and allocation.',
        icon: ArrowLeftRight,
        allowedRoles: WH07_NAV_ROLES,
      },
      {
        to: '/capacity-environment',
        label: 'Capacity & Environment',
        moduleCode: 'WH-CAPACITY',
        description: 'Usable volume, weight, and unit utilization, compatibility rules, and environmental violations.',
        icon: Layers,
        allowedRoles: WH01_NAV_ROLES,
      },
      {
        to: '/returns',
        label: 'Returns & RMA',
        moduleCode: 'WH-12',
        description: 'Process customer returns, carrier RTOs, inspection grades, and dispositions.',
        icon: RotateCcw,
        allowedRoles: WH12_NAV_ROLES,
      },
      {
        to: '/supplier-returns',
        label: 'Supplier Returns',
        moduleCode: 'WH-SUPPLIER-RET',
        description: 'Manage vendor return authorizations, WH-06 ledger write-offs, and debit notes.',
        icon: RotateCcw,
        allowedRoles: WH12_NAV_ROLES,
      },
      {
        to: '/damage',
        label: 'Damage & Disposition',
        moduleCode: 'WH-DAMAGE',
        description: 'Damage incident intake, quarantine isolation, QA grading, non-self approvals, and ledger disposition.',
        icon: AlertTriangle,
        allowedRoles: DAMAGE_NAV_ROLES,
      },
    ],
  },
  {
    id: 'outbound',
    label: 'Outbound & Fulfillment',
    items: [
      {
        to: '/orders',
        label: 'Order & Fulfillment',
        moduleCode: 'WH-08',
        description: 'Create outbound orders, allocate inventory, and release to picking.',
        icon: ClipboardList,
        allowedRoles: WH08_NAV_ROLES,
      },
      {
        to: '/picking',
        label: 'Picking Execution',
        moduleCode: 'WH-09',
        description: 'Claim and confirm order pick tasks with lot/serial verification.',
        icon: PackageCheck,
        allowedRoles: WH09_NAV_ROLES,
      },
      {
        to: '/packing',
        label: 'Packing & Cartonization',
        moduleCode: 'WH-10',
        description: 'Pack picked items into LPN cartons, seal packages, and handle holds.',
        icon: PackageOpen,
        allowedRoles: WH10_NAV_ROLES,
      },
      {
        to: '/consolidation',
        label: 'Put-Wall & 3D Cartons',
        moduleCode: 'WH-CONSOL',
        description: 'Put-wall order consolidation, compartment scanning, and 3D volumetric cartonization.',
        icon: PackageOpen,
        allowedRoles: WH10_NAV_ROLES,
      },
      {
        to: '/dispatch',
        label: 'Dispatch & Shipping',
        moduleCode: 'WH-11',
        description: 'Stage sealed LPNs, verify loading scans, and confirm carrier dispatch.',
        icon: Truck,
        allowedRoles: WH11_NAV_ROLES,
      },
    ],
  },
  {
    id: 'finance-automation',
    label: 'Finance, Analytics & Automation',
    items: [
      {
        to: '/billing',
        label: 'Billing & Reconciliation',
        moduleCode: 'WH-13',
        description: 'Run 3PL billing, review rate holds, and finalize client statements.',
        icon: Receipt,
        allowedRoles: WH13_NAV_ROLES,
      },
      {
        to: '/reports',
        label: 'Reporting & Analytics',
        moduleCode: 'WH-14',
        description: 'Monitor throughput trends, inventory health, SLA, and CSV exports.',
        icon: BarChart3,
        allowedRoles: [...new Set([...WH14_OP_READ_ROLES, ...WH14_FIN_READ_ROLES])],
      },
      {
        to: '/integrations',
        label: 'Integrations & Automation',
        moduleCode: 'WH-15',
        description: 'Configure external connectors, rotate secrets, and replay DLQ events.',
        icon: Webhook,
        allowedRoles: WH15_READ_ROLES,
      },
    ],
  },
  {
    id: 'client-portal',
    label: 'Client Self-Service',
    items: [
      {
        to: '/portal',
        label: 'Client Portal',
        moduleCode: 'WH-PORTAL',
        description: 'Client-scoped inventory visibility, order submission, shipments, and billing statements.',
        icon: Building2,
        allowedRoles: PORTAL_NAV_ROLES,
      },
    ],
  },
];

function formatRoleLabel(role: Role): string {
  return role
    .split('_')
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(' ');
}

export function AppShell({
  title,
  subtitle,
  breadcrumbs,
  workspaceContext = 'Warehouse Operations',
  warehouseContext,
  headerActions,
  children,
}: AppShellProps) {
  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const { user, logout, hasAnyRole } = useAuth();
  const navigate = useNavigate();

  const visibleGroups = user
    ? OPERATIONAL_NAV_GROUPS.map((group) => ({
        ...group,
        items: group.items.filter((item) => hasAnyRole(item.allowedRoles)),
      })).filter((group) => group.items.length > 0)
    : [];

  const scopeLabel = user
    ? user.roles.includes('client_user') && (user.clientIds?.length ?? 0) > 0
      ? `Client Scope: ${user.clientIds?.length ?? 0} org${(user.clientIds?.length ?? 0) === 1 ? '' : 's'}`
      : user.hasGlobalWarehouseAccess
        ? 'Scope: Global'
        : user.warehouseIds.length > 0
          ? `Scope: ${user.warehouseIds.length} warehouse${user.warehouseIds.length === 1 ? '' : 's'}`
          : 'Scope: Unassigned'
    : null;

  async function handleSignOut() {
    await logout();
    navigate('/login', { replace: true });
  }

  return (
    <div className="app-shell">
      {mobileOpen ? (
        <div
          className="app-mobile-backdrop"
          aria-hidden="true"
          onClick={() => setMobileOpen(false)}
        />
      ) : null}
      <aside
        className={cn(
          'app-sidebar',
          collapsed && 'app-sidebar--collapsed',
          mobileOpen && 'app-sidebar--mobile-open',
        )}
        aria-label="Primary navigation"
      >
        <div className="app-sidebar-brand">
          {!collapsed ? (
            <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-2)' }}>
              <img
                src="/wk-logo.png"
                alt="Warehouse Kinetics"
                style={{ width: 26, height: 26, objectFit: 'contain', flexShrink: 0 }}
              />
              <span className="app-brand-title">Warehouse Kinetics</span>
            </div>
          ) : (
            <img
              src="/wk-logo.png"
              alt="Warehouse Kinetics"
              style={{ width: 24, height: 24, objectFit: 'contain', flexShrink: 0 }}
            />
          )}
          <IconButton
            label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            size="sm"
            onClick={() => setCollapsed((prev) => !prev)}
          >
            {collapsed ? <ChevronRight size={15} /> : <ChevronLeft size={15} />}
          </IconButton>
        </div>

        <nav className="app-nav">
          <NavLink
            to="/dashboard"
            onClick={() => setMobileOpen(false)}
            className={({ isActive }) =>
              cn('app-nav-link', isActive && 'app-nav-link--active')
            }
            title={collapsed ? 'Operations Dashboard' : undefined}
          >
            <LayoutGrid size={16} aria-hidden="true" />
            {!collapsed ? <span>Operations Dashboard</span> : null}
          </NavLink>
          {visibleGroups.map((group) => (
            <div key={group.id} className="app-nav-group">
              {!collapsed ? <div className="app-nav-section-label">{group.label}</div> : null}
              {group.items.map((item) => {
                const Icon = item.icon;
                return (
                  <NavLink
                    key={item.to}
                    to={item.to}
                    onClick={() => setMobileOpen(false)}
                    className={({ isActive }) =>
                      cn('app-nav-link', isActive && 'app-nav-link--active')
                    }
                    title={collapsed ? item.label : undefined}
                  >
                    <Icon size={16} aria-hidden="true" />
                    {!collapsed ? <span>{item.label}</span> : null}
                  </NavLink>
                );
              })}
            </div>
          ))}
        </nav>
      </aside>

      <div className="app-main-column">
        <header className="app-header">
          <div className="app-header-workspace">
            <IconButton
              label="Toggle navigation menu"
              size="sm"
              onClick={() => setMobileOpen((prev) => !prev)}
              className="mobile-menu-trigger"
            >
              <Menu size={16} />
            </IconButton>
            <span className="app-header-context">{workspaceContext}</span>
            {warehouseContext ? (
              <span className="app-header-scope">
                <StatusBadge tone="info" withDot={false}>
                  {`Warehouse: ${warehouseContext}`}
                </StatusBadge>
              </span>
            ) : scopeLabel ? (
              <span className="app-header-scope">
                <StatusBadge tone="neutral" withDot={false}>
                  {scopeLabel}
                </StatusBadge>
              </span>
            ) : null}
          </div>

          <div className="app-header-actions">
            {user ? (
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 'var(--space-2)',
                }}
              >
                <div className="app-user-pill" aria-label="Authenticated user">
                  <User size={14} aria-hidden="true" />
                  <span className="app-user-name">{user.fullName}</span>
                  {user.roles[0] ? (
                    <span className="app-user-role">
                      <StatusBadge tone="info" withDot={false}>
                        {formatRoleLabel(user.roles[0])}
                      </StatusBadge>
                    </span>
                  ) : null}
                </div>
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => void handleSignOut()}
                  aria-label="Sign out"
                >
                  <LogOut size={14} aria-hidden="true" />
                  <span className="app-signout-label">Sign out</span>
                </Button>
              </div>
            ) : (
              <div className="app-user-pill" aria-label="Session status">
                <User size={14} aria-hidden="true" />
                <span>Not signed in</span>
              </div>
            )}
          </div>
        </header>

        <main className="app-content">
          <div className="app-page-header">
            <Breadcrumbs items={breadcrumbs || []} />
            <div className="app-page-title-row">
              <div>
                <h1 className="app-page-title">{title}</h1>
                {subtitle ? <p className="app-page-subtitle">{subtitle}</p> : null}
              </div>
              {headerActions ? <div>{headerActions}</div> : null}
            </div>
          </div>

          {children}
        </main>
      </div>
    </div>
  );
}
