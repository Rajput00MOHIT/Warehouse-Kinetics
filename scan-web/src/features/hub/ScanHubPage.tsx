import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowDownToLine,
  ArrowRightLeft,
  Boxes,
  ChevronRight,
  ClipboardCheck,
  PackageCheck,
  PackageOpen,
  Play,
  RotateCcw,
} from 'lucide-react';
import {
  WH03_READ_ROLES,
  WH04_RECEIVE_ROLES,
  WH05_EXECUTE_ROLES,
  WH06_COUNT_ROLES,
  WH07_EXECUTE_ROLES,
  WH09_EXECUTE_ROLES,
  WH10_EXECUTE_ROLES,
  WH11_EXECUTE_ROLES,
  WH12_EXECUTE_ROLES,
  type Role,
} from '@ops/contracts';
import { Alert, Button, EmptyState } from '@ops/ui';
import { useAuth } from '../../app/AuthContext.js';
import { ScanShell } from '../../layouts/ScanShell.js';
import { apiFetch } from '../../services/apiClient.js';

interface WorkflowTile {
  to: string;
  title: string;
  description: string;
  moduleTag: string;
  icon: typeof Boxes;
  allowedRoles: readonly Role[];
}

const WORKFLOW_TILES: WorkflowTile[] = [
  {
    to: '/receiving',
    title: 'Receiving Scan',
    description: 'Scan incoming SKU barcodes into active GRN sessions',
    moduleTag: 'WH-04',
    icon: ArrowDownToLine,
    allowedRoles: WH04_RECEIVE_ROLES,
  },
  {
    to: '/inbound-palletize',
    title: 'Inbound Palletization',
    description: 'Build dock LPN/SSCC pallets from received SKUs and close for put-away',
    moduleTag: 'WH-04',
    icon: Boxes,
    allowedRoles: WH04_RECEIVE_ROLES,
  },
  {
    to: '/dispatch',
    title: 'Dispatch Loading',
    description: 'Scan LPNs onto staged trailers and confirm outbound dispatch',
    moduleTag: 'WH-11',
    icon: PackageCheck,
    allowedRoles: WH11_EXECUTE_ROLES,
  },
  {
    to: '/putaway',
    title: 'Putaway Scan',
    description: 'Claim tasks, scan destination bins, and confirm placements',
    moduleTag: 'WH-05',
    icon: Boxes,
    allowedRoles: WH05_EXECUTE_ROLES,
  },
  {
    to: '/picking',
    title: 'Picking Scan',
    description: 'Verify source bin & SKU barcode to confirm order picks',
    moduleTag: 'WH-09',
    icon: PackageCheck,
    allowedRoles: WH09_EXECUTE_ROLES,
  },
  {
    to: '/packing',
    title: 'Packing Scan',
    description: 'Scan SKU barcodes into cartons and seal LPN packages',
    moduleTag: 'WH-10',
    icon: PackageOpen,
    allowedRoles: WH10_EXECUTE_ROLES,
  },
  {
    to: '/movements',
    title: 'Movement Scan',
    description: 'Verify source/destination bins and execute stock transfers',
    moduleTag: 'WH-07',
    icon: ArrowRightLeft,
    allowedRoles: WH07_EXECUTE_ROLES,
  },
  {
    to: '/cycle-counts',
    title: 'Cycle Count Scan',
    description: 'Perform blind inventory counts by location & product barcode',
    moduleTag: 'WH-06',
    icon: ClipboardCheck,
    allowedRoles: WH06_COUNT_ROLES,
  },
  {
    to: '/returns',
    title: 'RMA Intake Scan',
    description: 'Scan incoming RMAs, verify returned SKUs, and receive to quarantine',
    moduleTag: 'WH-12',
    icon: RotateCcw,
    allowedRoles: WH12_EXECUTE_ROLES,
  },
  {
    to: '/product-lookup',
    title: 'Product & Packaging Lookup',
    description: 'Scan product or carton barcodes to view packaging conversions, handling & storage rules',
    moduleTag: 'WH-03',
    icon: PackageCheck,
    allowedRoles: WH03_READ_ROLES,
  },
  {
    to: '/location-check',
    title: 'Location Capacity Check',
    description: 'Verify destination volume, weight, and unit utilization before placement',
    moduleTag: 'WH-CAP',
    icon: Boxes,
    allowedRoles: WH05_EXECUTE_ROLES,
  },
];

export function ScanHubPage() {
  const { user, hasAnyRole } = useAuth();
  const visibleTiles = WORKFLOW_TILES.filter((tile) => hasAnyRole(tile.allowedRoles));
  const [nextTask, setNextTask] = useState<{
    id: string;
    taskType?: string;
    title?: string;
    referenceNumber?: string;
  } | null>(null);

  useEffect(() => {
    if (!user) return;
    let active = true;
    apiFetch<{ items?: Array<{ id: string; taskType?: string; title?: string; referenceNumber?: string }> }>(
      '/api/v1/work/tasks?page=1&pageSize=1',
    )
      .then((res) => {
        if (active && res?.items?.[0]) setNextTask(res.items[0]);
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [user]);

  const nextTaskRoute = nextTask?.taskType?.includes('pick')
    ? '/picking'
    : nextTask?.taskType?.includes('pack')
      ? '/packing'
      : nextTask?.taskType?.includes('putaway')
        ? '/putaway'
        : nextTask?.taskType?.includes('receiv')
          ? '/receiving'
          : (visibleTiles[0]?.to ?? '/receiving');

  return (
    <ScanShell
      title="Operator Scan Hub"
      {...(user ? { subtitle: `${user.fullName} · ${user.roles.join(', ')}` } : {})}
    >
      {visibleTiles.length > 0 && (
        <div
          style={{
            padding: 'var(--space-3)',
            borderRadius: 'var(--radius-md)',
            border: '1px solid var(--color-primary)',
            backgroundColor: 'var(--color-surface)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 'var(--space-3)',
          }}
        >
          <div>
            <div style={{ fontWeight: 700, fontSize: 'var(--text-sm)' }}>
              {nextTask ? `Next Task: ${nextTask.referenceNumber ?? nextTask.title ?? 'Assigned Work'}` : 'Ready for Floor Work'}
            </div>
            <div style={{ fontSize: 'var(--text-xs)', color: 'var(--color-text-secondary)' }}>
              {nextTask ? 'Tap to jump directly into your next queued task.' : 'Start your primary shift workflow or choose a tile below.'}
            </div>
          </div>
          <Link to={nextTaskRoute} style={{ textDecoration: 'none', flexShrink: 0 }}>
            <Button variant="primary" size="sm" leftIcon={<Play size={14} />}>
              Start Next Task
            </Button>
          </Link>
        </div>
      )}

      <Alert tone="info">
        Select a floor workflow below. Hardware keyboard-wedge scanners and manual barcode entry are
        enabled.
      </Alert>

      {visibleTiles.length === 0 ? (
        <EmptyState
          title="No scan workflows available"
          description="Your account does not have execution permissions for Receiving, Putaway, Picking, or Packing."
        />
      ) : (
        <div className="scan-hub-grid">
          {visibleTiles.map((tile) => {
            const Icon = tile.icon;
            return (
              <Link key={tile.to} to={tile.to} className="scan-hub-card">
                <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-3)' }}>
                  <Icon
                    size={26}
                    style={{ color: 'var(--color-primary)', flexShrink: 0 }}
                    aria-hidden="true"
                  />
                  <div>
                    <div style={{ fontWeight: 700, fontSize: 'var(--text-md)' }}>
                      {tile.title}
                    </div>
                    <div style={{ fontSize: 'var(--text-xs)', color: 'var(--color-text-secondary)' }}>
                      {tile.description}
                    </div>
                  </div>
                </div>
                <ChevronRight size={20} style={{ flexShrink: 0 }} aria-hidden="true" />
              </Link>
            );
          })}
        </div>
      )}
    </ScanShell>
  );
}
