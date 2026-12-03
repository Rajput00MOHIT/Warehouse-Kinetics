import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Link, useParams } from 'react-router-dom';
import {
  WH08_APPROVE_ROLES,
  WH08_MANAGE_ROLES,
  type AllocateOrderResult,
  type OrderAllocation,
  type OutboundOrderLine,
  type OutboundOrderPriority,
  type OutboundOrderStatus,
  type ReservationEvent,
} from '@ops/contracts';
import {
  Alert,
  Button,
  Card,
  CardBody,
  CardHeader,
  Checkbox,
  DataTable,
  Drawer,
  EmptyState,
  ErrorState,
  FormField,
  LoadingState,
  Select,
  StatusBadge,
  Textarea,
  useToast,
  type ColumnDef,
} from '@ops/ui';
import { useAuth } from '../../app/AuthContext.js';
import { AppShell } from '../../layouts/AppShell.js';
import {
  allocateOrder,
  approveShelfLifeOverride,
  cancelOrder,
  confirmOrder,
  getOrderDetail,
  listReservationEvents,
  releaseOrderToPicking,
  requestShelfLifeOverride,
  unallocateOrder,
  updateOrder,
  type OutboundOrderDetail,
} from '../../services/wh08Client.js';
import {
  ALLOCATION_STATUS_TONE,
  formatStatusLabel,
  ORDER_LINE_STATUS_TONE,
  ORDER_STATUS_TONE,
  PRIORITY_TONE,
} from './orderStatus.js';

function OrderLifecycleStepper({
  status,
  allowPartial,
}: {
  status: OutboundOrderStatus;
  allowPartial: boolean;
}) {
  const steps = [
    { key: 'draft', label: '1. Draft', desc: 'Order intake & editing' },
    { key: 'confirmed', label: '2. Confirmed', desc: 'Locked for allocation' },
    {
      key: 'allocated',
      label: '3. Allocated',
      desc:
        status === 'partially_allocated'
          ? `Partial (${allowPartial ? 'release allowed' : 'all-or-nothing blocked'})`
          : status === 'backordered'
            ? 'Backordered (0 reserved)'
            : 'Stock reserved',
    },
    { key: 'released_to_picking', label: '4. Released', desc: 'Active in WH-09 Picking' },
  ];

  const getStepState = (stepKey: string): 'done' | 'current' | 'pending' | 'warning' => {
    if (status === 'cancelled') return 'pending';
    if (status === 'released_to_picking') return 'done';
    if (status === 'allocated') {
      if (stepKey === 'released_to_picking') return 'pending';
      return stepKey === 'allocated' ? 'current' : 'done';
    }
    if (status === 'partially_allocated' || status === 'backordered') {
      if (stepKey === 'released_to_picking') return 'pending';
      if (stepKey === 'allocated') return 'warning';
      return 'done';
    }
    if (status === 'confirmed') {
      if (stepKey === 'draft') return 'done';
      if (stepKey === 'confirmed') return 'current';
      return 'pending';
    }
    if (status === 'draft') {
      return stepKey === 'draft' ? 'current' : 'pending';
    }
    return 'pending';
  };

  return (
    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: '8px', padding: '12px', background: '#f8fafc', borderRadius: '8px', border: '1px solid #e2e8f0' }}>
      {steps.map((s) => {
        const state = getStepState(s.key);
        const bg =
          state === 'done'
            ? '#ecfdf5'
            : state === 'current'
              ? '#eff6ff'
              : state === 'warning'
                ? '#fffbeb'
                : '#f1f5f9';
        const borderColor =
          state === 'done'
            ? '#10b981'
            : state === 'current'
              ? '#3b82f6'
              : state === 'warning'
                ? '#f59e0b'
                : '#cbd5e1';
        const textColor =
          state === 'done'
            ? '#065f46'
            : state === 'current'
              ? '#1e40af'
              : state === 'warning'
                ? '#92400e'
                : '#64748b';

        return (
          <div
            key={s.key}
            style={{
              padding: '8px 12px',
              borderRadius: '6px',
              background: bg,
              borderLeft: `4px solid ${borderColor}`,
            }}
          >
            <div style={{ fontWeight: 600, fontSize: '13px', color: textColor }}>{s.label}</div>
            <div style={{ fontSize: '11px', color: '#64748b', marginTop: '2px' }}>{s.desc}</div>
          </div>
        );
      })}
    </div>
  );
}

export function OrderDetailPage() {
  const { orderId = '' } = useParams<{ orderId: string }>();
  const { user, hasAnyRole } = useAuth();
  const { pushToast } = useToast();
  const canManage = hasAnyRole(WH08_MANAGE_ROLES);
  const canApprove = hasAnyRole(WH08_APPROVE_ROLES);

  const [detail, setDetail] = useState<OutboundOrderDetail | null>(null);
  const [events, setEvents] = useState<ReservationEvent[]>([]);
  const [shortages, setShortages] = useState<AllocateOrderResult['needsReplenishment']>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const [editOpen, setEditOpen] = useState(false);
  const [editPriority, setEditPriority] = useState<OutboundOrderPriority>('normal');
  const [editAllowPartial, setEditAllowPartial] = useState(true);
  const [editNotes, setEditNotes] = useState('');

  const [cancelOpen, setCancelOpen] = useState(false);
  const [cancelReason, setCancelReason] = useState('');

  const [overrideTarget, setOverrideTarget] = useState<{ lineId: string; mode: 'request' | 'approve' } | null>(null);
  const [overrideReason, setOverrideReason] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [orderData, eventData] = await Promise.all([
        getOrderDetail(orderId),
        listReservationEvents({ orderId, page: 1, pageSize: 50 }),
      ]);
      setDetail(orderData);
      setEvents(eventData.items);
      setEditPriority(orderData.order.priority);
      setEditAllowPartial(orderData.order.allowPartialAllocation);
      setEditNotes(orderData.order.shippingNotes ?? '');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load outbound order.');
    } finally {
      setLoading(false);
    }
  }, [orderId]);

  useEffect(() => {
    void load();
  }, [load]);

  const runAction = async (label: string, fn: () => Promise<void>) => {
    setBusy(true);
    try {
      await fn();
      pushToast({ title: `${label} succeeded`, tone: 'success' });
      await load();
    } catch (err) {
      pushToast({
        title: `${label} failed`,
        description: err instanceof Error ? err.message : 'Request failed.',
        tone: 'danger',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleEditSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!detail) return;
    await runAction('Update order', async () => {
      await updateOrder(detail.order.id, {
        priority: editPriority,
        allowPartialAllocation: editAllowPartial,
        shippingNotes: editNotes.trim() ? editNotes.trim() : null,
        version: detail.order.version,
      });
      setEditOpen(false);
    });
  };

  const handleCancelSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!detail) return;
    await runAction('Cancel order', async () => {
      await cancelOrder(detail.order.id, {
        cancelReason: cancelReason.trim(),
        version: detail.order.version,
      });
      setCancelOpen(false);
      setCancelReason('');
    });
  };

  const handleOverrideSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!detail || !overrideTarget) return;
    const { lineId, mode } = overrideTarget;
    await runAction(
      mode === 'request' ? 'Request shelf-life override' : 'Approve shelf-life override',
      async () => {
        if (mode === 'request') {
          await requestShelfLifeOverride(detail.order.id, lineId, { reason: overrideReason.trim() });
        } else {
          await approveShelfLifeOverride(detail.order.id, lineId, { reason: overrideReason.trim() });
        }
        setOverrideTarget(null);
        setOverrideReason('');
      },
    );
  };

  const order = detail?.order;
  const isTerminalOrReleased = order ? order.status === 'released_to_picking' || order.status === 'cancelled' : true;
  const canEdit = Boolean(canManage && order && (order.status === 'draft' || order.status === 'confirmed'));
  const canConfirm = Boolean(canManage && order && order.status === 'draft');
  const canAllocate = Boolean(
    canManage && order && ['confirmed', 'partially_allocated', 'backordered'].includes(order.status),
  );
  const canUnallocate = Boolean(
    canManage && order && ['allocated', 'partially_allocated', 'backordered'].includes(order.status),
  );
  const canRelease = Boolean(
    canManage &&
    order &&
    (order.status === 'allocated' || (order.status === 'partially_allocated' && order.allowPartialAllocation)),
  );
  const canCancel = Boolean(canManage && order && !isTerminalOrReleased);

  const lineColumns: ColumnDef<OutboundOrderLine>[] = [
    { key: 'lineNumber', header: '#', render: (r) => r.lineNumber },
    { key: 'sku', header: 'SKU', render: (r) => r.skuCode ?? r.productId.slice(0, 8) },
    { key: 'uom', header: 'Ordered', render: (r) => `${r.orderedQty} ${r.orderedUomCode}` },
    { key: 'orderedBaseQty', header: 'Ordered (Base)', render: (r) => r.orderedBaseQty },
    { key: 'allocatedBaseQty', header: 'Allocated (Base)', render: (r) => r.allocatedBaseQty },
    {
      key: 'lineStatus',
      header: 'Line Status',
      render: (r) => <StatusBadge tone={ORDER_LINE_STATUS_TONE[r.lineStatus]}>{formatStatusLabel(r.lineStatus)}</StatusBadge>,
    },
    {
      key: 'override',
      header: 'Shelf-Life Override',
      render: (r) => {
        if (r.shelfLifeOverrideApprovedBy) {
          return <StatusBadge tone="success">Approved</StatusBadge>;
        }
        if (r.shelfLifeOverrideRequestedBy) {
          const isSelf = r.shelfLifeOverrideRequestedBy === user?.id;
          return (
            <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
              <StatusBadge tone="warning">Pending Approval</StatusBadge>
              {canApprove && !isTerminalOrReleased && !isSelf ? (
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() => setOverrideTarget({ lineId: r.id, mode: 'approve' })}
                >
                  Approve Override
                </Button>
              ) : null}
              {isSelf && !isTerminalOrReleased ? (
                <span style={{ fontSize: '12px', color: '#64748b' }}>Self-approval blocked</span>
              ) : null}
            </div>
          );
        }
        if (canManage && !isTerminalOrReleased) {
          return (
            <Button
              size="sm"
              variant="secondary"
              onClick={() => setOverrideTarget({ lineId: r.id, mode: 'request' })}
            >
              Request Override
            </Button>
          );
        }
        return 'None';
      },
    },
  ];

  const allocationColumns: ColumnDef<OrderAllocation>[] = [
    { key: 'location', header: 'Location', render: (r) => r.locationCode ?? r.locationId.slice(0, 8) },
    { key: 'batch', header: 'Batch / Serial', render: (r) => r.serialNumber ?? r.batchNumber ?? '—' },
    { key: 'expiry', header: 'Expiry', render: (r) => r.expiryDate ?? '—' },
    { key: 'allocatedBaseQty', header: 'Allocated', render: (r) => r.allocatedBaseQty },
    { key: 'pickedBaseQty', header: 'Picked', render: (r) => r.pickedBaseQty },
    {
      key: 'status',
      header: 'Status',
      render: (r) => <StatusBadge tone={ALLOCATION_STATUS_TONE[r.status]}>{formatStatusLabel(r.status)}</StatusBadge>,
    },
  ];

  const eventColumns: ColumnDef<ReservationEvent>[] = [
    { key: 'eventNumber', header: 'Event #', render: (r) => r.eventNumber },
    {
      key: 'eventType',
      header: 'Type',
      render: (r) => (
        <StatusBadge tone={r.eventType === 'allocate' ? 'info' : 'warning'}>{formatStatusLabel(r.eventType)}</StatusBadge>
      ),
    },
    {
      key: 'qtyDeltaBase',
      header: 'Delta',
      render: (r) => (r.qtyDeltaBase > 0 ? `+${r.qtyDeltaBase}` : String(r.qtyDeltaBase)),
    },
    { key: 'reservedAfterBase', header: 'Reserved After', render: (r) => r.reservedAfterBase },
    { key: 'actorRole', header: 'Role', render: (r) => formatStatusLabel(r.actorRole) },
    { key: 'reasonNotes', header: 'Notes', render: (r) => r.reasonNotes ?? '—' },
    { key: 'createdAt', header: 'Timestamp', render: (r) => new Date(r.createdAt).toLocaleString() },
  ];

  return (
    <AppShell
      title={order ? `Order ${order.orderNumber}` : 'Order Detail'}
      subtitle={order ? `Reference: ${order.orderReference}` : 'Outbound order lifecycle & stock reservations'}
      breadcrumbs={[
        { label: 'Operations' },
        { label: 'Order & Fulfillment', href: '/orders' },
        { label: order?.orderNumber ?? 'Detail' },
      ]}
      headerActions={
        <Button variant="secondary" size="sm" onClick={() => void load()}>
          Refresh
        </Button>
      }
    >
      {loading ? (
        <LoadingState message="Loading outbound order detail..." />
      ) : error || !detail || !order ? (
        <ErrorState
          title="Unable to load outbound order"
          description={error ?? 'Order not found.'}
          actionLabel="Retry"
          onAction={() => void load()}
        />
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
          <OrderLifecycleStepper status={order.status} allowPartial={order.allowPartialAllocation} />

          {order.status === 'released_to_picking' && (
            <div
              style={{
                display: 'flex',
                flexWrap: 'wrap',
                justifyContent: 'space-between',
                alignItems: 'center',
                gap: '12px',
                padding: 'var(--space-3) var(--space-4)',
                background: 'var(--color-primary-subtle)',
                borderRadius: 'var(--radius-lg)',
                border: '1px solid var(--color-border)',
              }}
            >
              <div>
                <strong style={{ color: 'var(--color-primary)' }}>Order Released to Picking</strong>
                <div style={{ fontSize: 'var(--text-xs)', color: 'var(--color-text-secondary)', marginTop: '2px' }}>
                  Stock reservations are committed. Materialize and execute pick tasks in WH-09 Picking Execution.
                </div>
              </div>
              <Link to="/picking">
                <Button size="sm">Go to Picking Execution →</Button>
              </Link>
            </div>
          )}

          {(order.status === 'partially_allocated' || order.status === 'backordered' || shortages.length > 0) && (
            <Alert
              tone="warning"
              title={
                order.status === 'backordered'
                  ? 'Order Backordered — Zero Stock Reserved'
                  : 'Partial Allocation — Stock Shortage'
              }
            >
              <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                <div>
                  {order.status === 'backordered'
                    ? 'No eligible stock was found in warehouse bins for this order. Receive new inventory via WH-04 or transfer stock via WH-07, then re-allocate.'
                    : `Only partial quantities could be allocated from available warehouse bins (${detail.lines.filter((l) => l.allocatedBaseQty < l.orderedBaseQty).length} short line(s)).`}
                </div>
                {detail.lines.some((l) => l.allocatedBaseQty < l.orderedBaseQty) && (
                  <div style={{ fontSize: '13px', marginTop: '4px' }}>
                    <strong>Short Lines:</strong>
                    <ul style={{ margin: '4px 0 0 16px', padding: 0 }}>
                      {detail.lines
                        .filter((l) => l.allocatedBaseQty < l.orderedBaseQty)
                        .map((sl) => (
                          <li key={sl.id}>
                            Line #{sl.lineNumber} ({sl.skuCode ?? sl.productId.slice(0, 8)}): Ordered{' '}
                            {sl.orderedBaseQty} {sl.baseUom}, Allocated {sl.allocatedBaseQty} {sl.baseUom}{' '}
                            (Short: {Math.round((sl.orderedBaseQty - sl.allocatedBaseQty) * 10000) / 10000}{' '}
                            {sl.baseUom})
                          </li>
                        ))}
                    </ul>
                  </div>
                )}
                <div style={{ fontSize: '12px', fontWeight: 500, marginTop: '4px' }}>
                  {order.allowPartialAllocation
                    ? '✓ "Allow Partial Allocation" is enabled. You can release this partial order to picking now, or await replenishment.'
                    : '⚠️ "Allow Partial Allocation" is disabled (all-or-nothing). Release to picking is BLOCKED until all lines are fully allocated.'}
                </div>
              </div>
            </Alert>
          )}

          <Card>
            <CardHeader
              title="Order Summary"
              actions={
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px' }}>
                  {canEdit ? (
                    <Button size="sm" variant="secondary" disabled={busy} onClick={() => setEditOpen(true)}>
                      Edit Order
                    </Button>
                  ) : null}
                  {canConfirm ? (
                    <Button
                      size="sm"
                      disabled={busy}
                      onClick={() =>
                        void runAction('Confirm order', async () => {
                          await confirmOrder(order.id, { version: order.version });
                        })
                      }
                    >
                      Confirm Order
                    </Button>
                  ) : null}
                  {canAllocate ? (
                    <Button
                      size="sm"
                      disabled={busy}
                      onClick={() =>
                        void runAction('Allocate stock', async () => {
                          const res = await allocateOrder(order.id, { version: order.version });
                          setShortages(res.needsReplenishment);
                        })
                      }
                    >
                      Allocate Stock
                    </Button>
                  ) : null}
                  {canUnallocate ? (
                    <Button
                      size="sm"
                      variant="secondary"
                      disabled={busy}
                      onClick={() =>
                        void runAction('Unallocate order', async () => {
                          await unallocateOrder(order.id, { version: order.version });
                          setShortages([]);
                        })
                      }
                    >
                      Unallocate
                    </Button>
                  ) : null}
                  {canRelease ? (
                    <Button
                      size="sm"
                      disabled={busy}
                      onClick={() =>
                        void runAction('Release to picking', async () => {
                          await releaseOrderToPicking(order.id, { version: order.version });
                        })
                      }
                    >
                      Release to Picking
                    </Button>
                  ) : null}
                  {canCancel ? (
                    <Button size="sm" variant="danger" disabled={busy} onClick={() => setCancelOpen(true)}>
                      Cancel Order
                    </Button>
                  ) : null}
                </div>
              }
            />
            <CardBody>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: '12px' }}>
                <div>
                  <div className="ops-muted">Status</div>
                  <StatusBadge tone={ORDER_STATUS_TONE[order.status]}>{formatStatusLabel(order.status)}</StatusBadge>
                </div>
                <div>
                  <div className="ops-muted">Priority</div>
                  <StatusBadge tone={PRIORITY_TONE[order.priority]}>{formatStatusLabel(order.priority)}</StatusBadge>
                </div>
                <div>
                  <div className="ops-muted">Warehouse</div>
                  <div>{order.warehouseCode ?? order.warehouseId}</div>
                </div>
                <div>
                  <div className="ops-muted">Client</div>
                  <div>{order.clientCode ?? order.clientId}</div>
                </div>
                <div>
                  <div className="ops-muted">Partial Allocation</div>
                  <div>{order.allowPartialAllocation ? 'Allowed' : 'All-or-Nothing'}</div>
                </div>
                <div>
                  <div className="ops-muted">Version</div>
                  <div>v{order.version}</div>
                </div>
                {order.shippingNotes ? (
                  <div>
                    <div className="ops-muted">Shipping Notes</div>
                    <div>{order.shippingNotes}</div>
                  </div>
                ) : null}
                {order.cancelReason ? (
                  <div>
                    <div className="ops-muted">Cancel Reason</div>
                    <div>{order.cancelReason}</div>
                  </div>
                ) : null}
              </div>
            </CardBody>
          </Card>

          <Card>
            <CardHeader title={`Order Lines (${detail.lines.length})`} />
            <CardBody>
              <DataTable columns={lineColumns} rows={detail.lines} getRowKey={(r) => r.id} />
            </CardBody>
          </Card>

          <Card>
            <CardHeader title={`Allocations (${detail.allocations.length})`} />
            <CardBody>
              {detail.allocations.length === 0 ? (
                <EmptyState
                  title="No allocations yet"
                  description="Confirm and allocate the order to reserve picking-eligible stock."
                />
              ) : (
                <DataTable columns={allocationColumns} rows={detail.allocations} getRowKey={(r) => r.id} />
              )}
            </CardBody>
          </Card>

          <Card>
            <CardHeader title={`Reservation Audit Events (${events.length})`} />
            <CardBody>
              {events.length === 0 ? (
                <EmptyState
                  title="No reservation events yet"
                  description="Immutable reservation events will appear here after allocation or release."
                />
              ) : (
                <DataTable columns={eventColumns} rows={events} getRowKey={(r) => r.id} />
              )}
            </CardBody>
          </Card>
        </div>
      )}

      {canEdit ? (
        <Drawer open={editOpen} title="Edit Outbound Order" onClose={() => setEditOpen(false)}>
          <form onSubmit={(e) => void handleEditSubmit(e)} style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
            <FormField id="wh08-edit-priority" label="Priority">
              <Select
                id="wh08-edit-priority"
                value={editPriority}
                onChange={(e) => setEditPriority(e.target.value as OutboundOrderPriority)}
                options={[
                  { value: 'normal', label: 'Normal' },
                  { value: 'high', label: 'High' },
                  { value: 'urgent', label: 'Urgent' },
                ]}
              />
            </FormField>
            <Checkbox
              label="Allow Partial Allocation"
              checked={editAllowPartial}
              onChange={(e) => setEditAllowPartial(e.target.checked)}
            />
            <FormField id="wh08-edit-notes" label="Shipping Notes">
              <Textarea id="wh08-edit-notes" value={editNotes} onChange={(e) => setEditNotes(e.target.value)} rows={3} />
            </FormField>
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px' }}>
              <Button type="button" variant="secondary" onClick={() => setEditOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" disabled={busy}>
                Save Changes
              </Button>
            </div>
          </form>
        </Drawer>
      ) : null}

      {canCancel ? (
        <Drawer open={cancelOpen} title="Cancel Outbound Order" onClose={() => setCancelOpen(false)}>
          <form onSubmit={(e) => void handleCancelSubmit(e)} style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
            <FormField id="wh08-cancel-reason" label="Cancellation Reason" required>
              <Textarea
                id="wh08-cancel-reason"
                value={cancelReason}
                onChange={(e) => setCancelReason(e.target.value)}
                rows={3}
                minLength={3}
                required
              />
            </FormField>
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px' }}>
              <Button type="button" variant="secondary" onClick={() => setCancelOpen(false)}>
                Keep Order
              </Button>
              <Button type="submit" variant="danger" disabled={busy}>
                Confirm Cancellation
              </Button>
            </div>
          </form>
        </Drawer>
      ) : null}

      <Drawer
        open={Boolean(overrideTarget)}
        title={overrideTarget?.mode === 'approve' ? 'Approve Shelf-Life Override' : 'Request Shelf-Life Override'}
        onClose={() => setOverrideTarget(null)}
      >
        <form onSubmit={(e) => void handleOverrideSubmit(e)} style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
          <FormField id="wh08-override-reason" label="Override Reason" required>
            <Textarea
              id="wh08-override-reason"
              value={overrideReason}
              onChange={(e) => setOverrideReason(e.target.value)}
              rows={3}
              minLength={3}
              required
            />
          </FormField>
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px' }}>
            <Button type="button" variant="secondary" onClick={() => setOverrideTarget(null)}>
              Cancel
            </Button>
            <Button type="submit" disabled={busy}>
              {overrideTarget?.mode === 'approve' ? 'Approve Override' : 'Submit Request'}
            </Button>
          </div>
        </form>
      </Drawer>
    </AppShell>
  );
}
