import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowDownToLine,
  ArrowRight,
  ClipboardCheck,
  ListChecks,
  PackageCheck,
  PackageOpen,
  Receipt,
  Truck,
} from 'lucide-react';
import { Button, Card, CardBody, CardHeader, StatusBadge } from '@ops/ui';
import { useAuth } from '../../app/AuthContext.js';
import { useWarehouse } from '../../app/WarehouseContext.js';
import { AppShell, OPERATIONAL_NAV_GROUPS } from '../../layouts/AppShell.js';
import { apiFetch } from '../../services/apiClient.js';

interface HomeCounts {
  inboundOpen: number;
  putawayPending: number;
  ordersOpen: number;
  pickingActive: number;
  packingActive: number;
  dispatchReady: number;
  exceptionsOpen: number;
  clientsTotal: number;
  billingRunsTotal: number;
}

interface ControlTowerData {
  approvalInbox: {
    pendingAdjustments: number;
    pendingDiscrepancies: number;
    pendingCycleCounts: number;
    pendingContracts: number;
    totalPending: number;
  };
  exceptionAgeing: {
    under4h: number;
    hours4to24: number;
    over24h: number;
    totalOpen: number;
  };
  shiftHandover: {
    activeShifts: number;
    pendingWorkItems: number;
  };
}

export function DashboardPage() {
  const { user, hasAnyRole } = useAuth();
  const { selectedWarehouseId, selectedWarehouse } = useWarehouse();
  const [counts, setCounts] = useState<HomeCounts | null>(null);
  const [controlTower, setControlTower] = useState<ControlTowerData | null>(null);

  const roles = user?.roles ?? [];
  const isOperator = roles.some((r) => r === 'picking_operator' || r === 'receiving_operator');
  const isFinance = roles.includes('finance_manager');
  const isInventory = roles.includes('inventory_controller');

  const visibleGroups = OPERATIONAL_NAV_GROUPS.map((group) => ({
    ...group,
    items: group.items.filter((item) => hasAnyRole(item.allowedRoles)),
  })).filter((group) => group.items.length > 0);

  useEffect(() => {
    if (!selectedWarehouseId) return;
    let active = true;
    const wh = encodeURIComponent(selectedWarehouseId);
    Promise.all([
      apiFetch<{ pagination?: { totalItems?: number } }>(`/api/v1/inbound?warehouseId=${wh}&page=1&pageSize=1`).catch(() => null),
      apiFetch<{ pagination?: { totalItems?: number } }>(`/api/v1/putaway/tasks?warehouseId=${wh}&page=1&pageSize=1`).catch(() => null),
      apiFetch<{ pagination?: { totalItems?: number } }>(`/api/v1/orders?warehouseId=${wh}&page=1&pageSize=1`).catch(() => null),
      apiFetch<{ pagination?: { totalItems?: number } }>(`/api/v1/picking/tasks?warehouseId=${wh}&page=1&pageSize=1`).catch(() => null),
      apiFetch<{ pagination?: { totalItems?: number } }>(`/api/v1/packing/tasks?warehouseId=${wh}&page=1&pageSize=1`).catch(() => null),
      apiFetch<{ pagination?: { totalItems?: number } }>(`/api/v1/dispatch/shipments?warehouseId=${wh}&page=1&pageSize=1`).catch(() => null),
      apiFetch<{ pagination?: { totalItems?: number } }>(`/api/v1/damage/incidents?warehouseId=${wh}&page=1&pageSize=1`).catch(() => null),
      apiFetch<{ pagination?: { totalItems?: number } }>(`/api/v1/clients?warehouseId=${wh}&page=1&pageSize=1`).catch(() => null),
      apiFetch<{ pagination?: { totalItems?: number } }>(`/api/v1/billing/runs?warehouseId=${wh}&page=1&pageSize=1`).catch(() => null),
      apiFetch<ControlTowerData>(`/api/v1/reports/control-tower?warehouseId=${wh}`).catch(() => null),
    ]).then(([inb, put, ord, pck, pak, dsp, dmg, cli, bil, ct]) => {
      if (!active) return;
      setCounts({
        inboundOpen: inb?.pagination?.totalItems ?? 0,
        putawayPending: put?.pagination?.totalItems ?? 0,
        ordersOpen: ord?.pagination?.totalItems ?? 0,
        pickingActive: pck?.pagination?.totalItems ?? 0,
        packingActive: pak?.pagination?.totalItems ?? 0,
        dispatchReady: dsp?.pagination?.totalItems ?? 0,
        exceptionsOpen: dmg?.pagination?.totalItems ?? 0,
        clientsTotal: cli?.pagination?.totalItems ?? 0,
        billingRunsTotal: bil?.pagination?.totalItems ?? 0,
      });
      if (ct) setControlTower(ct);
    });
    return () => {
      active = false;
    };
  }, [selectedWarehouseId]);

  const roleSummary = isOperator
    ? {
        title: 'Your Shift Focus',
        description: 'Open your assigned task queue or jump straight into floor execution.',
        ctaLabel: 'Open Work Queue',
        ctaTo: '/work',
      }
    : isFinance
      ? {
          title: 'Finance & Billing Focus',
          description: 'Review storage snapshots, rate holds, and client billing statements.',
          ctaLabel: 'Open Billing',
          ctaTo: '/billing',
        }
      : isInventory
        ? {
            title: 'Inventory Control Focus',
            description: 'Monitor stock accuracy, cycle counts due, and replenishment alerts.',
            ctaLabel: 'Open Stock & Counts',
            ctaTo: '/inventory',
          }
        : {
            title: 'Live Warehouse Flow',
            description: 'Track today’s inbound, storage, outbound pipeline, and open exceptions.',
            ctaLabel: 'Open Work Queue',
            ctaTo: '/work',
          };

  const pipelineCards = isFinance
    ? [
        { label: 'Clients', value: counts?.clientsTotal ?? '—', to: '/clients', icon: ListChecks, allowed: true },
        { label: 'Billing Runs', value: counts?.billingRunsTotal ?? '—', to: '/billing', icon: Receipt, allowed: true },
        { label: 'Orders', value: counts?.ordersOpen ?? '—', to: '/orders', icon: PackageCheck, allowed: true },
        { label: 'Reports', value: 'View', to: '/reports', icon: ClipboardCheck, allowed: true },
      ]
    : [
        { label: 'Inbound', value: counts?.inboundOpen ?? '—', to: '/inbound', icon: ArrowDownToLine, allowed: hasAnyRole(['warehouse_admin', 'warehouse_manager', 'operations_supervisor', 'inventory_controller', 'receiving_operator', 'viewer']) },
        { label: 'Putaway', value: counts?.putawayPending ?? '—', to: '/putaway', icon: ClipboardCheck, allowed: hasAnyRole(['warehouse_admin', 'warehouse_manager', 'operations_supervisor', 'inventory_controller', 'receiving_operator', 'picking_operator', 'viewer']) },
        { label: 'Orders', value: counts?.ordersOpen ?? '—', to: '/orders', icon: ListChecks, allowed: hasAnyRole(['warehouse_admin', 'warehouse_manager', 'operations_supervisor', 'inventory_controller', 'finance_manager', 'warehouse_owner', 'viewer']) },
        { label: 'Picking', value: counts?.pickingActive ?? '—', to: '/picking', icon: PackageCheck, allowed: hasAnyRole(['warehouse_admin', 'warehouse_manager', 'operations_supervisor', 'picking_operator', 'viewer']) },
        { label: 'Packing', value: counts?.packingActive ?? '—', to: '/packing', icon: PackageOpen, allowed: hasAnyRole(['warehouse_admin', 'warehouse_manager', 'operations_supervisor', 'picking_operator', 'viewer']) },
        { label: 'Shipping', value: counts?.dispatchReady ?? '—', to: '/dispatch', icon: Truck, allowed: hasAnyRole(['warehouse_admin', 'warehouse_manager', 'operations_supervisor', 'picking_operator', 'viewer']) },
        { label: 'Exceptions', value: counts?.exceptionsOpen ?? '—', to: '/damage', icon: AlertTriangle, allowed: hasAnyRole(['warehouse_admin', 'warehouse_manager', 'operations_supervisor', 'inventory_controller', 'viewer']) },
      ].filter((c) => c.allowed);

  return (
    <AppShell
      title="Home"
      subtitle={
        selectedWarehouse
          ? `${selectedWarehouse.code} — ${selectedWarehouse.name}`
          : 'Role-based operations overview and quick navigation.'
      }
      workspaceContext="Warehouse Kinetics"
      breadcrumbs={[{ label: 'Home' }]}
      headerActions={
        <div style={{ display: 'flex', gap: 'var(--space-2)', flexWrap: 'wrap' }}>
          <Link to={roleSummary.ctaTo}>
            <Button variant="primary" size="sm" rightIcon={<ArrowRight size={14} />}>
              {roleSummary.ctaLabel}
            </Button>
          </Link>
          {isFinance && (
            <Link to="/reports">
              <Button variant="secondary" size="sm" leftIcon={<Receipt size={14} />}>
                Financial Reports
              </Button>
            </Link>
          )}
        </div>
      }
    >
      <div className="dashboard-sections">
        <Card>
          <CardHeader title={roleSummary.title} description={roleSummary.description} />
          <CardBody>
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(auto-fill, minmax(175px, 240px))',
                gap: 'var(--space-3)',
              }}
            >
              {pipelineCards.map((stage) => {
                const Icon = stage.icon;
                return (
                  <Link
                    key={stage.label}
                    to={stage.to}
                    style={{
                      display: 'flex',
                      flexDirection: 'column',
                      gap: 'var(--space-1)',
                      padding: 'var(--space-3)',
                      borderRadius: 'var(--radius-md)',
                      border: '1px solid var(--color-border)',
                      backgroundColor: 'var(--color-surface)',
                      textDecoration: 'none',
                      color: 'inherit',
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', color: 'var(--color-text-secondary)', fontSize: 'var(--text-xs)' }}>
                      <span>{stage.label}</span>
                      <Icon size={15} aria-hidden="true" />
                    </div>
                    <div style={{ fontSize: 'var(--text-xl)', fontWeight: 700, color: 'var(--color-text-primary)' }}>
                      {stage.value}
                    </div>
                  </Link>
                );
              })}
            </div>
          </CardBody>
        </Card>

        {controlTower ? (
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))',
              gap: 'var(--space-3)',
            }}
          >
            <Card>
              <CardHeader
                title="Approval Inbox"
                description={`${controlTower.approvalInbox.totalPending} pending sign-off`}
              />
              <CardBody>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-2)', fontSize: 'var(--text-sm)' }}>
                  <Link to="/inbound" style={{ color: 'inherit', textDecoration: 'none' }}>
                    Receipt Discrepancies: <strong>{controlTower.approvalInbox.pendingDiscrepancies}</strong>
                  </Link>
                  <Link to="/inventory" style={{ color: 'inherit', textDecoration: 'none' }}>
                    Stock Adjustments: <strong>{controlTower.approvalInbox.pendingAdjustments}</strong>
                  </Link>
                  <Link to="/inventory" style={{ color: 'inherit', textDecoration: 'none' }}>
                    Cycle Count Approvals: <strong>{controlTower.approvalInbox.pendingCycleCounts}</strong>
                  </Link>
                  <Link to="/clients" style={{ color: 'inherit', textDecoration: 'none' }}>
                    Client Contracts: <strong>{controlTower.approvalInbox.pendingContracts}</strong>
                  </Link>
                </div>
              </CardBody>
            </Card>

            <Card>
              <CardHeader
                title="Exception Ageing"
                description={`${controlTower.exceptionAgeing.totalOpen} open incidents`}
              />
              <CardBody>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-2)', fontSize: 'var(--text-sm)' }}>
                  <Link to="/damage" style={{ color: 'inherit', textDecoration: 'none' }}>
                    Under 4h: <strong>{controlTower.exceptionAgeing.under4h}</strong>
                  </Link>
                  <Link to="/damage" style={{ color: 'inherit', textDecoration: 'none' }}>
                    4h – 24h: <strong>{controlTower.exceptionAgeing.hours4to24}</strong>
                  </Link>
                  <Link to="/damage" style={{ color: 'var(--color-danger)', textDecoration: 'none' }}>
                    Over 24h (SLA Breach): <strong>{controlTower.exceptionAgeing.over24h}</strong>
                  </Link>
                </div>
              </CardBody>
            </Card>

            <Card>
              <CardHeader
                title="Shift Handover"
                description="Active floor readiness"
              />
              <CardBody>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-2)', fontSize: 'var(--text-sm)' }}>
                  <Link to="/labour" style={{ color: 'inherit', textDecoration: 'none' }}>
                    Active / Scheduled Shifts: <strong>{controlTower.shiftHandover.activeShifts}</strong>
                  </Link>
                  <Link to="/work" style={{ color: 'inherit', textDecoration: 'none' }}>
                    Open Work Queue Items: <strong>{controlTower.shiftHandover.pendingWorkItems}</strong>
                  </Link>
                </div>
              </CardBody>
            </Card>
          </div>
        ) : null}

        {visibleGroups.map((group) => (
          <section key={group.id} aria-labelledby={`dash-group-${group.id}`}>
            <div className="dashboard-group-header">
              <h2 id={`dash-group-${group.id}`} className="dashboard-group-title">
                {group.label}
              </h2>
              <span className="dashboard-group-count">
                {group.items.length} area{group.items.length === 1 ? '' : 's'}
              </span>
            </div>

            <div className="dashboard-grid">
              {group.items.map((item) => {
                const Icon = item.icon;
                return (
                  <Link key={item.to} to={item.to} className="dashboard-card">
                    <div className="dashboard-card-top">
                      <span className="dashboard-card-icon" aria-hidden="true">
                        <Icon size={18} />
                      </span>
                      <StatusBadge tone="neutral" withDot={false}>
                        {group.label}
                      </StatusBadge>
                    </div>
                    <div className="dashboard-card-title">{item.label}</div>
                    <p className="dashboard-card-desc">{item.description}</p>
                    <div className="dashboard-card-footer">
                      <span>Open</span>
                      <ArrowRight size={14} aria-hidden="true" />
                    </div>
                  </Link>
                );
              })}
            </div>
          </section>
        ))}

        {visibleGroups.length === 0 && user ? (
          <p style={{ color: 'var(--color-text-secondary)', fontSize: 'var(--text-sm)' }}>
            No operational areas are assigned to your current role.
          </p>
        ) : null}
      </div>
    </AppShell>
  );
}
