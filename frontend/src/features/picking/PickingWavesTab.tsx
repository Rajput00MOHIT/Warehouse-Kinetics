import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import {
  WH09_MANAGE_ROLES,
  type OutboundOrder,
  type PaginationMeta,
  type PickWave,
  type PickWaveStatus,
  type PickWaveType,
  type Warehouse,
} from '@ops/contracts';
import {
  Alert,
  Button,
  Checkbox,
  DataTable,
  Drawer,
  EmptyState,
  ErrorState,
  FormField,
  Input,
  LoadingState,
  Pagination,
  Select,
  StatusBadge,
  useToast,
  type ColumnDef,
} from '@ops/ui';
import { useAuth } from '../../app/AuthContext.js';
import { ApiClientError } from '../../services/apiClient.js';
import { listOrders } from '../../services/wh08Client.js';
import { createPickWave, listPickWaves } from '../../services/waveClient.js';

const WAVE_STATUS_TONE: Record<
  PickWaveStatus,
  'neutral' | 'info' | 'warning' | 'success' | 'danger'
> = {
  draft: 'neutral',
  released: 'info',
  in_progress: 'warning',
  completed: 'success',
  cancelled: 'danger',
};

export interface PickingWavesTabProps {
  warehouseId: string;
  warehouses: Warehouse[];
}

export function PickingWavesTab({ warehouseId, warehouses }: PickingWavesTabProps) {
  const { user } = useAuth();
  const { pushToast } = useToast();
  const canManage = WH09_MANAGE_ROLES.some((r) => (user?.roles ?? []).includes(r));

  const [items, setItems] = useState<PickWave[]>([]);
  const [pagination, setPagination] = useState<PaginationMeta | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [statusFilter, setStatusFilter] = useState('');
  const [typeFilter, setTypeFilter] = useState('');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);

  const [createOpen, setCreateOpen] = useState(false);
  const [targetWhId, setTargetWhId] = useState('');
  const [waveType, setWaveType] = useState<PickWaveType>('batch');
  const [priority, setPriority] = useState<'normal' | 'high' | 'urgent'>('normal');
  const [notes, setNotes] = useState('');
  const [eligibleOrders, setEligibleOrders] = useState<OutboundOrder[]>([]);
  const [ordersLoading, setOrdersLoading] = useState(false);
  const [selectedOrderIds, setSelectedOrderIds] = useState<Record<string, boolean>>({});
  const [totesByOrder, setTotesByOrder] = useState<Record<string, string>>({});
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);

  const loadWaves = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await listPickWaves({
        page,
        pageSize: 20,
        ...(warehouseId ? { warehouseId } : {}),
        ...(statusFilter ? { status: statusFilter as PickWaveStatus } : {}),
        ...(typeFilter ? { waveType: typeFilter as PickWaveType } : {}),
        ...(search.trim() ? { search: search.trim() } : {}),
      });
      setItems(res.items);
      setPagination(res.pagination);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Failed to load picking waves');
    } finally {
      setLoading(false);
    }
  }, [warehouseId, page, statusFilter, typeFilter, search]);

  useEffect(() => {
    void loadWaves();
  }, [loadWaves]);

  const loadEligibleOrders = async (whId: string) => {
    if (!whId) return;
    setOrdersLoading(true);
    try {
      const res = await listOrders({
        warehouseId: whId,
        status: 'released_to_picking',
        page: 1,
        pageSize: 50,
      });
      setEligibleOrders(res.items);
    } catch {
      setEligibleOrders([]);
    } finally {
      setOrdersLoading(false);
    }
  };

  const openCreateDrawer = () => {
    const wh = warehouseId || warehouses[0]?.id || '';
    setTargetWhId(wh);
    setWaveType('batch');
    setPriority('normal');
    setNotes('');
    setSelectedOrderIds({});
    setTotesByOrder({});
    setCreateError(null);
    setCreateOpen(true);
    if (wh) {
      void loadEligibleOrders(wh);
    }
  };

  const handleCreateSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const chosenIds = Object.entries(selectedOrderIds)
      .filter(([, checked]) => checked)
      .map(([id]) => id);
    if (!targetWhId || chosenIds.length === 0) {
      setCreateError('Select a warehouse and at least one released order.');
      return;
    }
    setCreating(true);
    setCreateError(null);
    try {
      await createPickWave({
        warehouseId: targetWhId,
        waveType,
        priority,
        ...(notes.trim() ? { notes: notes.trim() } : {}),
        orders: chosenIds.map((orderId) => ({
          orderId,
          ...(totesByOrder[orderId]?.trim() ? { toteCode: totesByOrder[orderId].trim() } : {}),
        })),
      });
      pushToast({ tone: 'success', title: 'Picking wave created' });
      setCreateOpen(false);
      await loadWaves();
    } catch (err) {
      setCreateError(err instanceof ApiClientError ? err.message : 'Failed to create picking wave');
    } finally {
      setCreating(false);
    }
  };

  const columns: ColumnDef<PickWave>[] = [
    {
      key: 'waveNumber',
      header: 'Wave #',
      render: (w) => (
        <Link
          to={`/picking/waves/${w.id}`}
          className="font-medium text-blue-600 hover:underline"
        >
          {w.waveNumber}
        </Link>
      ),
    },
    {
      key: 'warehouse',
      header: 'Warehouse',
      render: (w) => w.warehouseCode ?? w.warehouseId,
    },
    {
      key: 'type',
      header: 'Type / Priority',
      render: (w) => (
        <span className="text-xs uppercase">
          {w.waveType.replace(/_/g, ' ')} • {w.priority}
        </span>
      ),
    },
    {
      key: 'orders',
      header: 'Orders',
      render: (w) => w.orderCount ?? 0,
    },
    {
      key: 'status',
      header: 'Status',
      render: (w) => (
        <StatusBadge tone={WAVE_STATUS_TONE[w.status]}>
          {w.status.replace(/_/g, ' ')}
        </StatusBadge>
      ),
    },
    {
      key: 'created',
      header: 'Created',
      render: (w) => new Date(w.createdAt).toLocaleString(),
    },
  ];

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3 rounded-lg border border-slate-200 bg-white p-4">
        <div className="flex flex-wrap items-end gap-3">
          <div className="w-40">
            <FormField id="wave-status-filter" label="Wave Status">
              <Select
                id="wave-status-filter"
                value={statusFilter}
                onChange={(e) => {
                  setStatusFilter(e.target.value);
                  setPage(1);
                }}
                options={[
                  { value: '', label: 'All' },
                  { value: 'draft', label: 'Draft' },
                  { value: 'released', label: 'Released' },
                  { value: 'in_progress', label: 'In Progress' },
                  { value: 'completed', label: 'Completed' },
                  { value: 'cancelled', label: 'Cancelled' },
                ]}
              />
            </FormField>
          </div>
          <div className="w-40">
            <FormField id="wave-type-filter" label="Wave Type">
              <Select
                id="wave-type-filter"
                value={typeFilter}
                onChange={(e) => {
                  setTypeFilter(e.target.value);
                  setPage(1);
                }}
                options={[
                  { value: '', label: 'All' },
                  { value: 'batch', label: 'Batch' },
                  { value: 'cluster', label: 'Cluster' },
                  { value: 'priority', label: 'Priority' },
                  { value: 'carrier_cutoff', label: 'Carrier Cutoff' },
                ]}
              />
            </FormField>
          </div>
          <div className="w-52">
            <FormField id="wave-search" label="Search Wave #">
              <Input
                id="wave-search"
                value={search}
                onChange={(e) => {
                  setSearch(e.target.value);
                  setPage(1);
                }}
                placeholder="WAV-..."
              />
            </FormField>
          </div>
        </div>
        {canManage && (
          <Button variant="primary" onClick={openCreateDrawer}>
            Create Picking Wave
          </Button>
        )}
      </div>

      {loading ? (
        <LoadingState message="Loading picking waves..." />
      ) : error ? (
        <ErrorState
          title="Failed to load picking waves"
          description={error}
          actionLabel="Retry"
          onAction={() => void loadWaves()}
        />
      ) : items.length === 0 ? (
        <EmptyState
          title="No picking waves"
          description="Create a batch or cluster wave from released outbound orders."
        />
      ) : (
        <>
          <DataTable columns={columns} rows={items} getRowKey={(w) => w.id} />
          {pagination && (
            <Pagination
              page={pagination.page}
              totalPages={pagination.totalPages}
              totalItems={pagination.totalItems}
              onPageChange={setPage}
            />
          )}
        </>
      )}

      <Drawer open={createOpen} onClose={() => setCreateOpen(false)} title="Create Picking Wave">
        <form className="space-y-4" onSubmit={(e) => void handleCreateSubmit(e)}>
          {createError && (
            <Alert tone="danger" title="Validation Error">
              {createError}
            </Alert>
          )}
          <FormField id="cw-wh" label="Warehouse" required>
            <Select
              id="cw-wh"
              value={targetWhId}
              onChange={(e) => {
                setTargetWhId(e.target.value);
                setSelectedOrderIds({});
                void loadEligibleOrders(e.target.value);
              }}
              options={warehouses.map((w) => ({
                value: w.id,
                label: `${w.code} — ${w.name}`,
              }))}
            />
          </FormField>
          <div className="grid grid-cols-2 gap-3">
            <FormField id="cw-type" label="Wave Type" required>
              <Select
                id="cw-type"
                value={waveType}
                onChange={(e) => setWaveType(e.target.value as PickWaveType)}
                options={[
                  { value: 'batch', label: 'Batch Picking' },
                  { value: 'cluster', label: 'Cluster (Tote Cart)' },
                  { value: 'priority', label: 'Priority' },
                  { value: 'carrier_cutoff', label: 'Carrier Cutoff' },
                ]}
              />
            </FormField>
            <FormField id="cw-prio" label="Priority" required>
              <Select
                id="cw-prio"
                value={priority}
                onChange={(e) => setPriority(e.target.value as 'normal' | 'high' | 'urgent')}
                options={[
                  { value: 'normal', label: 'Normal' },
                  { value: 'high', label: 'High' },
                  { value: 'urgent', label: 'Urgent' },
                ]}
              />
            </FormField>
          </div>
          <FormField id="cw-notes" label="Notes">
            <Input
              id="cw-notes"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Wave instructions..."
            />
          </FormField>

          <div className="space-y-2">
            <div className="text-xs font-semibold uppercase text-slate-600">
              Released Outbound Orders ({eligibleOrders.length})
            </div>
            {ordersLoading ? (
              <LoadingState message="Loading eligible orders..." />
            ) : eligibleOrders.length === 0 ? (
              <p className="text-xs text-slate-500">
                No orders in 'released_to_picking' status for this warehouse.
              </p>
            ) : (
              <div className="max-h-60 space-y-2 overflow-y-auto rounded border border-slate-200 p-2">
                {eligibleOrders.map((ord) => (
                  <div key={ord.id} className="flex items-center justify-between gap-2 text-sm">
                    <Checkbox
                      id={`cw-ord-${ord.id}`}
                      label={`${ord.orderNumber} (${ord.priority})`}
                      checked={Boolean(selectedOrderIds[ord.id])}
                      onChange={(e) =>
                        setSelectedOrderIds((prev) => ({ ...prev, [ord.id]: e.target.checked }))
                      }
                    />
                    {waveType === 'cluster' && selectedOrderIds[ord.id] && (
                      <Input
                        value={totesByOrder[ord.id] ?? ''}
                        onChange={(e) =>
                          setTotesByOrder((prev) => ({ ...prev, [ord.id]: e.target.value }))
                        }
                        placeholder="TOTE-01"
                        className="w-24"
                      />
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="flex justify-end gap-2">
            <Button type="button" variant="secondary" onClick={() => setCreateOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" disabled={creating}>
              {creating ? 'Creating...' : 'Create Wave'}
            </Button>
          </div>
        </form>
      </Drawer>
    </div>
  );
}
