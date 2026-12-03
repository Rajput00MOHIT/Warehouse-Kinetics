import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import {
  WH09_EXECUTE_ROLES,
  WH09_MANAGE_ROLES,
  type PickWave,
  type PickWaveOrderItem,
  type WaveConsolidatedPickLine,
} from '@ops/contracts';
import {
  Alert,
  Button,
  DataTable,
  Drawer,
  EmptyState,
  ErrorState,
  FormField,
  Input,
  LoadingState,
  StatusBadge,
  useToast,
  type ColumnDef,
} from '@ops/ui';
import { useAuth } from '../../app/AuthContext.js';
import { AppShell } from '../../layouts/AppShell.js';
import { ApiClientError } from '../../services/apiClient.js';
import {
  cancelPickWave,
  confirmWaveBatchPick,
  getPickWave,
  releasePickWave,
} from '../../services/waveClient.js';

function createKey(waveId: string): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `wpick-${waveId.slice(0, 8)}-${crypto.randomUUID()}`;
  }
  return `wpick-${waveId.slice(0, 8)}-${Date.now()}`;
}

export function WaveDetailPage() {
  const { waveId = '' } = useParams<{ waveId: string }>();
  const navigate = useNavigate();
  const { user } = useAuth();
  const { pushToast } = useToast();
  const roles = user?.roles ?? [];
  const canManage = WH09_MANAGE_ROLES.some((r) => roles.includes(r));
  const canExecute = WH09_EXECUTE_ROLES.some((r) => roles.includes(r));

  const [wave, setWave] = useState<PickWave | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [actionPending, setActionPending] = useState(false);

  const [pickingLine, setPickingLine] = useState<WaveConsolidatedPickLine | null>(null);
  const [pickQty, setPickQty] = useState('');
  const [pickError, setPickError] = useState<string | null>(null);

  const [cancelOpen, setCancelOpen] = useState(false);
  const [cancelReason, setCancelReason] = useState('');

  const loadWave = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await getPickWave(waveId);
      setWave(data);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Failed to load picking wave');
    } finally {
      setLoading(false);
    }
  }, [waveId]);

  useEffect(() => {
    void loadWave();
  }, [loadWave]);

  const handleRelease = async () => {
    if (!wave) return;
    setActionPending(true);
    try {
      await releasePickWave(wave.id);
      pushToast({ tone: 'success', title: 'Wave released and pick tasks materialized' });
      await loadWave();
    } catch (err) {
      pushToast({
        tone: 'danger',
        title: err instanceof ApiClientError ? err.message : 'Release failed',
      });
    } finally {
      setActionPending(false);
    }
  };

  const handleBatchPickSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!wave || !pickingLine) return;
    const qty = Number(pickQty);
    if (!Number.isFinite(qty) || qty <= 0) {
      setPickError('Enter a positive picked quantity.');
      return;
    }
    setActionPending(true);
    setPickError(null);
    try {
      await confirmWaveBatchPick(wave.id, {
        locationId: pickingLine.locationId,
        productId: pickingLine.productId,
        batchNumber: pickingLine.batchNumber,
        pickedQtyBase: qty,
        idempotencyKey: createKey(wave.id),
      });
      pushToast({ tone: 'success', title: `Confirmed batch pick of ${qty} ${pickingLine.skuCode}` });
      setPickingLine(null);
      await loadWave();
    } catch (err) {
      setPickError(err instanceof ApiClientError ? err.message : 'Batch pick failed');
    } finally {
      setActionPending(false);
    }
  };

  const handleCancelSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!wave) return;
    setActionPending(true);
    try {
      await cancelPickWave(wave.id, { reason: cancelReason });
      pushToast({ tone: 'success', title: 'Picking wave cancelled' });
      setCancelOpen(false);
      await loadWave();
    } catch (err) {
      pushToast({
        tone: 'danger',
        title: err instanceof ApiClientError ? err.message : 'Cancellation failed',
      });
    } finally {
      setActionPending(false);
    }
  };

  const lineColumns: ColumnDef<WaveConsolidatedPickLine>[] = [
    {
      key: 'loc',
      header: 'Bin Location',
      render: (l) => <span className="font-mono font-medium">{l.locationCode}</span>,
    },
    {
      key: 'sku',
      header: 'SKU / Product',
      render: (l) => (
        <div>
          <div className="font-medium">{l.skuCode}</div>
          <div className="text-xs text-slate-500">{l.productName}</div>
        </div>
      ),
    },
    {
      key: 'qty',
      header: 'Req / Picked / Rem',
      render: (l) => (
        <span className="font-mono text-xs">
          {l.totalRequiredQty} / {l.totalPickedQty} / <strong>{l.remainingQty}</strong>
        </span>
      ),
    },
    {
      key: 'orders',
      header: 'Order / Tote Split',
      render: (l) => (
        <div className="flex flex-wrap gap-1">
          {l.allocations.map((a) => (
            <span
              key={a.pickTaskLineId}
              className="rounded bg-slate-100 px-2 py-0.5 text-xs text-slate-700"
            >
              {a.orderNumber}
              {a.toteCode ? ` (${a.toteCode})` : ''}: {a.pickedQty}/{a.requiredQty}
            </span>
          ))}
        </div>
      ),
    },
    {
      key: 'actions',
      header: 'Actions',
      render: (l) =>
        canExecute &&
        (wave?.status === 'released' || wave?.status === 'in_progress') &&
        l.remainingQty > 0 ? (
          <Button
            size="sm"
            variant="primary"
            onClick={() => {
              setPickingLine(l);
              setPickQty(String(l.remainingQty));
              setPickError(null);
            }}
          >
            Confirm Batch Pick
          </Button>
        ) : l.remainingQty === 0 ? (
          <StatusBadge tone="success">Picked</StatusBadge>
        ) : null,
    },
  ];

  const orderColumns: ColumnDef<PickWaveOrderItem>[] = [
    {
      key: 'order',
      header: 'Order #',
      render: (o) => (
        <Link to={`/orders/${o.orderId}`} className="font-medium text-blue-600 hover:underline">
          {o.orderNumber}
        </Link>
      ),
    },
    {
      key: 'tote',
      header: 'Cluster Tote',
      render: (o) => o.toteCode ?? '—',
    },
    {
      key: 'orderStatus',
      header: 'Order Status',
      render: (o) => o.orderStatus.replace(/_/g, ' '),
    },
    {
      key: 'pickTask',
      header: 'WH-09 Pick Task',
      render: (o) =>
        o.pickTaskId ? (
          <Link
            to={`/picking/tasks/${o.pickTaskId}`}
            className="font-medium text-blue-600 hover:underline"
          >
            {o.pickTaskNumber ?? o.pickTaskId} ({o.pickTaskStatus ?? ''})
          </Link>
        ) : (
          'Not released yet'
        ),
    },
  ];

  return (
    <AppShell
      title={wave ? wave.waveNumber : 'Picking Wave'}
      subtitle="Consolidated location-ordered batch and cluster wave execution."
      breadcrumbs={[
        { label: 'Outbound & Fulfillment' },
        { label: 'Picking Execution' },
        { label: wave?.waveNumber ?? 'Wave' },
      ]}
      headerActions={
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="secondary" onClick={() => navigate('/picking')}>
            Back to Picking
          </Button>
          {canManage && wave?.status === 'draft' && (
            <Button variant="primary" disabled={actionPending} onClick={() => void handleRelease()}>
              Release Wave
            </Button>
          )}
          {canManage && (wave?.status === 'draft' || wave?.status === 'released') && (
            <Button variant="danger" disabled={actionPending} onClick={() => setCancelOpen(true)}>
              Cancel Wave
            </Button>
          )}
        </div>
      }
    >
      {loading ? (
        <LoadingState message="Loading picking wave..." />
      ) : error || !wave ? (
        <ErrorState
          title="Failed to load picking wave"
          description={error ?? 'Wave not found.'}
          actionLabel="Retry"
          onAction={() => void loadWave()}
        />
      ) : (
        <div className="space-y-6">
          <div className="grid grid-cols-2 gap-4 rounded-lg border border-slate-200 bg-white p-4 md:grid-cols-4">
            <div>
              <div className="text-xs text-slate-500">Status</div>
              <div className="mt-1">
                <StatusBadge tone={wave.status === 'completed' ? 'success' : 'info'}>
                  {wave.status.replace(/_/g, ' ')}
                </StatusBadge>
              </div>
            </div>
            <div>
              <div className="text-xs text-slate-500">Warehouse / Type</div>
              <div className="mt-1 font-medium">
                {wave.warehouseCode ?? wave.warehouseId} • {wave.waveType.toUpperCase()}
              </div>
            </div>
            <div>
              <div className="text-xs text-slate-500">Orders in Wave</div>
              <div className="mt-1 font-medium">{wave.orders?.length ?? 0}</div>
            </div>
            <div>
              <div className="text-xs text-slate-500">Consolidated Pick Stops</div>
              <div className="mt-1 font-medium">
                {wave.consolidatedLines?.length ?? 0}
                {wave.routeMode === 'spatial_optimized' && wave.routeDistanceM != null
                  ? ` (${wave.routeDistanceM} m spatial)`
                  : ' (Code order)'}
              </div>
            </div>
          </div>

          <section className="space-y-3">
            <h2 className="text-lg font-semibold text-slate-900">
              Consolidated Pick Route (Ordered by Bin Location)
            </h2>
            {!wave.consolidatedLines || wave.consolidatedLines.length === 0 ? (
              <EmptyState
                title="No consolidated pick lines yet"
                description={
                  wave.status === 'draft'
                    ? 'Click "Release Wave" to materialize WH-09 pick tasks and build the consolidated route.'
                    : 'No active pick lines remain.'
                }
              />
            ) : (
              <DataTable
                columns={lineColumns}
                rows={wave.consolidatedLines}
                getRowKey={(l) => l.key}
              />
            )}
          </section>

          <section className="space-y-3">
            <h2 className="text-lg font-semibold text-slate-900">
              Wave Orders &amp; Linked WH-09 Pick Tasks
            </h2>
            <DataTable
              columns={orderColumns}
              rows={wave.orders ?? []}
              getRowKey={(o) => o.id}
            />
          </section>
        </div>
      )}

      <Drawer
        open={Boolean(pickingLine)}
        onClose={() => setPickingLine(null)}
        title={`Confirm Batch Pick (${pickingLine?.locationCode ?? ''})`}
      >
        <form className="space-y-4" onSubmit={(e) => void handleBatchPickSubmit(e)}>
          {pickError && (
            <Alert tone="danger" title="Pick Error">
              {pickError}
            </Alert>
          )}
          <div className="text-sm text-slate-700">
            SKU: <strong>{pickingLine?.skuCode}</strong> • Remaining:{' '}
            <strong>{pickingLine?.remainingQty}</strong>
          </div>
          <FormField id="wp-qty" label="Picked Quantity" required>
            <Input
              id="wp-qty"
              type="number"
              step="0.01"
              min="0.01"
              value={pickQty}
              onChange={(e) => setPickQty(e.target.value)}
              required
            />
          </FormField>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="secondary" onClick={() => setPickingLine(null)}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" disabled={actionPending}>
              Confirm Batch Pick
            </Button>
          </div>
        </form>
      </Drawer>

      <Drawer open={cancelOpen} onClose={() => setCancelOpen(false)} title="Cancel Picking Wave">
        <form className="space-y-4" onSubmit={(e) => void handleCancelSubmit(e)}>
          <FormField id="wc-reason" label="Cancellation Reason" required>
            <Input
              id="wc-reason"
              value={cancelReason}
              onChange={(e) => setCancelReason(e.target.value)}
              placeholder="Reason for cancelling wave..."
              required
            />
          </FormField>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="secondary" onClick={() => setCancelOpen(false)}>
              Back
            </Button>
            <Button type="submit" variant="danger" disabled={actionPending}>
              Confirm Cancel Wave
            </Button>
          </div>
        </form>
      </Drawer>
    </AppShell>
  );
}
