import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import {
  WH08_MANAGE_ROLES,
  type OutboundOrder,
  type OutboundOrderPriority,
  type OutboundOrderStatus,
  type PaginationMeta,
  type ReservationEvent,
} from '@ops/contracts';
import {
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
  Input,
  LoadingState,
  Pagination,
  Select,
  StatusBadge,
  Textarea,
  useToast,
  type ColumnDef,
} from '@ops/ui';
import { useAuth } from '../../app/AuthContext.js';
import { ClientLookup, ProductLookup, WarehouseLookup } from '../../components/EntityLookups.js';
import { AppShell } from '../../layouts/AppShell.js';
import { listInventoryBalances } from '../../services/wh06Client.js';
import {
  allocateOrder,
  createOrder,
  listOrders,
  listReservationEvents,
  releaseOrderToPicking,
} from '../../services/wh08Client.js';
import { formatStatusLabel, ORDER_STATUS_TONE, PRIORITY_TONE } from './orderStatus.js';

function LineStockIndicator({
  warehouseId,
  productId,
  orderedQty,
}: {
  warehouseId: string;
  productId: string;
  orderedQty: string;
}) {
  const [stockInfo, setStockInfo] = useState<{
    available: number;
    onHand: number;
    reserved: number;
    uom: string;
  } | null>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!warehouseId || !productId) {
      setStockInfo(null);
      return;
    }
    let cancelled = false;
    setLoading(true);
    listInventoryBalances({ warehouseId, productId, positiveOnly: true })
      .then((res) => {
        if (cancelled) return;
        const items = res.items ?? [];
        const available = items.reduce((acc, b) => acc + (b.availableQtyBase ?? 0), 0);
        const onHand = items.reduce((acc, b) => acc + (b.onHandQtyBase ?? 0), 0);
        const reserved = items.reduce((acc, b) => acc + (b.reservedQtyBase ?? 0), 0);
        const uom = items[0]?.baseUom ?? 'unit';
        setStockInfo({
          available: Math.round(available * 10000) / 10000,
          onHand: Math.round(onHand * 10000) / 10000,
          reserved: Math.round(reserved * 10000) / 10000,
          uom,
        });
      })
      .catch(() => {
        if (!cancelled) setStockInfo(null);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [warehouseId, productId]);

  if (!warehouseId || !productId) return null;
  if (loading) {
    return <div style={{ fontSize: '12px', color: '#64748b', marginTop: '4px' }}>Checking warehouse stock...</div>;
  }
  if (!stockInfo) return null;

  const qty = Number(orderedQty) || 0;
  const isShort = qty > stockInfo.available;

  return (
    <div style={{ marginTop: '6px', fontSize: '12px', padding: '6px 8px', borderRadius: '4px', background: isShort ? '#fef2f2' : '#f0fdf4', border: `1px solid ${isShort ? '#fecaca' : '#bbf7d0'}` }}>
      <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
        <span
          style={{
            fontWeight: 600,
            color: stockInfo.available > 0 ? '#166534' : '#991b1b',
          }}
        >
          Warehouse Stock: {stockInfo.available} {stockInfo.uom} available
        </span>
        <span style={{ color: '#64748b' }}>
          ({stockInfo.onHand} on hand, {stockInfo.reserved} reserved)
        </span>
      </div>
      {isShort && (
        <div style={{ color: '#b91c1c', fontWeight: 500, marginTop: '2px' }}>
          ⚠️ Requested quantity ({qty}) exceeds available stock ({stockInfo.available} {stockInfo.uom}). Line may backorder or partially allocate.
        </div>
      )}
    </div>
  );
}

type ActiveTab = 'orders' | 'events';

const EMPTY_PAGINATION: PaginationMeta = {
  page: 1,
  pageSize: 25,
  totalItems: 0,
  totalPages: 1,
  hasNextPage: false,
  hasPreviousPage: false,
};

const STATUS_OPTIONS = [
  { value: '', label: 'All Statuses' },
  { value: 'draft', label: 'Draft' },
  { value: 'confirmed', label: 'Confirmed' },
  { value: 'allocated', label: 'Allocated' },
  { value: 'partially_allocated', label: 'Partially Allocated' },
  { value: 'backordered', label: 'Backordered' },
  { value: 'released_to_picking', label: 'Released to Picking' },
  { value: 'cancelled', label: 'Cancelled' },
];

const PRIORITY_OPTIONS = [
  { value: '', label: 'All Priorities' },
  { value: 'normal', label: 'Normal' },
  { value: 'high', label: 'High' },
  { value: 'urgent', label: 'Urgent' },
];

export function OrdersWorkspacePage() {
  const { user, hasAnyRole } = useAuth();
  const { pushToast } = useToast();
  const canManage = hasAnyRole(WH08_MANAGE_ROLES);

  const [tab, setTab] = useState<ActiveTab>('orders');
  const [orders, setOrders] = useState<OutboundOrder[]>([]);
  const [ordersPagination, setOrdersPagination] = useState<PaginationMeta>(EMPTY_PAGINATION);
  const [events, setEvents] = useState<ReservationEvent[]>([]);
  const [eventsPagination, setEventsPagination] = useState<PaginationMeta>(EMPTY_PAGINATION);

  const [warehouseFilter, setWarehouseFilter] = useState<string>(
    user && !user.hasGlobalWarehouseAccess && user.warehouseIds.length === 1 ? user.warehouseIds[0]! : '',
  );
  const [statusFilter, setStatusFilter] = useState<string>('');
  const [priorityFilter, setPriorityFilter] = useState<string>('');
  const [searchTerm, setSearchTerm] = useState<string>('');
  const [page, setPage] = useState(1);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [createOpen, setCreateOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [formWarehouseId, setFormWarehouseId] = useState(
    user && !user.hasGlobalWarehouseAccess && user.warehouseIds[0] ? user.warehouseIds[0] : '',
  );
  const [formClientId, setFormClientId] = useState('');
  const [formReference, setFormReference] = useState('');
  const [formPriority, setFormPriority] = useState<OutboundOrderPriority>('normal');
  const [formAllowPartial, setFormAllowPartial] = useState(true);
  const [formShippingNotes, setFormShippingNotes] = useState('');
  const [formLines, setFormLines] = useState<Array<{ productId: string; orderedQty: string; orderedUomCode: string }>>([
    { productId: '', orderedQty: '1', orderedUomCode: '' },
  ]);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      if (tab === 'orders') {
        const res = await listOrders({
          page,
          pageSize: 25,
          ...(warehouseFilter ? { warehouseId: warehouseFilter } : {}),
          ...(statusFilter ? { status: statusFilter as OutboundOrderStatus } : {}),
          ...(priorityFilter ? { priority: priorityFilter as OutboundOrderPriority } : {}),
          ...(searchTerm.trim() ? { search: searchTerm.trim() } : {}),
        });
        setOrders(res.items);
        setOrdersPagination(res.pagination);
      } else {
        const res = await listReservationEvents({
          page,
          pageSize: 25,
          ...(warehouseFilter ? { warehouseId: warehouseFilter } : {}),
        });
        setEvents(res.items);
        setEventsPagination(res.pagination);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load order & fulfillment data.');
    } finally {
      setLoading(false);
    }
  }, [tab, page, warehouseFilter, statusFilter, priorityFilter, searchTerm]);

  useEffect(() => {
    void load();
  }, [load]);

  const handleCreateOrder = async (e: FormEvent) => {
    e.preventDefault();
    if (!canManage) return;
    setSubmitting(true);
    try {
      const created = await createOrder({
        warehouseId: formWarehouseId.trim(),
        clientId: formClientId.trim(),
        orderReference: formReference.trim(),
        priority: formPriority,
        allowPartialAllocation: formAllowPartial,
        ...(formShippingNotes.trim() ? { shippingNotes: formShippingNotes.trim() } : {}),
        lines: formLines.map((l) => ({
          productId: l.productId.trim(),
          orderedQty: Number(l.orderedQty),
          ...(l.orderedUomCode.trim()
            ? { orderedUomCode: l.orderedUomCode.trim() as 'unit' | 'kg' | 'litre' | 'inner_pack' | 'carton' | 'pallet' }
            : {}),
        })),
      });
      pushToast({
        title: `Order ${created.order.orderNumber} created`,
        tone: 'success',
      });
      setCreateOpen(false);
      setFormReference('');
      setFormShippingNotes('');
      setFormLines([{ productId: '', orderedQty: '1', orderedUomCode: '' }]);
      await load();
    } catch (err) {
      pushToast({
        title: 'Create order failed',
        description: err instanceof Error ? err.message : 'Unable to create order.',
        tone: 'danger',
      });
    } finally {
      setSubmitting(false);
    }
  };

  const handleAllocateAndRelease = async (row: OutboundOrder) => {
    try {
      let current = row;
      if (['draft', 'pending_allocation', 'partially_allocated'].includes(current.status)) {
        const res = await allocateOrder(current.id, { version: current.version });
        current = res.order;
      }
      if (current.status === 'allocated' || current.status === 'partially_allocated') {
        await releaseOrderToPicking(current.id, { version: current.version });
        pushToast({
          tone: 'success',
          title: `${row.orderNumber} allocated & released`,
          description: 'Ready for picking in WH-09.',
        });
      } else {
        pushToast({
          tone: 'info',
          title: `${row.orderNumber} allocation updated`,
          description: `Current status: ${current.status.replace(/_/g, ' ')}.`,
        });
      }
      await load();
    } catch (err) {
      pushToast({
        tone: 'danger',
        title: 'Allocate & Release failed',
        description: err instanceof Error ? err.message : 'Unable to process order.',
      });
    }
  };

  const orderColumns: ColumnDef<OutboundOrder>[] = [
    {
      key: 'orderNumber',
      header: 'Order #',
      render: (row) => (
        <Link className="ops-link" to={`/orders/${row.id}`}>
          {row.orderNumber}
        </Link>
      ),
    },
    {
      key: 'orderReference',
      header: 'Reference',
      render: (row) => row.orderReference,
    },
    {
      key: 'warehouse',
      header: 'Warehouse',
      render: (row) => row.warehouseCode ?? row.warehouseId.slice(0, 8),
    },
    {
      key: 'client',
      header: 'Client',
      render: (row) => row.clientCode ?? row.clientId.slice(0, 8),
    },
    {
      key: 'priority',
      header: 'Priority',
      render: (row) => <StatusBadge tone={PRIORITY_TONE[row.priority]}>{formatStatusLabel(row.priority)}</StatusBadge>,
    },
    {
      key: 'status',
      header: 'Status',
      render: (row) => <StatusBadge tone={ORDER_STATUS_TONE[row.status]}>{formatStatusLabel(row.status)}</StatusBadge>,
    },
    {
      key: 'partial',
      header: 'Partial Allowed',
      render: (row) => (row.allowPartialAllocation ? 'Yes' : 'No'),
    },
    {
      key: 'updatedAt',
      header: 'Updated',
      render: (row) => new Date(row.updatedAt).toLocaleString(),
    },
    ...(canManage
      ? [
          {
            key: 'actions',
            header: 'Actions',
            render: (row: OutboundOrder) =>
              ['draft', 'pending_allocation', 'partially_allocated', 'allocated'].includes(row.status) ? (
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() => void handleAllocateAndRelease(row)}
                >
                  {row.status === 'allocated' ? 'Release to Pick' : 'Allocate & Release'}
                </Button>
              ) : null,
          },
        ]
      : []),
  ];

  const eventColumns: ColumnDef<ReservationEvent>[] = [
    {
      key: 'eventNumber',
      header: 'Event #',
      render: (row) => row.eventNumber,
    },
    {
      key: 'orderId',
      header: 'Order',
      render: (row) => (
        <Link className="ops-link" to={`/orders/${row.orderId}`}>
          {row.orderId.slice(0, 8)}…
        </Link>
      ),
    },
    {
      key: 'eventType',
      header: 'Type',
      render: (row) => (
        <StatusBadge tone={row.eventType === 'allocate' ? 'info' : 'warning'}>
          {formatStatusLabel(row.eventType)}
        </StatusBadge>
      ),
    },
    {
      key: 'qtyDeltaBase',
      header: 'Qty Delta',
      render: (row) => (row.qtyDeltaBase > 0 ? `+${row.qtyDeltaBase}` : String(row.qtyDeltaBase)),
    },
    {
      key: 'reservedAfterBase',
      header: 'Reserved After',
      render: (row) => String(row.reservedAfterBase),
    },
    {
      key: 'actorRole',
      header: 'Actor Role',
      render: (row) => formatStatusLabel(row.actorRole),
    },
    {
      key: 'reasonNotes',
      header: 'Notes',
      render: (row) => row.reasonNotes ?? '—',
    },
    {
      key: 'createdAt',
      header: 'Timestamp',
      render: (row) => new Date(row.createdAt).toLocaleString(),
    },
  ];

  return (
    <AppShell
      title="Order & Fulfillment"
      subtitle="Outbound order intake, stock allocation, shelf-life override governance, and release to picking."
      breadcrumbs={[{ label: 'Operations' }, { label: 'Order & Fulfillment' }]}
      headerActions={
        <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
          {!canManage && <StatusBadge tone="neutral" withDot={false}>Read-Only</StatusBadge>}
          <Button variant="secondary" size="sm" onClick={() => void load()}>
            Refresh
          </Button>
          {canManage ? (
            <Button size="sm" onClick={() => setCreateOpen(true)}>
              Create Order
            </Button>
          ) : null}
        </div>
      }
    >
      <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
        <div style={{ display: 'flex', gap: '8px' }}>
          <Button
            variant={tab === 'orders' ? 'primary' : 'secondary'}
            size="sm"
            onClick={() => {
              setTab('orders');
              setPage(1);
            }}
          >
            Outbound Orders
          </Button>
          <Button
            variant={tab === 'events' ? 'primary' : 'secondary'}
            size="sm"
            onClick={() => {
              setTab('events');
              setPage(1);
            }}
          >
            Reservation Audit Events
          </Button>
        </div>

        <Card>
          <CardHeader title="Filters" />
          <CardBody>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '16px', alignItems: 'flex-start' }}>
              {user && !user.hasGlobalWarehouseAccess && user.warehouseIds.length > 0 ? (
                <FormField id="wh08-filter-wh-scope" label="Warehouse Scope">
                  <Select
                    id="wh08-filter-wh-scope"
                    value={warehouseFilter}
                    onChange={(e) => {
                      setWarehouseFilter(e.target.value);
                      setPage(1);
                    }}
                    options={[
                      ...(user.warehouseIds.length > 1 ? [{ value: '', label: 'All Assigned Warehouses' }] : []),
                      ...user.warehouseIds.map((id) => ({ value: id, label: id })),
                    ]}
                  />
                </FormField>
              ) : (
                <div style={{ minWidth: '220px' }}>
                  <FormField id="wh08-filter-wh-id" label="Warehouse">
                    <WarehouseLookup
                      id="wh08-filter-wh-id"
                      value={warehouseFilter}
                      onChange={(val) => {
                        setWarehouseFilter(val);
                        setPage(1);
                      }}
                      emptyOptionLabel="All Warehouses"
                    />
                  </FormField>
                </div>
              )}

              {tab === 'orders' ? (
                <>
                  <div style={{ minWidth: '220px' }}>
                    <FormField id="wh08-filter-search" label="Search Orders">
                      <Input
                        id="wh08-filter-search"
                        value={searchTerm}
                        onChange={(e) => {
                          setSearchTerm(e.target.value);
                          setPage(1);
                        }}
                        placeholder="Search order # or reference..."
                      />
                    </FormField>
                  </div>
                  <FormField id="wh08-filter-status" label="Status">
                    <Select
                      id="wh08-filter-status"
                      value={statusFilter}
                      onChange={(e) => {
                        setStatusFilter(e.target.value);
                        setPage(1);
                      }}
                      options={STATUS_OPTIONS}
                    />
                  </FormField>
                  <FormField id="wh08-filter-priority" label="Priority">
                    <Select
                      id="wh08-filter-priority"
                      value={priorityFilter}
                      onChange={(e) => {
                        setPriorityFilter(e.target.value);
                        setPage(1);
                      }}
                      options={PRIORITY_OPTIONS}
                    />
                  </FormField>
                </>
              ) : null}
            </div>
          </CardBody>
        </Card>

        {loading ? (
          <LoadingState message="Loading order & fulfillment records..." />
        ) : error ? (
          <ErrorState
            title="Unable to load WH-08 data"
            description={error}
            actionLabel="Retry"
            onAction={() => void load()}
          />
        ) : tab === 'orders' ? (
          orders.length === 0 ? (
            <EmptyState
              title="No outbound orders found"
              description="No outbound orders match your current warehouse scope and filters."
            />
          ) : (
            <Card>
              <CardHeader title={`Outbound Orders (${ordersPagination.totalItems})`} />
              <CardBody>
                <DataTable columns={orderColumns} rows={orders} getRowKey={(r) => r.id} />
                <div style={{ marginTop: '12px' }}>
                  <Pagination
                    page={ordersPagination.page}
                    totalPages={ordersPagination.totalPages}
                    totalItems={ordersPagination.totalItems}
                    onPageChange={setPage}
                  />
                </div>
              </CardBody>
            </Card>
          )
        ) : events.length === 0 ? (
          <EmptyState
            title="No reservation events found"
            description="Reservation audit events appear here when stock is allocated or released."
          />
        ) : (
          <Card>
            <CardHeader title={`Reservation Events (${eventsPagination.totalItems})`} />
            <CardBody>
              <DataTable columns={eventColumns} rows={events} getRowKey={(r) => r.id} />
              <div style={{ marginTop: '12px' }}>
                <Pagination
                  page={eventsPagination.page}
                  totalPages={eventsPagination.totalPages}
                  totalItems={eventsPagination.totalItems}
                  onPageChange={setPage}
                />
              </div>
            </CardBody>
          </Card>
        )}
      </div>

      {canManage ? (
        <Drawer open={createOpen} title="Create Outbound Order" onClose={() => setCreateOpen(false)}>
          <form onSubmit={(e) => void handleCreateOrder(e)} style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
            <FormField id="wh08-create-wh" label="Warehouse" required>
              <WarehouseLookup
                id="wh08-create-wh"
                ariaLabel="Order Warehouse"
                clientId={formClientId || undefined}
                value={formWarehouseId}
                onChange={(val) => setFormWarehouseId(val)}
                required
              />
            </FormField>
            <FormField id="wh08-create-client" label="Client" required>
              <ClientLookup
                id="wh08-create-client"
                warehouseId={formWarehouseId || undefined}
                value={formClientId}
                onChange={(val) => setFormClientId(val)}
                required
              />
            </FormField>
            <FormField id="wh08-create-ref" label="Order Reference" required>
              <Input
                id="wh08-create-ref"
                value={formReference}
                onChange={(e) => setFormReference(e.target.value)}
                placeholder="Customer PO / Reference"
                required
              />
            </FormField>
            <FormField id="wh08-create-priority" label="Priority">
              <Select
                id="wh08-create-priority"
                value={formPriority}
                onChange={(e) => setFormPriority(e.target.value as OutboundOrderPriority)}
                options={[
                  { value: 'normal', label: 'Normal' },
                  { value: 'high', label: 'High' },
                  { value: 'urgent', label: 'Urgent' },
                ]}
              />
            </FormField>
            <Checkbox
              label="Allow Partial Allocation"
              checked={formAllowPartial}
              onChange={(e) => setFormAllowPartial(e.target.checked)}
            />
            <FormField id="wh08-create-notes" label="Shipping Notes">
              <Textarea
                id="wh08-create-notes"
                value={formShippingNotes}
                onChange={(e) => setFormShippingNotes(e.target.value)}
                rows={2}
              />
            </FormField>

            <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <strong>Order Lines ({formLines.length})</strong>
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  onClick={() =>
                    setFormLines((prev) => [...prev, { productId: '', orderedQty: '1', orderedUomCode: '' }])
                  }
                >
                  + Add Line
                </Button>
              </div>

              {formLines.map((line, idx) => (
                <div
                  key={idx}
                  style={{
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '8px',
                    padding: '10px',
                    border: '1px solid #e2e8f0',
                    borderRadius: '6px',
                    background: '#f8fafc',
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <span style={{ fontSize: '13px', fontWeight: 600 }}>Line #{idx + 1}</span>
                    {formLines.length > 1 && (
                      <Button
                        type="button"
                        variant="danger"
                        size="sm"
                        onClick={() => setFormLines((prev) => prev.filter((_, i) => i !== idx))}
                      >
                        Remove
                      </Button>
                    )}
                  </div>

                  <FormField id={`wh08-line-${idx}-product`} label="Product / SKU" required>
                    <ProductLookup
                      id={`wh08-line-${idx}-product`}
                      ariaLabel={`Product Line ${idx + 1}`}
                      value={line.productId}
                      onChange={(val) =>
                        setFormLines((prev) =>
                          prev.map((item, i) => (i === idx ? { ...item, productId: val } : item)),
                        )
                      }
                      clientId={formClientId || undefined}
                      required
                    />
                  </FormField>

                  <LineStockIndicator
                    warehouseId={formWarehouseId}
                    productId={line.productId}
                    orderedQty={line.orderedQty}
                  />

                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px' }}>
                    <FormField id={`wh08-line-${idx}-qty`} label="Quantity" required>
                      <Input
                        id={`wh08-line-${idx}-qty`}
                        type="number"
                        min="0.0001"
                        step="any"
                        value={line.orderedQty}
                        onChange={(e) =>
                          setFormLines((prev) =>
                            prev.map((item, i) => (i === idx ? { ...item, orderedQty: e.target.value } : item)),
                          )
                        }
                        placeholder="Qty"
                        required
                      />
                    </FormField>
                    <FormField id={`wh08-line-${idx}-uom`} label="UOM Code (Optional)">
                      <Input
                        id={`wh08-line-${idx}-uom`}
                        value={line.orderedUomCode}
                        onChange={(e) =>
                          setFormLines((prev) =>
                            prev.map((item, i) => (i === idx ? { ...item, orderedUomCode: e.target.value } : item)),
                          )
                        }
                        placeholder="e.g. unit, carton"
                      />
                    </FormField>
                  </div>
                </div>
              ))}
            </div>

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px', marginTop: '8px' }}>
              <Button type="button" variant="secondary" onClick={() => setCreateOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" disabled={submitting}>
                {submitting ? 'Creating…' : 'Create Order'}
              </Button>
            </div>
          </form>
        </Drawer>
      ) : null}
    </AppShell>
  );
}
