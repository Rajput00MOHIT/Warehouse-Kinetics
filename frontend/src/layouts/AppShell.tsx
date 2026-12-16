import { useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { NavLink, useLocation, useNavigate } from 'react-router-dom';
import {
  AlertTriangle,
  Archive,
  ArrowDownToLine,
  ArrowLeftRight,
  BarChart3,
  Bell,
  Boxes,
  Building2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ClipboardCheck,
  ClipboardList,
  Clock,
  Compass,
  Gauge,
  Grid3X3,
  Home,
  ListChecks,
  LogOut,
  Menu,
  Package,
  PackageCheck,
  PackageOpen,
  Printer,
  Receipt,
  RefreshCw,
  RotateCcw,
  Search,
  ShieldAlert,
  SlidersHorizontal,
  Sparkles,
  Truck,
  Undo2,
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
import { useClientContext } from '../app/ClientContext.js';
import { useWarehouse } from '../app/WarehouseContext.js';
import { OperationalGuidanceTrigger } from '../components/guidance/OperationalGuidanceTrigger.js';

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
    id: 'setup',
    label: 'Setup',
    items: [
      {
        to: '/warehouses',
        label: 'Warehouses',
        moduleCode: 'WH-01',
        description: 'Warehouses, zones, aisles, racks, bins, and capacity rules.',
        icon: Warehouse,
        allowedRoles: WH01_NAV_ROLES,
      },
      {
        to: '/routing',
        label: 'Pick Paths',
        moduleCode: 'WH-ROUTE',
        description: 'Location coordinates, pathway graphs, and optimized pick routes.',
        icon: Compass,
        allowedRoles: WH01_NAV_ROLES,
      },
      {
        to: '/clients',
        label: 'Clients',
        moduleCode: 'WH-02',
        description: '3PL clients, warehouse allocations, and commercial contracts.',
        icon: Building2,
        allowedRoles: WH02_NAV_ROLES,
      },
      {
        to: '/products',
        label: 'Products',
        moduleCode: 'WH-03',
        description: 'Client SKUs, packaging UOMs, barcodes, media, and CSV imports.',
        icon: Package,
        allowedRoles: WH03_NAV_ROLES,
      },
    ],
  },
  {
    id: 'inbound',
    label: 'Inbound',
    items: [
      {
        to: '/inbound',
        label: 'Receiving',
        moduleCode: 'WH-04',
        description: 'Inbound orders, arrival check-in, GRN counting, and discrepancies.',
        icon: ArrowDownToLine,
        allowedRoles: WH04_NAV_ROLES,
      },
      {
        to: '/inbound-operations',
        label: 'Containers & QC',
        moduleCode: 'WH-INBOUND-OPS',
        description: 'Container unloading, dock palletization, and quality inspections.',
        icon: Boxes,
        allowedRoles: WH04_NAV_ROLES,
      },
      {
        to: '/cross-docking',
        label: 'Cross-Dock',
        moduleCode: 'WH-CROSSDOCK',
        description: 'Direct inbound-to-outbound staging and allocation.',
        icon: Sparkles,
        allowedRoles: WH07_NAV_ROLES,
      },
    ],
  },
  {
    id: 'storage',
    label: 'Storage',
    items: [
      {
        to: '/putaway',
        label: 'Putaway',
        moduleCode: 'WH-05',
        description: 'Assign and execute bin putaway tasks from receiving staging.',
        icon: Archive,
        allowedRoles: WH05_NAV_ROLES,
      },
      {
        to: '/slotting',
        label: 'Slotting',
        moduleCode: 'WH-SLOT',
        description: 'Velocity-driven bin slotting analysis and relocations.',
        icon: SlidersHorizontal,
        allowedRoles: WH07_NAV_ROLES,
      },
      {
        to: '/vas',
        label: 'Kitting & VAS',
        moduleCode: 'WH-VAS',
        description: 'Kit BOMs, assembly/relabeling work orders, and automatic VAS billing.',
        icon: PackageCheck,
        allowedRoles: WH06_NAV_ROLES,
      },
      {
        to: '/capacity-environment',
        label: 'Capacity',
        moduleCode: 'WH-CAPACITY',
        description: 'Volume, weight, and unit utilization plus temperature monitoring.',
        icon: Gauge,
        allowedRoles: WH01_NAV_ROLES,
      },
    ],
  },
  {
    id: 'inventory',
    label: 'Inventory',
    items: [
      {
        to: '/inventory',
        label: 'Stock',
        moduleCode: 'WH-06',
        description: 'Stock balances, movement history, and inventory adjustments.',
        icon: ClipboardList,
        allowedRoles: WH06_NAV_ROLES,
      },
      {
        to: '/count-governance',
        label: 'Counts',
        moduleCode: 'WH-COUNT-GOV',
        description: 'Cycle count policies, freezes, blind counts, and variance approvals.',
        icon: ClipboardCheck,
        allowedRoles: WH06_NAV_ROLES,
      },
      {
        to: '/replenishment',
        label: 'Replenishment',
        moduleCode: 'WH-REPLENISH',
        description: 'Forward-pick min/max policies and reserve-to-pick replenishment.',
        icon: RefreshCw,
        allowedRoles: WH07_NAV_ROLES,
      },
      {
        to: '/movements',
        label: 'Movements',
        moduleCode: 'WH-07',
        description: 'Bin-to-bin stock transfers and internal movements.',
        icon: ArrowLeftRight,
        allowedRoles: WH07_NAV_ROLES,
      },
    ],
  },
  {
    id: 'outbound',
    label: 'Outbound',
    items: [
      {
        to: '/orders',
        label: 'Orders',
        moduleCode: 'WH-08',
        description: 'Outbound orders, inventory allocation, and release to picking.',
        icon: ListChecks,
        allowedRoles: WH08_NAV_ROLES,
      },
      {
        to: '/order-promise',
        label: 'Release Rules',
        moduleCode: 'WH-ORDER-PROMISE',
        description: 'Shelf-life eligibility, delivery cutoffs, and capacity throttling.',
        icon: Clock,
        allowedRoles: WH08_NAV_ROLES,
      },
      {
        to: '/picking',
        label: 'Picking',
        moduleCode: 'WH-09',
        description: 'Waves, pick task assignment, and batch/serial picking.',
        icon: PackageCheck,
        allowedRoles: WH09_NAV_ROLES,
      },
      {
        to: '/packing',
        label: 'Packing',
        moduleCode: 'WH-10',
        description: 'Pack stations, carton creation, LPN sealing, and holds.',
        icon: PackageOpen,
        allowedRoles: WH10_NAV_ROLES,
      },
      {
        to: '/consolidation',
        label: 'Consolidation',
        moduleCode: 'WH-CONSOL',
        description: 'Put-wall order consolidation and 3D cartonization.',
        icon: Grid3X3,
        allowedRoles: WH10_NAV_ROLES,
      },
      {
        to: '/dispatch',
        label: 'Shipping',
        moduleCode: 'WH-11',
        description: 'Stage sealed packages, verify loading scans, and dispatch.',
        icon: Truck,
        allowedRoles: WH11_NAV_ROLES,
      },
    ],
  },
  {
    id: 'exceptions',
    label: 'Exceptions',
    items: [
      {
        to: '/returns',
        label: 'Returns',
        moduleCode: 'WH-12',
        description: 'Customer returns, carrier RTOs, inspection, and disposition.',
        icon: RotateCcw,
        allowedRoles: WH12_NAV_ROLES,
      },
      {
        to: '/supplier-returns',
        label: 'Supplier Returns',
        moduleCode: 'WH-SUPPLIER-RET',
        description: 'Vendor return authorizations and debit notes.',
        icon: Undo2,
        allowedRoles: WH12_NAV_ROLES,
      },
      {
        to: '/damage',
        label: 'Damage',
        moduleCode: 'WH-DAMAGE',
        description: 'Damage incidents, quarantine isolation, and QA disposition.',
        icon: AlertTriangle,
        allowedRoles: DAMAGE_NAV_ROLES,
      },
    ],
  },
  {
    id: 'yard-assets',
    label: 'Yard & Assets',
    items: [
      {
        to: '/gate',
        label: 'Gate & Yard',
        moduleCode: 'WH-GATE',
        description: 'Vehicle check-in, dock scheduling, and live yard occupancy.',
        icon: ShieldAlert,
        allowedRoles: GATE_NAV_ROLES,
      },
      {
        to: '/equipment',
        label: 'Equipment',
        moduleCode: 'WH-EQUIP',
        description: 'MHE registry, operator checkouts, checklists, and maintenance.',
        icon: Wrench,
        allowedRoles: EQUIPMENT_NAV_ROLES,
      },
      {
        to: '/labels',
        label: 'Labels',
        moduleCode: 'WH-LABEL',
        description: 'Barcode, QR, and ZPL II label printing and templates.',
        icon: Printer,
        allowedRoles: LABEL_NAV_ROLES,
      },
    ],
  },
  {
    id: 'people',
    label: 'People',
    items: [
      {
        to: '/users',
        label: 'Employees',
        moduleCode: 'WH-USERS',
        description: 'Employee onboarding, roles, warehouse access, and invitations.',
        icon: Users,
        allowedRoles: USER_NAV_ROLES,
      },
      {
        to: '/labour',
        label: 'Shifts & Labour',
        moduleCode: 'WH-LABOUR',
        description: 'Shift scheduling, attendance roster, and task productivity.',
        icon: Clock,
        allowedRoles: LABOUR_NAV_ROLES,
      },
      {
        to: '/work',
        label: 'Work Queue',
        moduleCode: 'WH-WORK',
        description: 'Live operator task queue and work dispatch.',
        icon: ListChecks,
        allowedRoles: WH07_NAV_ROLES,
      },
    ],
  },
  {
    id: 'finance',
    label: 'Finance',
    items: [
      {
        to: '/billing',
        label: 'Billing',
        moduleCode: 'WH-13',
        description: 'Storage snapshots, 3PL billing runs, rate holds, and statements.',
        icon: Receipt,
        allowedRoles: WH13_NAV_ROLES,
      },
    ],
  },
  {
    id: 'analytics-admin',
    label: 'Analytics & Admin',
    items: [
      {
        to: '/reports',
        label: 'Reports',
        moduleCode: 'WH-14',
        description: 'Throughput charts, inventory health, SLA metrics, and CSV exports.',
        icon: BarChart3,
        allowedRoles: [...new Set([...WH14_OP_READ_ROLES, ...WH14_FIN_READ_ROLES])],
      },
      {
        to: '/integrations',
        label: 'Integrations',
        moduleCode: 'WH-15',
        description: 'External connectors, webhooks, and failed event retries.',
        icon: Webhook,
        allowedRoles: WH15_READ_ROLES,
      },
      {
        to: '/portal',
        label: 'Client Portal',
        moduleCode: 'WH-PORTAL',
        description: 'Client-scoped stock, orders, inbound, returns, and statements.',
        icon: Building2,
        allowedRoles: PORTAL_NAV_ROLES,
      },
    ],
  },
];

const RECENT_STORAGE_KEY = 'wk_recent_routes';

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
  workspaceContext = 'Warehouse Kinetics',
  warehouseContext,
  headerActions,
  children,
}: AppShellProps) {
  const { user, logout, hasAnyRole } = useAuth();
  const { warehouses, selectedWarehouseId, setSelectedWarehouseId } = useWarehouse();
  const clientCtx = useClientContext();
  const navigate = useNavigate();
  const location = useLocation();
  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [globalQuery, setGlobalQuery] = useState('');
  const [collapsedGroups, setCollapsedGroups] = useState<Record<string, boolean>>({});
  const [recentItems, setRecentItems] = useState<Array<{ to: string; label: string }>>(() => {
    try {
      const raw = sessionStorage.getItem(RECENT_STORAGE_KEY);
      return raw ? (JSON.parse(raw) as Array<{ to: string; label: string }>) : [];
    } catch {
      return [];
    }
  });

  const visibleGroups = OPERATIONAL_NAV_GROUPS.map((group) => ({
    ...group,
    items: group.items.filter((item) => hasAnyRole(item.allowedRoles)),
  })).filter((group) => group.items.length > 0);

  useEffect(() => {
    const allItems = OPERATIONAL_NAV_GROUPS.flatMap((g) => g.items);
    const matched = allItems.find((item) => location.pathname === item.to);
    if (!matched) return;
    setRecentItems((prev) => {
      const next = [{ to: matched.to, label: matched.label }, ...prev.filter((r) => r.to !== matched.to)].slice(0, 3);
      try {
        sessionStorage.setItem(RECENT_STORAGE_KEY, JSON.stringify(next));
      } catch {
        // ignore
      }
      return next;
    });
  }, [location.pathname]);

  async function handleSignOut() {
    await logout();
    navigate('/login', { replace: true });
  }

  function handleGlobalSearch(e: FormEvent) {
    e.preventDefault();
    const q = globalQuery.trim();
    if (!q) return;
    const upper = q.toUpperCase();
    if (upper.startsWith('SO-') || upper.startsWith('ORD-')) {
      navigate(`/orders?search=${encodeURIComponent(q)}`);
    } else if (upper.startsWith('IN-')) {
      navigate(`/inbound?search=${encodeURIComponent(q)}`);
    } else if (upper.startsWith('LPN') || upper.startsWith('PKG') || upper.startsWith('SHP')) {
      navigate(`/dispatch?search=${encodeURIComponent(q)}`);
    } else if (upper.startsWith('SKU') || upper.includes('SKU')) {
      navigate(`/products?search=${encodeURIComponent(q)}`);
    } else {
      navigate(`/orders?search=${encodeURIComponent(q)}`);
    }
    setGlobalQuery('');
  }

  const scopeLabel = !user
    ? null
    : user.hasGlobalWarehouseAccess
      ? 'Scope: Global'
      : `Scope: ${user.warehouseIds.length} warehouse${user.warehouseIds.length === 1 ? '' : 's'}`;

  return (
    <div className="app-shell">
      {mobileOpen ? (
        <div
          className="app-mobile-backdrop"
          onClick={() => setMobileOpen(false)}
          aria-hidden="true"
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
            title="Home — Today's tasks, exceptions & live status"
          >
            <Home size={16} aria-hidden="true" />
            {!collapsed ? <span>Home</span> : null}
          </NavLink>

          {!collapsed && recentItems.length > 0 ? (
            <div className="app-nav-group">
              <div className="app-nav-section-label">Recent</div>
              {recentItems.map((recent) => (
                <NavLink
                  key={`recent-${recent.to}`}
                  to={recent.to}
                  onClick={() => setMobileOpen(false)}
                  className={({ isActive }) =>
                    cn('app-nav-link', isActive && 'app-nav-link--active')
                  }
                >
                  <Clock size={14} aria-hidden="true" />
                  <span>{recent.label}</span>
                </NavLink>
              ))}
            </div>
          ) : null}

          {visibleGroups.map((group) => {
            const isGroupCollapsed = Boolean(collapsedGroups[group.id]);
            return (
              <div key={group.id} className="app-nav-group">
                {!collapsed ? (
                  <button
                    type="button"
                    onClick={() =>
                      setCollapsedGroups((prev) => ({
                        ...prev,
                        [group.id]: !prev[group.id],
                      }))
                    }
                    className="app-nav-section-label"
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      width: '100%',
                      background: 'transparent',
                      border: 'none',
                      cursor: 'pointer',
                      textAlign: 'left',
                    }}
                  >
                    <span>{group.label}</span>
                    {isGroupCollapsed ? <ChevronRight size={12} /> : <ChevronDown size={12} />}
                  </button>
                ) : null}
                {(!isGroupCollapsed || collapsed) &&
                  group.items.map((item) => {
                    const Icon = item.icon;
                    return (
                      <NavLink
                        key={item.to}
                        to={item.to}
                        onClick={() => setMobileOpen(false)}
                        className={({ isActive }) =>
                          cn('app-nav-link', isActive && 'app-nav-link--active')
                        }
                        title={item.description}
                      >
                        <Icon size={16} aria-hidden="true" />
                        {!collapsed ? <span>{item.label}</span> : null}
                      </NavLink>
                    );
                  })}
              </div>
            );
          })}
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
            {warehouses.length > 0 ? (
              <select
                aria-label="Global warehouse selector"
                value={selectedWarehouseId}
                onChange={(e) => setSelectedWarehouseId(e.target.value)}
                className="ops-select app-header-scope"
                style={{ maxWidth: 190, height: 32, fontSize: 'var(--text-xs)' }}
              >
                {warehouses
                  .filter(
                    (w) =>
                      !clientCtx?.allocatedWarehouseIds ||
                      clientCtx.allocatedWarehouseIds.includes(w.id) ||
                      w.id === selectedWarehouseId,
                  )
                  .map((w) => (
                    <option key={w.id} value={w.id}>
                      {w.code} — {w.name}
                    </option>
                  ))}
              </select>
            ) : warehouseContext ? (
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
            {clientCtx && clientCtx.clients.length > 0 ? (
              <select
                aria-label="Global client selector"
                value={clientCtx.selectedClientId}
                onChange={(e) => clientCtx.setSelectedClientId(e.target.value)}
                className="ops-select app-header-scope"
                style={{ maxWidth: 175, height: 32, fontSize: 'var(--text-xs)' }}
              >
                <option value="">All Clients</option>
                {clientCtx.clients.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.code} — {c.displayName}
                  </option>
                ))}
              </select>
            ) : null}
          </div>

          <div className="app-header-actions" style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-2)' }}>
            {user ? (
              <>
                <form
                  onSubmit={handleGlobalSearch}
                  className="app-header-scope"
                  style={{ position: 'relative', display: 'flex', alignItems: 'center' }}
                >
                  <Search
                    size={14}
                    aria-hidden="true"
                    style={{
                      position: 'absolute',
                      left: 10,
                      color: 'var(--color-text-secondary)',
                      pointerEvents: 'none',
                    }}
                  />
                  <input
                    type="search"
                    value={globalQuery}
                    onChange={(e) => setGlobalQuery(e.target.value)}
                    placeholder="Search order, SKU, LPN..."
                    aria-label="Global search"
                    className="ops-input"
                    style={{
                      paddingLeft: 30,
                      height: 32,
                      width: 210,
                      fontSize: 'var(--text-xs)',
                    }}
                  />
                </form>
                <OperationalGuidanceTrigger />
                <IconButton
                  label="Work queue & notifications"
                  size="sm"
                  onClick={() => navigate('/work')}
                >
                  <Bell size={15} />
                </IconButton>
                <div
                  className="app-user-pill"
                  aria-label="Authenticated user"
                  title={`${user.fullName} (${user.email})`}
                >
                  <User size={14} aria-hidden="true" />
                  <span className="app-user-name">
                    {user.fullName && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(user.fullName)
                      ? `${user.fullName} (${user.email})`
                      : user.email}
                  </span>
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
              </>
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
