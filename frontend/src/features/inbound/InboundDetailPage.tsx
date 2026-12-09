import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { Plus } from 'lucide-react';
import {
  CheckInInboundSchema,
  CloseShortInboundSchema,
  InboundLineInputSchema,
  StartReceiptSchema,
  UpdateInboundOrderSchema,
  WH04_BLIND_ROLES,
  WH04_PLAN_ROLES,
  WH04_RECEIVE_ROLES,
  type InboundLine,
  type InboundOrderDetail,
  type InboundReferenceType,
  type Location,
  type Product,
  type ProductUom,
  type ProductUomCode,
  type Receipt,
} from '@ops/contracts';
import {
  Alert,
  Button,
  Card,
  CardBody,
  CardHeader,
  ConfirmationDialog,
  DataTable,
  Drawer,
  ErrorState,
  FormField,
  Input,
  LoadingState,
  Select,
  StatusBadge,
  Textarea,
  useToast,
  type ColumnDef,
} from '@ops/ui';
import { useAuth } from '../../app/AuthContext.js';
import { AppShell } from '../../layouts/AppShell.js';
import { ApiClientError } from '../../services/apiClient.js';
import { listLocations } from '../../services/wh01Client.js';
import { getProductDetail, listProducts } from '../../services/wh03Client.js';
import {
  addInboundLine,
  cancelInbound,
  checkInInbound,
  closeShortInbound,
  completeInboundOrder,
  getInboundOrderDetail,
  releaseInboundOrder,
  startReceivingSession,
  updateInboundOrder,
} from '../../services/wh04Client.js';
import {
  formatDateTime,
  INBOUND_LINE_STATUS_TONE,
  INBOUND_STATUS_LABEL,
  INBOUND_STATUS_TONE,
  RECEIPT_STATUS_LABEL,
  RECEIPT_STATUS_TONE,
} from './inboundStatus.js';

export function InboundDetailPage() {
  const { inboundId } = useParams<{ inboundId: string }>();
  const navigate = useNavigate();
  const { pushToast } = useToast();
  const { hasAnyRole } = useAuth();
  const canPlan = hasAnyRole(WH04_PLAN_ROLES);
  const canReceive = hasAnyRole(WH04_RECEIVE_ROLES);
  const isBlindAuthorized = hasAnyRole(WH04_BLIND_ROLES);

  const [order, setOrder] = useState<InboundOrderDetail | null>(null);
  const [products, setProducts] = useState<Product[]>([]);
  const [locations, setLocations] = useState<Location[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Edit Draft Drawer
  const [editOpen, setEditOpen] = useState(false);
  const [editRefType, setEditRefType] = useState<InboundReferenceType>('PO');
  const [editRefNum, setEditRefNum] = useState('');
  const [editSupplier, setEditSupplier] = useState('');
  const [editNotes, setEditNotes] = useState('');
  const [editSubmitting, setEditSubmitting] = useState(false);
  const [editError, setEditError] = useState<string | null>(null);

  // Add Line Drawer
  const [lineOpen, setLineOpen] = useState(false);
  const [lineProductId, setLineProductId] = useState('');
  const [lineProductUoms, setLineProductUoms] = useState<ProductUom[]>([]);
  const [lineUom, setLineUom] = useState<ProductUomCode>('unit');
  const [lineQty, setLineQty] = useState('1');
  const [lineSubmitting, setLineSubmitting] = useState(false);
  const [lineError, setLineError] = useState<string | null>(null);

  // Release / Complete Confirmations
  const [releaseConfirmOpen, setReleaseConfirmOpen] = useState(false);
  const [completeConfirmOpen, setCompleteConfirmOpen] = useState(false);
  const [actionBusy, setActionBusy] = useState(false);

  // Check-In Drawer
  const [checkInOpen, setCheckInOpen] = useState(false);
  const [carrierName, setCarrierName] = useState('');
  const [vehicleNumber, setVehicleNumber] = useState('');
  const [checkInError, setCheckInError] = useState<string | null>(null);

  // Start Receiving Session Drawer
  const [startRecOpen, setStartRecOpen] = useState(false);
  const [receivingLocationId, setReceivingLocationId] = useState('');
  const [quarantineLocationId, setQuarantineLocationId] = useState('');
  const [startRecError, setStartRecError] = useState<string | null>(null);

  // Short-Close Drawer
  const [shortOpen, setShortOpen] = useState(false);
  const [shortReason, setShortReason] = useState('');
  const [shortError, setShortError] = useState<string | null>(null);

  // Cancel Drawer
  const [cancelOpen, setCancelOpen] = useState(false);
  const [cancelReason, setCancelReason] = useState('');
  const [cancelError, setCancelError] = useState<string | null>(null);

  const loadEligibleLocations = useCallback(async (warehouseId: string) => {
    const [allActive, rcvLocs, dockLocs, qrnLocs] = await Promise.all([
      listLocations(warehouseId, { status: 'active', pageSize: 100 }),
      listLocations(warehouseId, { status: 'active', locationType: 'receiving', pageSize: 100 }),
      listLocations(warehouseId, { status: 'active', locationType: 'dock', pageSize: 100 }),
      listLocations(warehouseId, { status: 'active', locationType: 'quarantine', pageSize: 100 }),
    ]);
    const byId = new Map<string, Location>();
    for (const loc of [
      ...allActive.items,
      ...rcvLocs.items,
      ...dockLocs.items,
      ...qrnLocs.items,
    ]) {
      byId.set(loc.id, loc);
    }
    const merged = Array.from(byId.values()).sort((a, b) =>
      a.locationCode.localeCompare(b.locationCode),
    );
    setLocations(merged);
    const eligibleRcv = merged.filter((l) => l.status === 'active' && l.isReceivingEligible);
    if (eligibleRcv.length === 1 && !receivingLocationId) {
      setReceivingLocationId(eligibleRcv[0]!.id);
    }
    const eligibleQuarantine = merged.filter(
      (l) => l.status === 'active' && l.locationType === 'quarantine',
    );
    if (eligibleQuarantine.length > 0 && !quarantineLocationId) {
      setQuarantineLocationId(eligibleQuarantine[0]!.id);
    }
  }, [receivingLocationId, quarantineLocationId]);

  const loadOrder = useCallback(async () => {
    if (!inboundId) return;
    setLoading(true);
    setError(null);
    try {
      const detail = await getInboundOrderDetail(inboundId);
      setOrder(detail);
      setEditRefType(detail.referenceType);
      setEditRefNum(detail.referenceNumber);
      setEditSupplier(detail.supplierName ?? '');
      setEditNotes(detail.notes ?? '');

      const [prodRes] = await Promise.all([
        listProducts({ clientId: detail.clientId, status: 'active', pageSize: 100 }),
        loadEligibleLocations(detail.warehouseId),
      ]);
      setProducts(prodRes.items);
      if (prodRes.items[0] && !lineProductId) setLineProductId(prodRes.items[0].id);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Unable to load inbound order.');
    } finally {
      setLoading(false);
    }
  }, [inboundId, lineProductId, loadEligibleLocations]);

  useEffect(() => {
    void loadOrder();
  }, [loadOrder]);

  useEffect(() => {
    if (!lineOpen || !lineProductId) {
      setLineProductUoms([]);
      return;
    }
    let cancelled = false;
    void getProductDetail(lineProductId)
      .then((detail) => {
        if (cancelled) return;
        setLineProductUoms(detail.uoms);
        const preferred =
          detail.uoms.find((u) => u.isBase)?.uomCode ??
          detail.uoms[0]?.uomCode ??
          detail.baseUom;
        setLineUom(preferred);
      })
      .catch(() => {
        if (!cancelled) setLineProductUoms([]);
      });
    return () => {
      cancelled = true;
    };
  }, [lineOpen, lineProductId]);

  if (loading) {
    return (
      <AppShell
        title="Inbound Order"
        breadcrumbs={[{ label: 'Inbound & Receiving', href: '/inbound' }, { label: 'Loading...' }]}
      >
        <LoadingState />
      </AppShell>
    );
  }

  if (error || !order) {
    return (
      <AppShell
        title="Inbound Order"
        breadcrumbs={[{ label: 'Inbound & Receiving', href: '/inbound' }, { label: 'Error' }]}
      >
        <ErrorState
          description={error ?? 'Inbound order not found.'}
          onAction={() => void loadOrder()}
        />
      </AppShell>
    );
  }

  // Respect blind receiving visibility: hide expected quantities only if a blind session exists and user is not blind-authorized
  const hideExpected = order.receipts.some((r) => r.isBlindReceiving) && !isBlindAuthorized;
  const hasCompletedReceipt = order.receipts.some((r) => r.status === 'completed');

  async function handleEditSubmit(e: FormEvent) {
    e.preventDefault();
    if (!order) return;
    setEditError(null);
    const parsed = UpdateInboundOrderSchema.safeParse({
      referenceType: editRefType,
      referenceNumber: editRefNum,
      supplierName: editSupplier.trim() || null,
      notes: editNotes.trim() || null,
      version: order.version,
    });
    if (!parsed.success) {
      setEditError(parsed.error.issues[0]?.message ?? 'Invalid update input.');
      return;
    }
    setEditSubmitting(true);
    try {
      await updateInboundOrder(order.id, parsed.data);
      pushToast({ title: 'Draft updated', tone: 'success' });
      setEditOpen(false);
      await loadOrder();
    } catch (err: unknown) {
      setEditError(
        err instanceof ApiClientError ? `${err.message} (${err.code})` : 'Failed to update draft.',
      );
    } finally {
      setEditSubmitting(false);
    }
  }

  async function handleAddLineSubmit(e: FormEvent) {
    e.preventDefault();
    if (!order) return;
    setLineError(null);
    const parsed = InboundLineInputSchema.safeParse({
      productId: lineProductId,
      expectedUomCode: lineUom,
      expectedQty: Number(lineQty),
    });
    if (!parsed.success) {
      setLineError(parsed.error.issues[0]?.message ?? 'Invalid line input.');
      return;
    }
    setLineSubmitting(true);
    try {
      await addInboundLine(order.id, parsed.data);
      pushToast({ title: 'Expected line added', tone: 'success' });
      setLineOpen(false);
      setLineQty('1');
      await loadOrder();
    } catch (err: unknown) {
      setLineError(
        err instanceof ApiClientError ? `${err.message} (${err.code})` : 'Failed to add line.',
      );
    } finally {
      setLineSubmitting(false);
    }
  }

  async function handleRelease() {
    if (!order) return;
    setActionBusy(true);
    try {
      await releaseInboundOrder(order.id, order.version);
      pushToast({ title: 'Inbound released to dock', tone: 'success' });
      setReleaseConfirmOpen(false);
      await loadOrder();
    } catch (err: unknown) {
      pushToast({
        title: 'Release failed',
        description: err instanceof Error ? err.message : 'Unable to release order.',
        tone: 'danger',
      });
    } finally {
      setActionBusy(false);
    }
  }

  async function handleCheckInSubmit(e: FormEvent) {
    e.preventDefault();
    if (!order) return;
    setCheckInError(null);
    const parsed = CheckInInboundSchema.safeParse({
      carrierName: carrierName.trim() || null,
      vehicleNumber: vehicleNumber.trim() || null,
      version: order.version,
    });
    if (!parsed.success) {
      setCheckInError(parsed.error.issues[0]?.message ?? 'Invalid check-in input.');
      return;
    }
    setActionBusy(true);
    try {
      await checkInInbound(order.id, parsed.data);
      pushToast({ title: 'Delivery checked in', tone: 'success' });
      setCheckInOpen(false);
      await loadOrder();
    } catch (err: unknown) {
      setCheckInError(err instanceof Error ? err.message : 'Failed to check in delivery.');
    } finally {
      setActionBusy(false);
    }
  }

  async function handleStartReceivingSubmit(e: FormEvent) {
    e.preventDefault();
    if (!order) return;
    setStartRecError(null);
    const parsed = StartReceiptSchema.safeParse({
      warehouseId: order.warehouseId,
      clientId: order.clientId,
      inboundOrderId: order.id,
      receivingLocationId,
      quarantineLocationId: quarantineLocationId || null,
      isBlindReceiving: false,
    });
    if (!parsed.success) {
      setStartRecError(parsed.error.issues[0]?.message ?? 'Invalid session input.');
      return;
    }
    setActionBusy(true);
    try {
      const receipt = await startReceivingSession(parsed.data);
      pushToast({ title: `Receiving session ${receipt.grnNumber} started`, tone: 'success' });
      setStartRecOpen(false);
      navigate(`/inbound/receipts/${receipt.id}`);
    } catch (err: unknown) {
      setStartRecError(err instanceof Error ? err.message : 'Failed to start receiving session.');
    } finally {
      setActionBusy(false);
    }
  }

  async function handleCloseShortSubmit(e: FormEvent) {
    e.preventDefault();
    if (!order) return;
    setShortError(null);
    const parsed = CloseShortInboundSchema.safeParse({
      reason: shortReason,
      version: order.version,
    });
    if (!parsed.success) {
      setShortError(parsed.error.issues[0]?.message ?? 'Reason (min 5 chars) is required.');
      return;
    }
    setActionBusy(true);
    try {
      await closeShortInbound(order.id, parsed.data);
      pushToast({
        title: 'Inbound closed short',
        description: 'Status is now Closed Short. Complete the order to finalize.',
        tone: 'success',
      });
      setShortOpen(false);
      setShortReason('');
      await loadOrder();
    } catch (err: unknown) {
      setShortError(err instanceof Error ? err.message : 'Failed to close short.');
    } finally {
      setActionBusy(false);
    }
  }

  async function handleCompleteInbound() {
    if (!order) return;
    setActionBusy(true);
    try {
      await completeInboundOrder(order.id, order.version);
      pushToast({ title: 'Inbound order completed', tone: 'success' });
      setCompleteConfirmOpen(false);
      await loadOrder();
    } catch (err: unknown) {
      pushToast({
        title: 'Completion failed',
        description: err instanceof Error ? err.message : 'Unable to complete order.',
        tone: 'danger',
      });
    } finally {
      setActionBusy(false);
    }
  }

  async function handleCancelSubmit(e: FormEvent) {
    e.preventDefault();
    if (!order) return;
    setCancelError(null);
    setActionBusy(true);
    try {
      await cancelInbound(order.id, { reason: cancelReason, version: order.version });
      pushToast({ title: 'Inbound order cancelled', tone: 'success' });
      setCancelOpen(false);
      await loadOrder();
    } catch (err: unknown) {
      setCancelError(err instanceof Error ? err.message : 'Failed to cancel inbound order.');
    } finally {
      setActionBusy(false);
    }
  }

  const lineColumns: ColumnDef<InboundLine>[] = [
    { key: 'lineNumber', header: '#', numeric: true, render: (l) => l.lineNumber },
    {
      key: 'sku',
      header: 'Product',
      render: (l) => (
        <span>
          <strong>{l.skuCode ?? l.productId}</strong>
          {l.productName ? ` — ${l.productName}` : ''}
        </span>
      ),
    },
    {
      key: 'expected',
      header: 'Expected',
      numeric: true,
      render: (l) =>
        hideExpected ? 'Hidden (Blind)' : `${l.expectedQty} ${l.expectedUomCode}`,
    },
    {
      key: 'expectedBase',
      header: 'Expected (Base)',
      numeric: true,
      render: (l) =>
        hideExpected ? 'Hidden (Blind)' : `${l.expectedBaseQty} ${l.baseUom ?? ''}`,
    },
    {
      key: 'accepted',
      header: 'Received Accepted',
      numeric: true,
      render: (l) => l.receivedAcceptedBaseQty,
    },
    {
      key: 'damaged',
      header: 'Received Damaged',
      numeric: true,
      render: (l) => l.receivedDamagedBaseQty,
    },
    {
      key: 'status',
      header: 'Line Status',
      render: (l) => (
        <StatusBadge tone={INBOUND_LINE_STATUS_TONE[l.lineStatus]}>{l.lineStatus}</StatusBadge>
      ),
    },
  ];

  const receiptColumns: ColumnDef<Receipt>[] = [
    {
      key: 'grnNumber',
      header: 'GRN / Session #',
      render: (r) => (
        <Link to={`/inbound/receipts/${r.id}`} className="table-link">
          {r.grnNumber}
        </Link>
      ),
    },
    {
      key: 'mode',
      header: 'Mode',
      render: (r) => (r.isBlindReceiving ? 'Blind' : 'Expected'),
    },
    {
      key: 'status',
      header: 'Status',
      render: (r) => (
        <StatusBadge tone={RECEIPT_STATUS_TONE[r.status]}>
          {RECEIPT_STATUS_LABEL[r.status]}
        </StatusBadge>
      ),
    },
    {
      key: 'discrepancies',
      header: 'Discrepancies',
      render: (r) => (r.hasDiscrepancies ? 'Yes' : 'None'),
    },
    {
      key: 'completedAt',
      header: 'Completed At',
      render: (r) => formatDateTime(r.completedAt),
    },
  ];

  const receivingLocations = locations.filter(
    (l) => l.status === 'active' && l.isReceivingEligible,
  );
  const quarantineLocations = locations.filter(
    (l) => l.status === 'active' && l.locationType === 'quarantine',
  );

  return (
    <AppShell
      title={`${order.inboundNumber}`}
      subtitle={`${order.referenceType}: ${order.referenceNumber}`}
      breadcrumbs={[
        { label: 'Inbound & Receiving', href: '/inbound' },
        { label: order.inboundNumber },
      ]}
      headerActions={
        <div style={{ display: 'flex', gap: 'var(--space-2)', flexWrap: 'wrap' }}>
          <StatusBadge tone={INBOUND_STATUS_TONE[order.status]}>
            {INBOUND_STATUS_LABEL[order.status]}
          </StatusBadge>
          {canPlan && order.status === 'draft' ? (
            <>
              <Button variant="secondary" onClick={() => setEditOpen(true)}>
                Edit Draft
              </Button>
              <Button
                variant="primary"
                disabled={order.lines.length === 0}
                onClick={() => setReleaseConfirmOpen(true)}
              >
                Release to Dock
              </Button>
            </>
          ) : null}
          {canPlan && ['expected', 'partially_received'].includes(order.status) ? (
            <Button variant="primary" onClick={() => setCheckInOpen(true)}>
              Check In Delivery
            </Button>
          ) : null}
          {canReceive && ['arrived', 'receiving', 'partially_received'].includes(order.status) ? (
            <Button
              variant="primary"
              onClick={() => {
                setStartRecError(null);
                setStartRecOpen(true);
                void loadEligibleLocations(order.warehouseId);
              }}
            >
              Start Receiving Session
            </Button>
          ) : null}
          {canPlan && order.status === 'partially_received' ? (
            <Button variant="secondary" onClick={() => setShortOpen(true)}>
              Close Short
            </Button>
          ) : null}
          {canPlan && order.status === 'closed_short' ? (
            <Button variant="primary" onClick={() => setCompleteConfirmOpen(true)}>
              Complete Order
            </Button>
          ) : null}
          {canPlan && !['completed', 'cancelled'].includes(order.status) && !hasCompletedReceipt ? (
            <Button variant="danger" onClick={() => setCancelOpen(true)}>
              Cancel
            </Button>
          ) : null}
        </div>
      }
    >
      {order.status === 'closed_short' ? (
        <Alert tone="warning" title="Closed Short — Pending Final Completion">
          Reason: {order.closeShortReason}. Click <strong>Complete Order</strong> to finalize this
          inbound order.
        </Alert>
      ) : null}
      {order.status === 'cancelled' && order.cancelReason ? (
        <Alert tone="danger" title="Inbound Cancelled">
          Reason: {order.cancelReason}
        </Alert>
      ) : null}

      <Card>
        <CardHeader title="Order Summary" />
        <CardBody>
          <div className="detail-grid">
            <div><strong>Reference:</strong> {order.referenceType} — {order.referenceNumber}</div>
            <div><strong>Supplier:</strong> {order.supplierName ?? '—'}</div>
            <div><strong>Carrier / Vehicle:</strong> {order.carrierName ?? '—'} / {order.vehicleNumber ?? '—'}</div>
            <div><strong>Expected Arrival:</strong> {formatDateTime(order.expectedArrivalAt)}</div>
            <div><strong>Arrived At:</strong> {formatDateTime(order.arrivedAt)}</div>
            <div><strong>Completed At:</strong> {formatDateTime(order.completedAt)}</div>
            <div><strong>Closed Short:</strong> {order.closedShort ? `Yes (${order.closeShortReason})` : 'No'}</div>
            <div><strong>Version:</strong> {order.version}</div>
          </div>
          {order.notes ? <p style={{ marginTop: 'var(--space-3)' }}><strong>Notes:</strong> {order.notes}</p> : null}
        </CardBody>
      </Card>

      <Card>
        <CardHeader
          title="Expected Lines"
          actions={
            canPlan && ['draft', 'expected'].includes(order.status) ? (
              <Button variant="secondary" size="sm" onClick={() => setLineOpen(true)}>
                <Plus size={14} style={{ marginRight: 'var(--space-1)' }} />
                Add Line
              </Button>
            ) : undefined
          }
        />
        <CardBody>
          <DataTable
            columns={lineColumns}
            rows={order.lines}
            getRowKey={(l) => l.id}
            emptyTitle="No expected lines"
            emptyDescription="Add at least one active product line before releasing to the dock."
          />
        </CardBody>
      </Card>

      <Card>
        <CardHeader title="Receiving Sessions & GRNs" />
        <CardBody>
          <DataTable
            columns={receiptColumns}
            rows={order.receipts}
            getRowKey={(r) => r.id}
            emptyTitle="No receiving sessions yet"
            emptyDescription="Check in the delivery and start a receiving session to count stock."
          />
        </CardBody>
      </Card>

      {/* Edit Draft Drawer */}
      <Drawer
        open={editOpen}
        onClose={() => setEditOpen(false)}
        title="Edit Draft Inbound Order"
        >
        <form id="edit-inbound-form" onSubmit={handleEditSubmit} className="stack-form">
          {editError ? <Alert tone="danger" title="Error">{editError}</Alert> : null}
          <FormField id="wh04-f-1" label="Reference Type" required>
            <Select
              value={editRefType}
              onChange={(e) => setEditRefType(e.target.value as InboundReferenceType)}
              options={[
                { value: 'PO', label: 'PO' },
                { value: 'ASN', label: 'ASN' },
                { value: 'transfer', label: 'Transfer' },
                { value: 'manual', label: 'Manual' },
              ]}
            />
          </FormField>
          <FormField id="wh04-f-2" label="Reference Number" required>
            <Input value={editRefNum} onChange={(e) => setEditRefNum(e.target.value)} />
          </FormField>
          <FormField id="wh04-f-3" label="Supplier Name">
            <Input value={editSupplier} onChange={(e) => setEditSupplier(e.target.value)} />
          </FormField>
          <FormField id="wh04-f-4" label="Notes">
            <Textarea value={editNotes} onChange={(e) => setEditNotes(e.target.value)} />
          </FormField>
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 'var(--space-2)' }}>
            <Button variant="secondary" onClick={() => setEditOpen(false)}>Cancel</Button>
            <Button type="submit" form="edit-inbound-form" variant="primary" disabled={editSubmitting}>
              {editSubmitting ? 'Saving...' : 'Save Draft'}
            </Button>
          </div>
        </form>
      </Drawer>

      {/* Add Line Drawer */}
      <Drawer
        open={lineOpen}
        onClose={() => setLineOpen(false)}
        title="Add Expected Line"
        >
        <form id="add-line-form" onSubmit={handleAddLineSubmit} className="stack-form">
          {lineError ? <Alert tone="danger" title="Error">{lineError}</Alert> : null}
          <FormField id="wh04-f-5" label="Active Product" required>
            <Select
              value={lineProductId}
              onChange={(e) => setLineProductId(e.target.value)}
              options={products.map((p) => ({ value: p.id, label: `${p.skuCode} — ${p.name}` }))}
            />
          </FormField>
          <FormField id="wh04-f-6" label="Expected UOM (from Product Master)" required>
            {(() => {
              const selectedProduct = products.find((p) => p.id === lineProductId);
              const uomOptions =
                lineProductUoms.length > 0
                  ? lineProductUoms.map((u) => ({
                      value: u.uomCode,
                      label: `${u.uomCode} (${u.baseQuantityMultiplier}× ${selectedProduct?.baseUom ?? 'base'})`,
                    }))
                  : selectedProduct
                    ? [{ value: selectedProduct.baseUom, label: `${selectedProduct.baseUom} (1× base)` }]
                    : [{ value: lineUom, label: lineUom }];
              return (
                <Select
                  value={lineUom}
                  onChange={(e) => setLineUom(e.target.value as ProductUomCode)}
                  options={uomOptions}
                />
              );
            })()}
          </FormField>
          <FormField id="wh04-f-7" label="Expected Quantity" required>
            <Input type="number" step="0.0001" min="0.0001" value={lineQty} onChange={(e) => setLineQty(e.target.value)} />
            {(() => {
              const selectedProduct = products.find((p) => p.id === lineProductId);
              const activeUom = lineProductUoms.find((u) => u.uomCode === lineUom);
              const qtyNum = Number(lineQty);
              if (activeUom && Number.isFinite(qtyNum) && qtyNum > 0) {
                const baseTotal = Number((qtyNum * activeUom.baseQuantityMultiplier).toFixed(4));
                return (
                  <div style={{ fontSize: 'var(--text-xs)', color: 'var(--color-text-muted)', marginTop: '4px' }}>
                    Equivalent base quantity: <strong>{baseTotal} {selectedProduct?.baseUom ?? 'base'}</strong>
                  </div>
                );
              }
              return null;
            })()}
          </FormField>
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 'var(--space-2)' }}>
            <Button variant="secondary" onClick={() => setLineOpen(false)}>Cancel</Button>
            <Button type="submit" form="add-line-form" variant="primary" disabled={lineSubmitting}>
              {lineSubmitting ? 'Adding...' : 'Add Line'}
            </Button>
          </div>
        </form>
      </Drawer>

      {/* Check-In Drawer */}
      <Drawer
        open={checkInOpen}
        onClose={() => setCheckInOpen(false)}
        title="Check In Delivery"
        >
        <form id="checkin-form" onSubmit={handleCheckInSubmit} className="stack-form">
          {checkInError ? <Alert tone="danger" title="Error">{checkInError}</Alert> : null}
          <FormField id="wh04-f-8" label="Carrier Name">
            <Input value={carrierName} onChange={(e) => setCarrierName(e.target.value)} placeholder="e.g. BlueDart" />
          </FormField>
          <FormField id="wh04-f-9" label="Vehicle Number">
            <Input value={vehicleNumber} onChange={(e) => setVehicleNumber(e.target.value)} placeholder="e.g. KA01AB1234" />
          </FormField>
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 'var(--space-2)' }}>
            <Button variant="secondary" onClick={() => setCheckInOpen(false)}>Cancel</Button>
            <Button type="submit" form="checkin-form" variant="primary" disabled={actionBusy}>
              {actionBusy ? 'Checking In...' : 'Confirm Check-In'}
            </Button>
          </div>
        </form>
      </Drawer>

      {/* Start Receiving Session Drawer */}
      <Drawer
        open={startRecOpen}
        onClose={() => setStartRecOpen(false)}
        title="Start Receiving Session"
        >
        <form id="start-rec-form" onSubmit={handleStartReceivingSubmit} className="stack-form">
          {startRecError ? <Alert tone="danger" title="Error">{startRecError}</Alert> : null}
          {receivingLocations.length === 0 ? (
            <Alert tone="warning" title="No receiving locations configured">
              No active receiving-eligible locations (Dock / Receiving Bay) exist in this
              warehouse. Configure a location with Location Type <code>receiving</code> or{' '}
              <code>dock</code> in{' '}
              <Link to={`/warehouses/${order.warehouseId}`}>Warehouse &amp; Location Setup</Link>{' '}
              before starting a receiving session.
            </Alert>
          ) : null}
          <FormField id="wh04-f-10" label="Receiving Location (Dock / Receiving Bay)" required>
            <Select
              value={receivingLocationId}
              onChange={(e) => setReceivingLocationId(e.target.value)}
              disabled={receivingLocations.length === 0}
              options={[
                {
                  value: '',
                  label:
                    receivingLocations.length === 0
                      ? 'No eligible receiving locations'
                      : 'Select receiving location...',
                },
                ...receivingLocations.map((l) => ({
                  value: l.id,
                  label: `${l.locationCode} (${l.locationType})`,
                })),
              ]}
            />
          </FormField>
          <FormField id="wh04-f-11" label="Quarantine Location (optional)">
            <Select
              value={quarantineLocationId}
              onChange={(e) => setQuarantineLocationId(e.target.value)}
              options={[
                { value: '', label: 'None' },
                ...quarantineLocations.map((l) => ({ value: l.id, label: l.locationCode })),
              ]}
            />
          </FormField>
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 'var(--space-2)' }}>
            <Button variant="secondary" onClick={() => setStartRecOpen(false)}>Cancel</Button>
            <Button
              type="submit"
              form="start-rec-form"
              variant="primary"
              disabled={actionBusy || receivingLocations.length === 0}
            >
              {actionBusy ? 'Starting...' : 'Start Session'}
            </Button>
          </div>
        </form>
      </Drawer>

      {/* Short-Close Drawer */}
      <Drawer
        open={shortOpen}
        onClose={() => setShortOpen(false)}
        title="Close Inbound Short"
        >
        <form id="short-close-form" onSubmit={handleCloseShortSubmit} className="stack-form">
          {shortError ? <Alert tone="danger" title="Error">{shortError}</Alert> : null}
          <FormField id="wh04-f-12" label="Short-Close Reason" required helperText="Mandatory (min 5 characters).">
            <Textarea
              value={shortReason}
              onChange={(e) => setShortReason(e.target.value)}
              placeholder="Explain why remaining expected quantities will not arrive"
            />
          </FormField>
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 'var(--space-2)' }}>
            <Button variant="secondary" onClick={() => setShortOpen(false)}>Cancel</Button>
            <Button type="submit" form="short-close-form" variant="primary" disabled={actionBusy}>
              {actionBusy ? 'Closing Short...' : 'Confirm Close Short'}
            </Button>
          </div>
        </form>
      </Drawer>

      {/* Cancel Drawer */}
      <Drawer
        open={cancelOpen}
        onClose={() => setCancelOpen(false)}
        title="Cancel Inbound Order"
        >
        <form id="cancel-order-form" onSubmit={handleCancelSubmit} className="stack-form">
          {cancelError ? <Alert tone="danger" title="Error">{cancelError}</Alert> : null}
          <FormField id="wh04-f-13" label="Cancellation Reason" required>
            <Textarea
              value={cancelReason}
              onChange={(e) => setCancelReason(e.target.value)}
              placeholder="Minimum 5 characters"
            />
          </FormField>
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 'var(--space-2)' }}>
            <Button variant="secondary" onClick={() => setCancelOpen(false)}>Keep Order</Button>
            <Button type="submit" form="cancel-order-form" variant="danger" disabled={actionBusy}>
              {actionBusy ? 'Cancelling...' : 'Confirm Cancel'}
            </Button>
          </div>
        </form>
      </Drawer>

      <ConfirmationDialog
        open={releaseConfirmOpen}
        onCancel={() => setReleaseConfirmOpen(false)}
        onConfirm={() => void handleRelease()}
        title="Release Inbound Order"
        description="Release this draft inbound order to the dock as Expected?"
        confirmLabel="Release"
      />

      <ConfirmationDialog
        open={completeConfirmOpen}
        onCancel={() => setCompleteConfirmOpen(false)}
        onConfirm={() => void handleCompleteInbound()}
        title="Complete Short-Closed Order"
        description="Finalize this closed-short inbound order as Completed?"
        confirmLabel="Complete Order"
      />
    </AppShell>
  );
}
