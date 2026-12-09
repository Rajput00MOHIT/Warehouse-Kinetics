import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Link, useParams } from 'react-router-dom';
import { Lock, Plus, Trash2 } from 'lucide-react';
import {
  CancelReceiptSchema,
  CompleteReceiptSchema,
  RecordReceiptLineSchema,
  ResolveDiscrepancySchema,
  WH04_APPROVE_ROLES,
  WH04_BLIND_ROLES,
  WH04_PLAN_ROLES,
  WH04_RECEIVE_ROLES,
  type InboundLine,
  type Product,
  type ProductDetail,
  type ProductUomCode,
  type ReceiptDetail,
  type ReceiptDiscrepancy,
  type ReceiptDisposition,
  type ReceiptLine,
  type ReceiptTrackingEntryInput,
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
import { getProductDetail, listProducts } from '../../services/wh03Client.js';
import {
  cancelReceipt,
  completeReceipt,
  getReceiptDetail,
  recordReceiptLine,
  resolveDiscrepancy,
  submitReceiptForApproval,
} from '../../services/wh04Client.js';
import {
  DISCREPANCY_STATUS_TONE,
  formatDateTime,
  INBOUND_LINE_STATUS_TONE,
  PUTAWAY_HANDOFF_TONE,
  RECEIPT_STATUS_LABEL,
  RECEIPT_STATUS_TONE,
} from './inboundStatus.js';

interface TrackingDraft {
  disposition: ReceiptDisposition;
  batchNumber: string;
  serialNumber: string;
  expiryDate: string;
  qtyBase: string;
  shelfLifeOverrideReason: string;
}

function makeClientKey(): string {
  return typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
    ? crypto.randomUUID()
    : `key-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

export function ReceiptDetailPage() {
  const { receiptId } = useParams<{ receiptId: string }>();
  const { pushToast } = useToast();
  const { user, hasAnyRole } = useAuth();
  const canReceive = hasAnyRole(WH04_RECEIVE_ROLES);
  const canApprove = hasAnyRole(WH04_APPROVE_ROLES);
  const canPlan = hasAnyRole(WH04_PLAN_ROLES);
  const isBlindAuthorized = hasAnyRole(WH04_BLIND_ROLES);

  const [receipt, setReceipt] = useState<ReceiptDetail | null>(null);
  const [products, setProducts] = useState<Product[]>([]);
  const [selectedProductDetail, setSelectedProductDetail] = useState<ProductDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Record Line Drawer
  const [lineOpen, setLineOpen] = useState(false);
  const [lineInboundLineId, setLineInboundLineId] = useState<string | null>(null);
  const [lineProductId, setLineProductId] = useState('');
  const [lineUom, setLineUom] = useState<ProductUomCode>('unit');
  const [countedQty, setCountedQty] = useState('1');
  const [acceptedQty, setAcceptedQty] = useState('1');
  const [damagedQty, setDamagedQty] = useState('0');
  const [rejectedQty, setRejectedQty] = useState('0');
  const [damageReason, setDamageReason] = useState('');
  const [lineIdempotencyKey, setLineIdempotencyKey] = useState(makeClientKey);
  const [trackingEntries, setTrackingEntries] = useState<TrackingDraft[]>([]);
  const [lineSubmitting, setLineSubmitting] = useState(false);
  const [lineError, setLineError] = useState<string | null>(null);

  // Discrepancy Resolve Drawer
  const [resolveTarget, setResolveTarget] = useState<ReceiptDiscrepancy | null>(null);
  const [resolutionStatus, setResolutionStatus] = useState<'approved' | 'rejected'>('approved');
  const [resolutionNotes, setResolutionNotes] = useState('');
  const [resolveError, setResolveError] = useState<string | null>(null);

  // Complete / Submit / Cancel
  const [submitConfirmOpen, setSubmitConfirmOpen] = useState(false);
  const [completeOpen, setCompleteOpen] = useState(false);
  const [approvalReason, setApprovalReason] = useState('');
  const [completeError, setCompleteError] = useState<string | null>(null);
  const [cancelOpen, setCancelOpen] = useState(false);
  const [cancelReason, setCancelReason] = useState('');
  const [cancelError, setCancelError] = useState<string | null>(null);
  const [actionBusy, setActionBusy] = useState(false);

  const loadReceipt = useCallback(async () => {
    if (!receiptId) return;
    setLoading(true);
    setError(null);
    try {
      const detail = await getReceiptDetail(receiptId);
      setReceipt(detail);
      const prodRes = await listProducts({
        clientId: detail.clientId,
        status: 'active',
        pageSize: 100,
      });
      setProducts(prodRes.items);
      if (prodRes.items[0] && !lineProductId) {
        setLineProductId(prodRes.items[0].id);
      }
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Unable to load receipt.');
    } finally {
      setLoading(false);
    }
  }, [receiptId, lineProductId]);

  useEffect(() => {
    void loadReceipt();
  }, [loadReceipt]);

  useEffect(() => {
    if (!lineOpen || !lineProductId) return;
    void getProductDetail(lineProductId)
      .then((pd) => {
        setSelectedProductDetail(pd);
        setLineUom(pd.baseUom);
      })
      .catch(() => setSelectedProductDetail(null));
  }, [lineOpen, lineProductId]);

  if (loading) {
    return (
      <AppShell
        title="Receiving Session"
        breadcrumbs={[{ label: 'Inbound & Receiving', href: '/inbound' }, { label: 'Loading...' }]}
      >
        <LoadingState />
      </AppShell>
    );
  }

  if (error || !receipt) {
    return (
      <AppShell
        title="Receiving Session"
        breadcrumbs={[{ label: 'Inbound & Receiving', href: '/inbound' }, { label: 'Error' }]}
      >
        <ErrorState description={error ?? 'Receipt not found.'} onAction={() => void loadReceipt()} />
      </AppShell>
    );
  }

  const isImmutable = receipt.status === 'completed' || receipt.status === 'cancelled';
  const hideExpected = receipt.isBlindReceiving && !isBlindAuthorized;
  const isSelfReceiver = user?.id === receipt.receivedBy;
  const canComplete =
    ['in_progress', 'pending_approval'].includes(receipt.status) &&
    (receipt.hasDiscrepancies ? canApprove && !isSelfReceiver : canReceive);

  function openRecordLineDrawer(inboundLine?: InboundLine) {
    setLineError(null);
    setLineIdempotencyKey(makeClientKey());
    if (inboundLine) {
      setLineInboundLineId(inboundLine.id);
      setLineProductId(inboundLine.productId);
      setLineUom(inboundLine.expectedUomCode);
    } else {
      setLineInboundLineId(null);
      if (products[0]) setLineProductId(products[0].id);
    }
    setCountedQty('1');
    setAcceptedQty('1');
    setDamagedQty('0');
    setRejectedQty('0');
    setDamageReason('');
    setTrackingEntries([]);
    setLineOpen(true);
  }

  function addTrackingDraft() {
    setTrackingEntries((prev) => [
      ...prev,
      {
        disposition: 'accepted',
        batchNumber: '',
        serialNumber: '',
        expiryDate: '',
        qtyBase: '1',
        shelfLifeOverrideReason: '',
      },
    ]);
  }

  async function handleRecordLineSubmit(e: FormEvent) {
    e.preventDefault();
    if (!receipt) return;
    setLineError(null);

    const parsedTracking: ReceiptTrackingEntryInput[] | undefined =
      trackingEntries.length > 0
        ? trackingEntries.map((t) => ({
            disposition: t.disposition,
            batchNumber: t.batchNumber.trim() || null,
            serialNumber: t.serialNumber.trim() || null,
            expiryDate: t.expiryDate.trim() || null,
            qtyBase: Number(t.qtyBase),
            shelfLifeOverrideReason: t.shelfLifeOverrideReason.trim() || null,
          }))
        : undefined;

    const parsed = RecordReceiptLineSchema.safeParse({
      inboundLineId: lineInboundLineId,
      productId: lineProductId,
      countedUomCode: lineUom,
      countedQty: Number(countedQty),
      acceptedQty: Number(acceptedQty),
      damagedQty: Number(damagedQty),
      rejectedQty: Number(rejectedQty),
      damageReason: Number(damagedQty) > 0 ? damageReason.trim() || null : null,
      idempotencyKey: lineIdempotencyKey,
      expectedReceiptVersion: receipt.version,
      ...(parsedTracking ? { tracking: parsedTracking } : {}),
    });

    if (!parsed.success) {
      setLineError(parsed.error.issues[0]?.message ?? 'Invalid receipt line input.');
      return;
    }

    setLineSubmitting(true);
    try {
      await recordReceiptLine(receipt.id, parsed.data);
      pushToast({ title: 'Receipt line recorded', tone: 'success' });
      setLineOpen(false);
      await loadReceipt();
    } catch (err: unknown) {
      setLineError(
        err instanceof ApiClientError ? `${err.message} (${err.code})` : 'Failed to record line.',
      );
    } finally {
      setLineSubmitting(false);
    }
  }

  async function handleResolveSubmit(e: FormEvent) {
    e.preventDefault();
    if (!receipt || !resolveTarget) return;
    setResolveError(null);

    const parsed = ResolveDiscrepancySchema.safeParse({
      resolutionStatus,
      resolutionNotes,
    });
    if (!parsed.success) {
      setResolveError(parsed.error.issues[0]?.message ?? 'Resolution notes (min 5 chars) required.');
      return;
    }

    setActionBusy(true);
    try {
      await resolveDiscrepancy(receipt.id, resolveTarget.id, parsed.data);
      pushToast({ title: `Discrepancy ${resolutionStatus}`, tone: 'success' });
      setResolveTarget(null);
      setResolutionNotes('');
      await loadReceipt();
    } catch (err: unknown) {
      setResolveError(
        err instanceof ApiClientError
          ? `${err.message} (${err.code})`
          : 'Failed to resolve discrepancy.',
      );
    } finally {
      setActionBusy(false);
    }
  }

  async function handleSubmitForApproval() {
    if (!receipt) return;
    setActionBusy(true);
    try {
      await submitReceiptForApproval(receipt.id, receipt.version);
      pushToast({ title: 'Receipt submitted for approval', tone: 'info' });
      setSubmitConfirmOpen(false);
      await loadReceipt();
    } catch (err: unknown) {
      pushToast({
        title: 'Submit failed',
        description: err instanceof Error ? err.message : 'Unable to submit for approval.',
        tone: 'danger',
      });
    } finally {
      setActionBusy(false);
    }
  }

  async function handleCompleteSubmit(e: FormEvent) {
    e.preventDefault();
    if (!receipt) return;
    setCompleteError(null);
    const parsed = CompleteReceiptSchema.safeParse({
      version: receipt.version,
      completionIdempotencyKey: makeClientKey(),
      ...(approvalReason.trim() ? { approvalReason: approvalReason.trim() } : {}),
    });
    if (!parsed.success) {
      setCompleteError(parsed.error.issues[0]?.message ?? 'Invalid completion input.');
      return;
    }
    setActionBusy(true);
    try {
      await completeReceipt(receipt.id, parsed.data);
      pushToast({
        title: `GRN ${receipt.grnNumber} completed`,
        description: 'Accepted quantities marked awaiting_putaway.',
        tone: 'success',
      });
      setCompleteOpen(false);
      setApprovalReason('');
      await loadReceipt();
    } catch (err: unknown) {
      setCompleteError(
        err instanceof ApiClientError ? `${err.message} (${err.code})` : 'Failed to complete GRN.',
      );
    } finally {
      setActionBusy(false);
    }
  }

  async function handleCancelSubmit(e: FormEvent) {
    e.preventDefault();
    if (!receipt) return;
    setCancelError(null);
    const parsed = CancelReceiptSchema.safeParse({
      reason: cancelReason,
      version: receipt.version,
    });
    if (!parsed.success) {
      setCancelError(parsed.error.issues[0]?.message ?? 'Reason (min 5 chars) required.');
      return;
    }
    setActionBusy(true);
    try {
      await cancelReceipt(receipt.id, parsed.data);
      pushToast({ title: 'Receiving session cancelled', tone: 'success' });
      setCancelOpen(false);
      await loadReceipt();
    } catch (err: unknown) {
      setCancelError(
        err instanceof ApiClientError ? `${err.message} (${err.code})` : 'Failed to cancel receipt.',
      );
    } finally {
      setActionBusy(false);
    }
  }

  const expectedLineColumns: ColumnDef<InboundLine>[] = [
    { key: 'lineNumber', header: '#', numeric: true, render: (l) => l.lineNumber },
    {
      key: 'sku',
      header: 'Product',
      render: (l) => `${l.skuCode ?? l.productId}${l.productName ? ` — ${l.productName}` : ''}`,
    },
    {
      key: 'expected',
      header: 'Expected (UOM / Base)',
      numeric: true,
      render: (l) => `${l.expectedQty} ${l.expectedUomCode} (${l.expectedBaseQty} base)`,
    },
    {
      key: 'received',
      header: 'Received / Remaining (Base)',
      numeric: true,
      render: (l) => {
        const diff = Number((l.receivedAcceptedBaseQty - l.expectedBaseQty).toFixed(4));
        const suffix =
          diff === 0
            ? 'Matched'
            : diff > 0
              ? `+${diff} over`
              : `${Math.abs(diff)} remaining`;
        return `${l.receivedAcceptedBaseQty} / ${l.expectedBaseQty} (${suffix})`;
      },
    },
    {
      key: 'status',
      header: 'Status',
      render: (l) => (
        <StatusBadge tone={INBOUND_LINE_STATUS_TONE[l.lineStatus]}>{l.lineStatus}</StatusBadge>
      ),
    },
    {
      key: 'action',
      header: 'Action',
      render: (l) =>
        receipt.status === 'in_progress' && canReceive ? (
          <Button size="sm" variant="secondary" onClick={() => openRecordLineDrawer(l)}>
            Record Count
          </Button>
        ) : (
          '—'
        ),
    },
  ];

  const receiptLineColumns: ColumnDef<ReceiptLine>[] = [
    {
      key: 'sku',
      header: 'Product',
      render: (l) => `${l.skuCode ?? l.productId}${l.productName ? ` — ${l.productName}` : ''}`,
    },
    {
      key: 'counted',
      header: 'Counted',
      numeric: true,
      render: (l) => `${l.countedQty} ${l.countedUomCode}`,
    },
    { key: 'accepted', header: 'Accepted (Base)', numeric: true, render: (l) => l.acceptedBaseQty },
    { key: 'damaged', header: 'Damaged (Base)', numeric: true, render: (l) => l.damagedBaseQty },
    { key: 'rejected', header: 'Rejected (Base)', numeric: true, render: (l) => l.rejectedBaseQty },
    {
      key: 'handoff',
      header: 'Putaway Handoff',
      render: (l) => (
        <StatusBadge tone={PUTAWAY_HANDOFF_TONE[l.putawayHandoffStatus]}>
          {l.putawayHandoffStatus}
        </StatusBadge>
      ),
    },
    {
      key: 'tracking',
      header: 'Tracking',
      render: (l) =>
        l.tracking && l.tracking.length > 0
          ? l.tracking
              .map((t) =>
                [t.batchNumber && `Lot:${t.batchNumber}`, t.serialNumber && `SN:${t.serialNumber}`, t.expiryDate && `Exp:${t.expiryDate}`]
                  .filter(Boolean)
                  .join(' '),
              )
              .join('; ')
          : '—',
    },
  ];

  const discrepancyColumns: ColumnDef<ReceiptDiscrepancy>[] = [
    { key: 'type', header: 'Type', render: (d) => d.discrepancyType },
    {
      key: 'expected',
      header: 'Expected (Base)',
      numeric: true,
      render: (d) => (hideExpected ? 'Hidden' : d.expectedBaseQty),
    },
    { key: 'actual', header: 'Actual (Base)', numeric: true, render: (d) => d.actualBaseQty },
    {
      key: 'variance',
      header: 'Variance',
      numeric: true,
      render: (d) => (hideExpected ? 'Hidden' : d.varianceBaseQty),
    },
    { key: 'reason', header: 'Reason', render: (d) => d.reason },
    {
      key: 'status',
      header: 'Resolution',
      render: (d) => (
        <StatusBadge tone={DISCREPANCY_STATUS_TONE[d.resolutionStatus]}>
          {d.resolutionStatus}
        </StatusBadge>
      ),
    },
    {
      key: 'action',
      header: 'Approval',
      render: (d) => {
        if (isImmutable || d.resolutionStatus !== 'pending') {
          return d.resolutionNotes ?? '—';
        }
        if (!canApprove || isSelfReceiver) {
          return isSelfReceiver ? 'Non-self approver required' : 'Supervisor approval required';
        }
        return (
          <div style={{ display: 'flex', gap: 'var(--space-1)' }}>
            <Button
              size="sm"
              variant="primary"
              onClick={() => {
                setResolveError(null);
                setResolutionStatus('approved');
                setResolutionNotes('');
                setResolveTarget(d);
              }}
            >
              Approve
            </Button>
            <Button
              size="sm"
              variant="danger"
              onClick={() => {
                setResolveError(null);
                setResolutionStatus('rejected');
                setResolutionNotes('');
                setResolveTarget(d);
              }}
            >
              Reject
            </Button>
          </div>
        );
      },
    },
  ];

  return (
    <AppShell
      title={receipt.grnNumber}
      subtitle={receipt.isBlindReceiving ? 'Blind Receiving Session' : 'Receiving Session & GRN'}
      breadcrumbs={[
        { label: 'Inbound & Receiving', href: '/inbound' },
        ...(receipt.inboundOrderId
          ? [{ label: 'Inbound Order', href: `/inbound/${receipt.inboundOrderId}` }]
          : []),
        { label: receipt.grnNumber },
      ]}
      headerActions={
        <div style={{ display: 'flex', gap: 'var(--space-2)', flexWrap: 'wrap' }}>
          <StatusBadge tone={RECEIPT_STATUS_TONE[receipt.status]}>
            {RECEIPT_STATUS_LABEL[receipt.status]}
          </StatusBadge>
          {receipt.status === 'in_progress' && canReceive ? (
            <>
              <Button variant="secondary" onClick={() => openRecordLineDrawer()}>
                <Plus size={14} style={{ marginRight: 'var(--space-1)' }} />
                Record Line
              </Button>
              {receipt.hasDiscrepancies ? (
                <Button variant="secondary" onClick={() => setSubmitConfirmOpen(true)}>
                  Submit for Approval
                </Button>
              ) : null}
            </>
          ) : null}
          {canComplete ? (
            <Button variant="primary" onClick={() => setCompleteOpen(true)}>
              Complete GRN
            </Button>
          ) : null}
          {receipt.status === 'in_progress' && canPlan ? (
            <Button variant="danger" onClick={() => setCancelOpen(true)}>
              Cancel Session
            </Button>
          ) : null}
        </div>
      }
    >
      {receipt.status === 'completed' ? (
        <Alert tone="success" title="Completed GRN — Immutable">
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 'var(--space-1)' }}>
            <Lock size={14} />
            This GRN is finalized and read-only. Accepted quantities are marked{' '}
            <strong>awaiting_putaway</strong> for WH-05 Putaway and are not yet pickable.
          </span>
        </Alert>
      ) : null}

      {hideExpected ? (
        <Alert tone="info" title="Blind Receiving Mode">
          Expected quantities are hidden during blind receiving. Record physical counts only.
        </Alert>
      ) : null}

      {receipt.hasDiscrepancies && isSelfReceiver && receipt.status !== 'completed' ? (
        <Alert tone="warning" title="Non-Self Approval Required">
          Discrepancies exist on this receipt. Because you initiated this receiving session, another
          authorized supervisor, manager, or controller must resolve discrepancies and complete the
          GRN.
        </Alert>
      ) : null}

      <Card>
        <CardHeader title="Session & GRN Details" />
        <CardBody>
          <div className="detail-grid">
            <div><strong>GRN Number:</strong> {receipt.grnNumber}</div>
            <div><strong>Mode:</strong> {receipt.isBlindReceiving ? 'Blind Receiving' : 'Expected'}</div>
            <div>
              <strong>Inbound Order:</strong>{' '}
              {receipt.inboundOrderId ? (
                <Link to={`/inbound/${receipt.inboundOrderId}`} className="table-link">
                  View Inbound Order
                </Link>
              ) : (
                'Blind (No Inbound Order)'
              )}
            </div>
            <div><strong>Has Discrepancies:</strong> {receipt.hasDiscrepancies ? 'Yes' : 'No'}</div>
            <div><strong>Completed At:</strong> {formatDateTime(receipt.completedAt)}</div>
            <div><strong>Approved At:</strong> {formatDateTime(receipt.approvedAt)}</div>
            <div><strong>Approval Reason:</strong> {receipt.approvalReason ?? '—'}</div>
            <div><strong>Version:</strong> {receipt.version}</div>
          </div>
        </CardBody>
      </Card>

      {!hideExpected && receipt.expectedLines && receipt.expectedLines.length > 0 ? (
        <Card>
          <CardHeader title="Expected Inbound Lines" />
          <CardBody>
            <DataTable
              columns={expectedLineColumns}
              rows={receipt.expectedLines}
              getRowKey={(l) => l.id}
            />
          </CardBody>
        </Card>
      ) : null}

      <Card>
        <CardHeader title="Counted Receipt Lines" />
        <CardBody>
          <DataTable
            columns={receiptLineColumns}
            rows={receipt.lines}
            getRowKey={(l) => l.id}
            emptyTitle="No lines counted yet"
            emptyDescription="Use Record Line to enter counted, accepted, damaged, and rejected quantities."
          />
        </CardBody>
      </Card>

      <Card>
        <CardHeader title="Discrepancies & Approvals" />
        <CardBody>
          <DataTable
            columns={discrepancyColumns}
            rows={receipt.discrepancies}
            getRowKey={(d) => d.id}
            emptyTitle="No discrepancies"
            emptyDescription="All counted lines match expected quantities without damage or overrides."
          />
        </CardBody>
      </Card>

      {/* Record Receipt Line Drawer */}
      <Drawer
        open={lineOpen}
        onClose={() => setLineOpen(false)}
        title="Record Receipt Line"
        >
        <form id="record-line-form" onSubmit={handleRecordLineSubmit} className="stack-form">
          {lineError ? <Alert tone="danger" title="Validation / API Error">{lineError}</Alert> : null}
          <FormField id="wh04-f-1" label="Product" required>
            <Select
              value={lineProductId}
              onChange={(e) => setLineProductId(e.target.value)}
              options={products.map((p) => ({ value: p.id, label: `${p.skuCode} — ${p.name}` }))}
            />
          </FormField>
          {selectedProductDetail ? (
            <Alert tone="info" title="Product Tracking Requirements">
              Batch: {selectedProductDetail.trackBatch ? 'Required' : 'Optional'} | Serial:{' '}
              {selectedProductDetail.trackSerial ? 'Required (qtyBase = 1)' : 'Optional'} | Expiry:{' '}
              {selectedProductDetail.trackExpiry ? 'Required' : 'Optional'}
            </Alert>
          ) : null}
          <FormField id="wh04-f-2" label="Counted UOM" required>
            <Select
              value={lineUom}
              onChange={(e) => setLineUom(e.target.value as ProductUomCode)}
              options={
                selectedProductDetail?.uoms.length
                  ? selectedProductDetail.uoms.map((u) => ({
                      value: u.uomCode,
                      label: `${u.uomCode} (x${u.baseQuantityMultiplier})`,
                    }))
                  : [{ value: lineUom, label: lineUom }]
              }
            />
          </FormField>
          <FormField id="wh04-f-3" label="Counted Quantity" required>
            <Input
              type="number"
              step="0.0001"
              min="0"
              value={countedQty}
              onChange={(e) => {
                const nextCounted = e.target.value;
                setCountedQty(nextCounted);
                const c = Number(nextCounted) || 0;
                const d = Number(damagedQty) || 0;
                const r = Number(rejectedQty) || 0;
                setAcceptedQty(String(Math.max(0, Number((c - d - r).toFixed(4)))));
              }}
            />
          </FormField>
          <FormField id="wh04-f-4" label="Accepted Quantity" required helperText="Auto-calculated as Counted − Damaged − Rejected (editable).">
            <Input type="number" step="0.0001" min="0" value={acceptedQty} onChange={(e) => setAcceptedQty(e.target.value)} />
          </FormField>
          <FormField id="wh04-f-5" label="Damaged Quantity">
            <Input
              type="number"
              step="0.0001"
              min="0"
              value={damagedQty}
              onChange={(e) => {
                const nextDamaged = e.target.value;
                setDamagedQty(nextDamaged);
                const c = Number(countedQty) || 0;
                const d = Number(nextDamaged) || 0;
                const r = Number(rejectedQty) || 0;
                setAcceptedQty(String(Math.max(0, Number((c - d - r).toFixed(4)))));
              }}
            />
          </FormField>
          {Number(damagedQty) > 0 ? (
            <FormField id="wh04-f-6" label="Damage Reason" required helperText="Minimum 5 characters.">
              <Textarea value={damageReason} onChange={(e) => setDamageReason(e.target.value)} />
            </FormField>
          ) : null}
          <FormField id="wh04-f-7" label="Rejected Quantity">
            <Input
              type="number"
              step="0.0001"
              min="0"
              value={rejectedQty}
              onChange={(e) => {
                const nextRejected = e.target.value;
                setRejectedQty(nextRejected);
                const c = Number(countedQty) || 0;
                const d = Number(damagedQty) || 0;
                const r = Number(nextRejected) || 0;
                setAcceptedQty(String(Math.max(0, Number((c - d - r).toFixed(4)))));
              }}
            />
          </FormField>

          {(() => {
            const activeUom = selectedProductDetail?.uoms.find((u) => u.uomCode === lineUom);
            const mult = activeUom?.baseQuantityMultiplier ?? 1;
            const baseUom = selectedProductDetail?.baseUom ?? 'base';
            const cNum = Number(countedQty) || 0;
            const aNum = Number(acceptedQty) || 0;
            const dNum = Number(damagedQty) || 0;
            const rNum = Number(rejectedQty) || 0;
            const splitSum = Number((aNum + dNum + rNum).toFixed(4));
            const splitMismatch = Math.abs(splitSum - cNum) > 0.0001;
            const countedBase = Number((cNum * mult).toFixed(4));
            const acceptedBase = Number((aNum * mult).toFixed(4));
            const matchedExpected =
              !receipt.isBlindReceiving
                ? (receipt.expectedLines ?? []).find(
                    (il: InboundLine) =>
                      (lineInboundLineId && il.id === lineInboundLineId) ||
                      (!lineInboundLineId && il.productId === lineProductId),
                  )
                : undefined;
            const projectedBase = matchedExpected
              ? Number((matchedExpected.receivedAcceptedBaseQty + acceptedBase).toFixed(4))
              : null;
            const variance =
              matchedExpected && projectedBase !== null
                ? Number((projectedBase - matchedExpected.expectedBaseQty).toFixed(4))
                : null;

            return (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-2)' }}>
                {splitMismatch ? (
                  <Alert tone="danger" title="Quantity Split Mismatch">
                    Accepted ({aNum}) + Damaged ({dNum}) + Rejected ({rNum}) = {splitSum}, which does not equal Counted ({cNum}).
                  </Alert>
                ) : null}
                <Alert
                  tone={variance !== null && variance > 0 ? 'warning' : 'info'}
                  title="UOM Conversion & Reconciliation Proof"
                >
                  <div>
                    Conversion: <strong>1 {lineUom} = {mult} {baseUom}</strong> · This count:{' '}
                    <strong>{cNum} {lineUom} = {countedBase} {baseUom}</strong>
                  </div>
                  {matchedExpected && projectedBase !== null && variance !== null ? (
                    <div style={{ marginTop: '4px' }}>
                      Expected: <strong>{matchedExpected.expectedQty} {matchedExpected.expectedUomCode} ({matchedExpected.expectedBaseQty} {baseUom})</strong> ·
                      Already accepted: <strong>{matchedExpected.receivedAcceptedBaseQty} {baseUom}</strong> ·
                      Projected: <strong>{projectedBase} {baseUom}</strong>{' '}
                      ({variance === 0
                        ? 'Exact Match'
                        : variance > 0
                          ? `Overage +${variance} ${baseUom}`
                          : `Remaining ${Math.abs(variance)} ${baseUom}`})
                    </div>
                  ) : null}
                </Alert>
              </div>
            );
          })()}

          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: 'var(--space-2)' }}>
            <strong>Lot / Serial / Expiry Tracking</strong>
            <Button type="button" size="sm" variant="secondary" onClick={addTrackingDraft}>
              <Plus size={14} style={{ marginRight: 'var(--space-1)' }} />
              Add Tracking Entry
            </Button>
          </div>

          {trackingEntries.map((entry, idx) => (
            <div
              key={idx}
              style={{
                border: '1px solid var(--color-border)',
                borderRadius: 'var(--radius-md)',
                padding: 'var(--space-2)',
                display: 'flex',
                flexDirection: 'column',
                gap: 'var(--space-2)',
              }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <span>Entry #{idx + 1}</span>
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  onClick={() =>
                    setTrackingEntries((prev) => prev.filter((_, i) => i !== idx))
                  }
                >
                  <Trash2 size={14} />
                </Button>
              </div>
              <FormField id="wh04-f-8" label="Disposition">
                <Select
                  value={entry.disposition}
                  onChange={(e) =>
                    setTrackingEntries((prev) =>
                      prev.map((item, i) =>
                        i === idx ? { ...item, disposition: e.target.value as ReceiptDisposition } : item,
                      ),
                    )
                  }
                  options={[
                    { value: 'accepted', label: 'Accepted' },
                    { value: 'damaged', label: 'Damaged' },
                    { value: 'rejected', label: 'Rejected' },
                  ]}
                />
              </FormField>
              <FormField id="wh04-f-9" label="Batch / Lot Number">
                <Input
                  value={entry.batchNumber}
                  onChange={(e) =>
                    setTrackingEntries((prev) =>
                      prev.map((item, i) => (i === idx ? { ...item, batchNumber: e.target.value } : item)),
                    )
                  }
                />
              </FormField>
              <FormField id="wh04-f-10" label="Serial Number">
                <Input
                  value={entry.serialNumber}
                  onChange={(e) =>
                    setTrackingEntries((prev) =>
                      prev.map((item, i) => (i === idx ? { ...item, serialNumber: e.target.value } : item)),
                    )
                  }
                />
              </FormField>
              <FormField id="wh04-f-11" label="Expiry Date">
                <Input
                  type="date"
                  value={entry.expiryDate}
                  onChange={(e) =>
                    setTrackingEntries((prev) =>
                      prev.map((item, i) => (i === idx ? { ...item, expiryDate: e.target.value } : item)),
                    )
                  }
                />
              </FormField>
              <FormField id="wh04-f-12" label="Base Qty">
                <Input
                  type="number"
                  step="0.0001"
                  min="0.0001"
                  value={entry.qtyBase}
                  onChange={(e) =>
                    setTrackingEntries((prev) =>
                      prev.map((item, i) => (i === idx ? { ...item, qtyBase: e.target.value } : item)),
                    )
                  }
                />
              </FormField>
              <FormField id="wh04-f-13" label="Shelf-Life Override Reason (if short expiry)">
                <Input
                  value={entry.shelfLifeOverrideReason}
                  onChange={(e) =>
                    setTrackingEntries((prev) =>
                      prev.map((item, i) =>
                        i === idx ? { ...item, shelfLifeOverrideReason: e.target.value } : item,
                      ),
                    )
                  }
                />
              </FormField>
            </div>
          ))}
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 'var(--space-2)' }}>
            <Button variant="secondary" onClick={() => setLineOpen(false)}>Cancel</Button>
            <Button type="submit" form="record-line-form" variant="primary" disabled={lineSubmitting}>
              {lineSubmitting ? 'Recording...' : 'Save Count'}
            </Button>
          </div>
        </form>
      </Drawer>

      {/* Resolve Discrepancy Drawer */}
      <Drawer
        open={Boolean(resolveTarget)}
        onClose={() => setResolveTarget(null)}
        title={`Resolve ${resolveTarget?.discrepancyType ?? 'Discrepancy'}`}
        >
        <form id="resolve-disc-form" onSubmit={handleResolveSubmit} className="stack-form">
          {resolveError ? <Alert tone="danger" title="Error">{resolveError}</Alert> : null}
          <FormField id="wh04-f-14" label="Resolution" required>
            <Select
              value={resolutionStatus}
              onChange={(e) => setResolutionStatus(e.target.value as 'approved' | 'rejected')}
              options={[
                { value: 'approved', label: 'Approve' },
                { value: 'rejected', label: 'Reject' },
              ]}
            />
          </FormField>
          <FormField id="wh04-f-15" label="Resolution Notes" required helperText="Minimum 5 characters.">
            <Textarea
              value={resolutionNotes}
              onChange={(e) => setResolutionNotes(e.target.value)}
              placeholder="Document dock verification notes"
            />
          </FormField>
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 'var(--space-2)' }}>
            <Button variant="secondary" onClick={() => setResolveTarget(null)}>Cancel</Button>
            <Button
              type="submit"
              form="resolve-disc-form"
              variant={resolutionStatus === 'approved' ? 'primary' : 'danger'}
              disabled={actionBusy}
            >
              {actionBusy ? 'Submitting...' : `Confirm ${resolutionStatus}`}
            </Button>
          </div>
        </form>
      </Drawer>

      {/* Complete GRN Drawer */}
      <Drawer
        open={completeOpen}
        onClose={() => setCompleteOpen(false)}
        title={`Complete ${receipt.grnNumber}`}
        >
        <form id="complete-grn-form" onSubmit={handleCompleteSubmit} className="stack-form">
          <Alert tone="info" title="Putaway Handoff">
            Accepted quantities will transition to <strong>awaiting_putaway</strong> for WH-05.
            Completed GRNs are immutable.
          </Alert>
          {completeError ? <Alert tone="danger" title="Error">{completeError}</Alert> : null}
          {receipt.hasDiscrepancies ? (
            <FormField id="wh04-f-16" label="Approval Reason" helperText="Optional supervisor completion note (min 5 chars if provided).">
              <Textarea
                value={approvalReason}
                onChange={(e) => setApprovalReason(e.target.value)}
                placeholder="Approved variance / quarantine handling"
              />
            </FormField>
          ) : null}
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 'var(--space-2)' }}>
            <Button variant="secondary" onClick={() => setCompleteOpen(false)}>Cancel</Button>
            <Button type="submit" form="complete-grn-form" variant="primary" disabled={actionBusy}>
              {actionBusy ? 'Completing...' : 'Issue Immutable GRN'}
            </Button>
          </div>
        </form>
      </Drawer>

      {/* Cancel Receipt Drawer */}
      <Drawer
        open={cancelOpen}
        onClose={() => setCancelOpen(false)}
        title={`Cancel ${receipt.grnNumber}`}
        >
        <form id="cancel-receipt-form" onSubmit={handleCancelSubmit} className="stack-form">
          {cancelError ? <Alert tone="danger" title="Error">{cancelError}</Alert> : null}
          <FormField id="wh04-f-17" label="Cancellation Reason" required>
            <Textarea
              value={cancelReason}
              onChange={(e) => setCancelReason(e.target.value)}
              placeholder="Minimum 5 characters"
            />
          </FormField>
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 'var(--space-2)' }}>
            <Button variant="secondary" onClick={() => setCancelOpen(false)}>Keep Session</Button>
            <Button type="submit" form="cancel-receipt-form" variant="danger" disabled={actionBusy}>
              {actionBusy ? 'Cancelling...' : 'Confirm Cancel'}
            </Button>
          </div>
        </form>
      </Drawer>

      <ConfirmationDialog
        open={submitConfirmOpen}
        onCancel={() => setSubmitConfirmOpen(false)}
        onConfirm={() => void handleSubmitForApproval()}
        title="Submit Receipt for Approval"
        description="Submit this receiving session for supervisor discrepancy approval?"
        confirmLabel="Submit"
      />
    </AppShell>
  );
}
