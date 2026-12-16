import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  CreateCycleCountSessionSchema,
  CreateInventoryAdjustmentSchema,
  CreateWh06ReconciliationSchema,
  StateTransitionInputSchema,
  WH06_MANAGE_ROLES,
  type Client,
  type CycleCountSession,
  type InventoryAdjustment,
  type InventoryBalance,
  type InventoryLedgerEntry,
  type InventoryMovementType,
  type Location,
  type Product,
  type PutawayOperator,
  type ReconciliationType,
  type StockState,
  type Wh06Reconciliation,
} from '@ops/contracts';
import {
  Alert,
  Button,
  Checkbox,
  ConfirmationDialog,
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
  Tabs,
  Textarea,
  useToast,
  type ColumnDef,
} from '@ops/ui';
import { useAuth } from '../../app/AuthContext.js';
import { useSyncedClientFilter } from '../../app/ClientContext.js';
import { useSyncedWarehouseFilter } from '../../app/WarehouseContext.js';
import { AppShell } from '../../layouts/AppShell.js';
import { ClientLookup, WarehouseLookup } from '../../components/EntityLookups.js';
import { ApiClientError } from '../../services/apiClient.js';
import { listLocations } from '../../services/wh01Client.js';
import { listClients } from '../../services/wh02Client.js';
import { listProducts } from '../../services/wh03Client.js';
import { listPutawayOperators } from '../../services/wh05Client.js';
import {
  approveInventoryAdjustment,
  createCycleCountSession,
  createWh06Reconciliation,
  listCycleCountSessions,
  listInventoryAdjustments,
  listInventoryBalances,
  listInventoryLedger,
  listWh06Reconciliations,
  rejectInventoryAdjustment,
  requestInventoryAdjustment,
  transitionStockState,
} from '../../services/wh06Client.js';
import {
  ADJUSTMENT_STATUS_LABEL,
  ADJUSTMENT_STATUS_TONE,
  CYCLE_COUNT_STATUS_LABEL,
  CYCLE_COUNT_STATUS_TONE,
  formatDateTime,
  MOVEMENT_TYPE_LABEL,
  RECONCILIATION_TYPE_LABEL,
  STOCK_STATE_LABEL,
  STOCK_STATE_TONE,
} from './inventoryStatus.js';

type InventoryTab = 'balances' | 'ledger' | 'adjustments' | 'cycle-counts' | 'reconciliations';

function makeKey(prefix: string): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}-${crypto.randomUUID()}`;
  }
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

export function InventoryWorkspacePage() {
  const { pushToast } = useToast();
  const navigate = useNavigate();
  const { user, hasAnyRole, canAccessWarehouse } = useAuth();
  const canManage = hasAnyRole(WH06_MANAGE_ROLES);

  const [activeTab, setActiveTab] = useState<InventoryTab>('balances');

  // Reference data
  const { warehouses: allWarehouses, warehouseFilter, setWarehouseFilter } = useSyncedWarehouseFilter();
  const warehouses = useMemo(
    () => allWarehouses.filter((w) => canAccessWarehouse(w.id)),
    [allWarehouses, canAccessWarehouse],
  );
  const [clients, setClients] = useState<Client[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [locations, setLocations] = useState<Location[]>([]);
  const [operators, setOperators] = useState<PutawayOperator[]>([]);

  // Shared Filters
  const { clientFilter, setClientFilter } = useSyncedClientFilter();
  const [stockStateFilter, setStockStateFilter] = useState('');
  const [batchFilter, setBatchFilter] = useState('');
  const [serialFilter, setSerialFilter] = useState('');
  const [positiveOnly, setPositiveOnly] = useState(true);
  const [movementTypeFilter, setMovementTypeFilter] = useState('');
  const [adjustmentStatusFilter, setAdjustmentStatusFilter] = useState('');
  const [cycleCountStatusFilter, setCycleCountStatusFilter] = useState('');
  const [reconStatusFilter, setReconStatusFilter] = useState('');

  // List States
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [totalItems, setTotalItems] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [balances, setBalances] = useState<InventoryBalance[]>([]);
  const [ledger, setLedger] = useState<InventoryLedgerEntry[]>([]);
  const [adjustments, setAdjustments] = useState<InventoryAdjustment[]>([]);
  const [cycleCounts, setCycleCounts] = useState<CycleCountSession[]>([]);
  const [reconciliations, setReconciliations] = useState<Wh06Reconciliation[]>([]);

  // State Transition Drawer + Confirm
  const [transferTarget, setTransferTarget] = useState<InventoryBalance | null>(null);
  const [transferToState, setTransferToState] = useState<StockState>('quarantined');
  const [transferQty, setTransferQty] = useState('');
  const [transferReasonCode, setTransferReasonCode] = useState('QA_HOLD');
  const [transferReasonNotes, setTransferReasonNotes] = useState('');
  const [transferKey, setTransferKey] = useState('');
  const [transferError, setTransferError] = useState<string | null>(null);
  const [transferConfirmOpen, setTransferConfirmOpen] = useState(false);
  const [busy, setBusy] = useState(false);

  // Adjustment Request Drawer + Detail/Decision
  const [adjOpen, setAdjOpen] = useState(false);
  const [adjWhId, setAdjWhId] = useState('');
  const [adjClientId, setAdjClientId] = useState('');
  const [adjProductId, setAdjProductId] = useState('');
  const [adjLocationId, setAdjLocationId] = useState('');
  const [adjState, setAdjState] = useState<StockState>('available');
  const [adjDir, setAdjDir] = useState<'increase' | 'decrease'>('increase');
  const [adjQty, setAdjQty] = useState('1');
  const [adjReasonCode, setAdjReasonCode] = useState('MANUAL_ADJ');
  const [adjReasonNotes, setAdjReasonNotes] = useState('');
  const [adjKey, setAdjKey] = useState('');
  const [adjError, setAdjError] = useState<string | null>(null);
  const [approveAdjTarget, setApproveAdjTarget] = useState<InventoryAdjustment | null>(null);
  const [rejectAdjTarget, setRejectAdjTarget] = useState<InventoryAdjustment | null>(null);
  const [rejectAdjReason, setRejectAdjReason] = useState('');

  // Cycle Count Create Drawer
  const [ccOpen, setCcOpen] = useState(false);
  const [ccWhId, setCcWhId] = useState('');
  const [ccClientId, setCcClientId] = useState('');
  const [ccScopeType, setCcScopeType] = useState<'location' | 'product' | 'mixed'>('location');
  const [ccBlind, setCcBlind] = useState(true);
  const [ccAssignedTo, setCcAssignedTo] = useState('');
  const [ccError, setCcError] = useState<string | null>(null);

  // WH-05 Reconciliation Drawer
  const [reconOpen, setReconOpen] = useState(false);
  const [reconExcId, setReconExcId] = useState('');
  const [reconType, setReconType] = useState<ReconciliationType>('shortfall_writeoff');
  const [reconNotes, setReconNotes] = useState('');
  const [reconKey, setReconKey] = useState('');
  const [reconError, setReconError] = useState<string | null>(null);

  const loadReferenceData = useCallback(async () => {
    try {
      const [clRes, prodRes] = await Promise.allSettled([
        listClients({
          pageSize: 100,
          ...(warehouseFilter ? { warehouseId: warehouseFilter } : {}),
        }),
        listProducts({ pageSize: 100 }),
      ]);
      if (clRes.status === 'fulfilled') {
        setClients(clRes.value.items);
        if (clRes.value.items[0]) {
          setAdjClientId((prev) => prev || clRes.value.items[0]!.id);
        }
      }
      if (prodRes.status === 'fulfilled') {
        setProducts(prodRes.value.items);
        if (prodRes.value.items[0]) {
          setAdjProductId((prev) => prev || prodRes.value.items[0]!.id);
        }
      }
    } catch {
      // Non-fatal
    }
  }, [warehouseFilter]);

  useEffect(() => {
    const defaultWh = warehouseFilter || warehouses[0]?.id || '';
    if (defaultWh) {
      setAdjWhId((prev) => prev || defaultWh);
      setCcWhId((prev) => prev || defaultWh);
    }
  }, [warehouseFilter, warehouses]);

  useEffect(() => {
    void loadReferenceData();
  }, [loadReferenceData]);

  useEffect(() => {
    const whId = adjWhId || ccWhId;
    if (!whId) return;
    void Promise.allSettled([
      listLocations(whId, { pageSize: 100, status: 'active' }),
      canManage ? listPutawayOperators(whId) : Promise.resolve({ items: [] }),
    ]).then(([locRes, opRes]) => {
      if (locRes.status === 'fulfilled') {
        const storable = locRes.value.items.filter((l) => l.isLeafStorable);
        setLocations(storable);
        if (storable[0]) setAdjLocationId((prev) => prev || storable[0]!.id);
      }
      if (opRes.status === 'fulfilled') {
        setOperators(opRes.value.items);
      }
    });
  }, [adjWhId, ccWhId, canManage]);

  const loadTab = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      if (activeTab === 'balances') {
        const res = await listInventoryBalances({
          page,
          pageSize: 25,
          warehouseId: warehouseFilter || undefined,
          clientId: clientFilter || undefined,
          stockState: (stockStateFilter as StockState) || undefined,
          batchNumber: batchFilter.trim() || undefined,
          serialNumber: serialFilter.trim() || undefined,
          positiveOnly,
        });
        setBalances(res.items);
        setTotalPages(res.pagination.totalPages);
        setTotalItems(res.pagination.totalItems);
      } else if (activeTab === 'ledger') {
        const res = await listInventoryLedger({
          page,
          pageSize: 25,
          warehouseId: warehouseFilter || undefined,
          clientId: clientFilter || undefined,
          stockState: (stockStateFilter as StockState) || undefined,
          movementType: (movementTypeFilter as InventoryMovementType) || undefined,
        });
        setLedger(res.items);
        setTotalPages(res.pagination.totalPages);
        setTotalItems(res.pagination.totalItems);
      } else if (activeTab === 'adjustments') {
        const res = await listInventoryAdjustments({
          page,
          pageSize: 25,
          warehouseId: warehouseFilter || undefined,
          clientId: clientFilter || undefined,
          status: (adjustmentStatusFilter as InventoryAdjustment['status']) || undefined,
        });
        setAdjustments(res.items);
        setTotalPages(res.pagination.totalPages);
        setTotalItems(res.pagination.totalItems);
      } else if (activeTab === 'cycle-counts') {
        const res = await listCycleCountSessions({
          page,
          pageSize: 25,
          warehouseId: warehouseFilter || undefined,
          status: (cycleCountStatusFilter as CycleCountSession['status']) || undefined,
        });
        setCycleCounts(res.items);
        setTotalPages(res.pagination.totalPages);
        setTotalItems(res.pagination.totalItems);
      } else {
        const res = await listWh06Reconciliations({
          page,
          pageSize: 25,
          warehouseId: warehouseFilter || undefined,
          status: (reconStatusFilter as Wh06Reconciliation['status']) || undefined,
        });
        setReconciliations(res.items);
        setTotalPages(res.pagination.totalPages);
        setTotalItems(res.pagination.totalItems);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load inventory data.');
    } finally {
      setLoading(false);
    }
  }, [
    activeTab,
    page,
    warehouseFilter,
    clientFilter,
    stockStateFilter,
    batchFilter,
    serialFilter,
    positiveOnly,
    movementTypeFilter,
    adjustmentStatusFilter,
    cycleCountStatusFilter,
    reconStatusFilter,
  ]);

  useEffect(() => {
    void loadTab();
  }, [loadTab]);

  const warehouseMap = useMemo(
    () => new Map(warehouses.map((w) => [w.id, `${w.code} — ${w.name}`])),
    [warehouses],
  );
  const clientMap = useMemo(
    () => new Map(clients.map((c) => [c.id, `${c.code} — ${c.displayName}`])),
    [clients],
  );

  function openTransferDrawer(bal: InventoryBalance) {
    setTransferTarget(bal);
    const nextState: StockState = bal.stockState === 'available' ? 'quarantined' : 'available';
    setTransferToState(nextState);
    setTransferQty(String(bal.availableQtyBase));
    setTransferReasonCode('STATE_CHANGE');
    setTransferReasonNotes('');
    setTransferKey(makeKey('st'));
    setTransferError(null);
  }

  function handleTransferPrecheck(e: FormEvent) {
    e.preventDefault();
    if (!transferTarget) return;
    setTransferError(null);
    const parsed = StateTransitionInputSchema.safeParse({
      warehouseId: transferTarget.warehouseId,
      clientId: transferTarget.clientId,
      productId: transferTarget.productId,
      locationId: transferTarget.locationId,
      fromState: transferTarget.stockState,
      toState: transferToState,
      batchNumber: transferTarget.batchNumber,
      serialNumber: transferTarget.serialNumber,
      expiryDate: transferTarget.expiryDate,
      qtyBase: Number(transferQty),
      reasonCode: transferReasonCode,
      reasonNotes: transferReasonNotes,
      idempotencyKey: transferKey,
    });
    if (!parsed.success) {
      setTransferError(parsed.error.issues[0]?.message ?? 'Invalid state transition input.');
      return;
    }
    setTransferConfirmOpen(true);
  }

  async function handleTransferConfirmed() {
    if (!transferTarget) return;
    setTransferConfirmOpen(false);
    setBusy(true);
    try {
      await transitionStockState({
        warehouseId: transferTarget.warehouseId,
        clientId: transferTarget.clientId,
        productId: transferTarget.productId,
        locationId: transferTarget.locationId,
        fromState: transferTarget.stockState,
        toState: transferToState,
        batchNumber: transferTarget.batchNumber,
        serialNumber: transferTarget.serialNumber,
        expiryDate: transferTarget.expiryDate,
        qtyBase: Number(transferQty),
        reasonCode: transferReasonCode.trim(),
        reasonNotes: transferReasonNotes.trim(),
        idempotencyKey: transferKey,
      });
      pushToast({ title: 'Stock state updated', tone: 'success' });
      setTransferTarget(null);
      await loadTab();
    } catch (err) {
      setTransferError(err instanceof ApiClientError ? err.message : 'State transition failed.');
    } finally {
      setBusy(false);
    }
  }

  async function handleRequestAdjustment(e: FormEvent) {
    e.preventDefault();
    setAdjError(null);
    const parsed = CreateInventoryAdjustmentSchema.safeParse({
      warehouseId: adjWhId,
      clientId: adjClientId,
      productId: adjProductId,
      locationId: adjLocationId,
      stockState: adjState,
      direction: adjDir,
      qtyBase: Number(adjQty),
      reasonCode: adjReasonCode,
      reasonNotes: adjReasonNotes,
      idempotencyKey: adjKey,
    });
    if (!parsed.success) {
      setAdjError(parsed.error.issues[0]?.message ?? 'Invalid adjustment request.');
      return;
    }
    setBusy(true);
    try {
      await requestInventoryAdjustment(parsed.data);
      pushToast({ title: 'Adjustment requested (pending approval)', tone: 'success' });
      setAdjOpen(false);
      await loadTab();
    } catch (err) {
      setAdjError(err instanceof Error ? err.message : 'Failed to request adjustment.');
    } finally {
      setBusy(false);
    }
  }

  async function handleApproveAdjustmentConfirmed() {
    if (!approveAdjTarget) return;
    const target = approveAdjTarget;
    setApproveAdjTarget(null);
    setBusy(true);
    try {
      await approveInventoryAdjustment(target.id, { version: target.version });
      pushToast({ title: 'Adjustment approved and posted to ledger', tone: 'success' });
      await loadTab();
    } catch (err) {
      pushToast({
        title: 'Approval failed',
        description: err instanceof Error ? err.message : 'Unable to approve adjustment.',
        tone: 'danger',
      });
    } finally {
      setBusy(false);
    }
  }

  async function handleRejectAdjustment(e: FormEvent) {
    e.preventDefault();
    if (!rejectAdjTarget) return;
    setBusy(true);
    try {
      await rejectInventoryAdjustment(rejectAdjTarget.id, {
        version: rejectAdjTarget.version,
        reason: rejectAdjReason.trim() || 'Rejected by controller',
      });
      pushToast({ title: 'Adjustment rejected', tone: 'warning' });
      setRejectAdjTarget(null);
      setRejectAdjReason('');
      await loadTab();
    } catch (err) {
      pushToast({
        title: 'Rejection failed',
        description: err instanceof Error ? err.message : 'Unable to reject adjustment.',
        tone: 'danger',
      });
    } finally {
      setBusy(false);
    }
  }

  async function handleCreateCycleCount(e: FormEvent) {
    e.preventDefault();
    setCcError(null);
    const parsed = CreateCycleCountSessionSchema.safeParse({
      warehouseId: ccWhId,
      clientId: ccClientId || null,
      scopeType: ccScopeType,
      isBlind: ccBlind,
      assignedTo: ccAssignedTo || null,
    });
    if (!parsed.success) {
      setCcError(parsed.error.issues[0]?.message ?? 'Invalid cycle count configuration.');
      return;
    }
    setBusy(true);
    try {
      const created = await createCycleCountSession(parsed.data);
      pushToast({ title: `Cycle count ${created.countNumber} created`, tone: 'success' });
      setCcOpen(false);
      navigate(`/inventory/cycle-counts/${created.id}`);
    } catch (err) {
      setCcError(err instanceof Error ? err.message : 'Unable to create cycle count.');
    } finally {
      setBusy(false);
    }
  }

  async function handleCreateReconciliation(e: FormEvent) {
    e.preventDefault();
    setReconError(null);
    const parsed = CreateWh06ReconciliationSchema.safeParse({
      putawayExceptionId: reconExcId.trim(),
      reconciliationType: reconType,
      resolutionNotes: reconNotes,
      idempotencyKey: reconKey,
    });
    if (!parsed.success) {
      setReconError(parsed.error.issues[0]?.message ?? 'Invalid reconciliation input.');
      return;
    }
    setBusy(true);
    try {
      await createWh06Reconciliation(parsed.data);
      pushToast({ title: 'WH-05 exception reconciled into ledger', tone: 'success' });
      setReconOpen(false);
      await loadTab();
    } catch (err) {
      setReconError(err instanceof Error ? err.message : 'Reconciliation failed.');
    } finally {
      setBusy(false);
    }
  }

  const balanceColumns: ColumnDef<InventoryBalance>[] = [
    {
      key: 'product',
      header: 'Product / SKU',
      render: (row) => (
        <div>
          <div style={{ fontWeight: 600, fontFamily: 'var(--font-mono)' }}>
            {row.skuCode ?? row.productId.slice(0, 8)}
          </div>
          <div className="ops-cell-sub">{row.productName ?? '—'}</div>
        </div>
      ),
    },
    {
      key: 'scope',
      header: 'Warehouse / Client',
      render: (row) => (
        <div>
          <div>{row.warehouseCode ?? warehouseMap.get(row.warehouseId) ?? row.warehouseId.slice(0, 8)}</div>
          <div className="ops-cell-sub">{row.clientName ?? clientMap.get(row.clientId) ?? row.clientId.slice(0, 8)}</div>
        </div>
      ),
    },
    {
      key: 'location',
      header: 'Location',
      render: (row) =>
        row.locationCode ? <code>{row.locationCode}</code> : <code>{row.locationId.slice(0, 8)}</code>,
    },
    {
      key: 'state',
      header: 'Stock State',
      render: (row) => (
        <StatusBadge tone={STOCK_STATE_TONE[row.stockState]}>
          {STOCK_STATE_LABEL[row.stockState]}
        </StatusBadge>
      ),
    },
    {
      key: 'tracking',
      header: 'Tracking',
      render: (row) => {
        if (!row.batchNumber && !row.serialNumber && !row.expiryDate) {
          return <span className="ops-cell-sub">None</span>;
        }
        return (
          <div style={{ fontSize: 'var(--text-xs)' }}>
            {row.serialNumber ? `SN: ${row.serialNumber} ` : ''}
            {row.batchNumber ? `Lot: ${row.batchNumber} ` : ''}
            {row.expiryDate ? `Exp: ${row.expiryDate}` : ''}
          </div>
        );
      },
    },
    {
      key: 'qty',
      header: 'On-Hand / Available',
      render: (row) => (
        <div>
          <strong>
            {row.availableQtyBase} {row.baseUom}
          </strong>{' '}
          avail
          <div className="ops-cell-sub">
            On-Hand: {row.onHandQtyBase} · Reserved: {row.reservedQtyBase}
          </div>
        </div>
      ),
    },
    {
      key: 'actions',
      header: '',
      render: (row) =>
        canManage && row.availableQtyBase > 0 ? (
          <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
            <Button size="sm" variant="secondary" onClick={() => openTransferDrawer(row)}>
              Transfer State
            </Button>
          </div>
        ) : null,
    },
  ];

  const ledgerColumns: ColumnDef<InventoryLedgerEntry>[] = [
    { key: 'createdAt', header: 'Timestamp', render: (row) => formatDateTime(row.createdAt) },
    {
      key: 'entryNumber',
      header: 'Entry #',
      render: (row) => (
        <span style={{ fontWeight: 600, fontFamily: 'var(--font-mono)' }}>{row.entryNumber}</span>
      ),
    },
    { key: 'movement', header: 'Movement', render: (row) => MOVEMENT_TYPE_LABEL[row.movementType] },
    {
      key: 'product',
      header: 'SKU / Location',
      render: (row) => (
        <div>
          <div style={{ fontWeight: 500, fontFamily: 'var(--font-mono)' }}>
            {row.skuCode ?? row.productId.slice(0, 8)}
          </div>
          <div className="ops-cell-sub">{row.locationCode ?? row.locationId.slice(0, 8)}</div>
        </div>
      ),
    },
    {
      key: 'state',
      header: 'State',
      render: (row) => (
        <StatusBadge tone={STOCK_STATE_TONE[row.stockState]}>
          {STOCK_STATE_LABEL[row.stockState]}
        </StatusBadge>
      ),
    },
    {
      key: 'delta',
      header: 'Delta / After',
      render: (row) => (
        <div>
          <strong>
            {row.qtyDeltaBase > 0 ? `+${row.qtyDeltaBase}` : row.qtyDeltaBase} {row.baseUom}
          </strong>
          <div className="ops-cell-sub">After: {row.balanceAfterBase}</div>
        </div>
      ),
    },
    {
      key: 'source',
      header: 'Source',
      render: (row) => (
        <div>
          <div>{row.sourceModule.toUpperCase()} · {row.sourceEntityType}</div>
          <div className="ops-cell-sub">{row.reasonCode ?? row.sourceEntityId.slice(0, 8)}</div>
        </div>
      ),
    },
  ];

  const adjustmentColumns: ColumnDef<InventoryAdjustment>[] = [
    {
      key: 'num',
      header: 'Adjustment #',
      render: (row) => (
        <strong style={{ fontFamily: 'var(--font-mono)' }}>{row.adjustmentNumber}</strong>
      ),
    },
    {
      key: 'scope',
      header: 'Warehouse / State',
      render: (row) => (
        <div>
          <div>{warehouseMap.get(row.warehouseId) ?? row.warehouseId.slice(0, 8)}</div>
          <div className="ops-cell-sub">{STOCK_STATE_LABEL[row.stockState]}</div>
        </div>
      ),
    },
    {
      key: 'qty',
      header: 'Direction & Qty',
      render: (row) => `${row.direction === 'increase' ? '+' : '-'}${row.qtyBase}`,
    },
    { key: 'reason', header: 'Reason', render: (row) => `${row.reasonCode}: ${row.reasonNotes}` },
    {
      key: 'status',
      header: 'Status',
      render: (row) => (
        <StatusBadge tone={ADJUSTMENT_STATUS_TONE[row.status]}>
          {ADJUSTMENT_STATUS_LABEL[row.status]}
        </StatusBadge>
      ),
    },
    {
      key: 'actions',
      header: '',
      render: (row) => {
        if (row.status !== 'pending_approval' || !canManage) return null;
        const isSelf = Boolean(user && row.requestedBy === user.id);
        return (
          <div style={{ display: 'flex', gap: 'var(--space-2)', justifyContent: 'flex-end', alignItems: 'center' }}>
            {isSelf ? (
              <span className="ops-cell-sub">Self-approval blocked</span>
            ) : (
              <Button size="sm" variant="primary" onClick={() => setApproveAdjTarget(row)}>
                Approve
              </Button>
            )}
            <Button size="sm" variant="secondary" onClick={() => { setRejectAdjTarget(row); setRejectAdjReason(''); }}>
              Reject
            </Button>
          </div>
        );
      },
    },
  ];

  const cycleCountColumns: ColumnDef<CycleCountSession>[] = [
    {
      key: 'num',
      header: 'Count #',
      render: (row) => (
        <strong style={{ fontFamily: 'var(--font-mono)' }}>{row.countNumber}</strong>
      ),
    },
    { key: 'wh', header: 'Warehouse', render: (row) => warehouseMap.get(row.warehouseId) ?? row.warehouseId.slice(0, 8) },
    { key: 'scope', header: 'Scope', render: (row) => `${row.scopeType} · ${row.isBlind ? 'Blind' : 'Guided'}` },
    {
      key: 'status',
      header: 'Status',
      render: (row) => (
        <StatusBadge tone={CYCLE_COUNT_STATUS_TONE[row.status]}>
          {CYCLE_COUNT_STATUS_LABEL[row.status]}
        </StatusBadge>
      ),
    },
    { key: 'created', header: 'Created', render: (row) => formatDateTime(row.createdAt) },
    {
      key: 'actions',
      header: '',
      render: (row) => (
        <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
          <Button size="sm" variant="ghost" onClick={() => navigate(`/inventory/cycle-counts/${row.id}`)}>
            Open
          </Button>
        </div>
      ),
    },
  ];

  const reconciliationColumns: ColumnDef<Wh06Reconciliation>[] = [
    { key: 'created', header: 'Created', render: (row) => formatDateTime(row.createdAt) },
    { key: 'type', header: 'Type', render: (row) => RECONCILIATION_TYPE_LABEL[row.reconciliationType] },
    { key: 'qty', header: 'Affected Qty', render: (row) => String(row.affectedQtyBase) },
    {
      key: 'refs',
      header: 'WH-05 Source Refs',
      render: (row) => (
        <div className="ops-cell-sub">
          Exc: {row.putawayExceptionId?.slice(0, 8) ?? '—'} · Task: {row.putawayTaskId?.slice(0, 8) ?? '—'}
        </div>
      ),
    },
    {
      key: 'status',
      header: 'Status',
      render: (row) => (
        <StatusBadge tone={row.status === 'posted' ? 'success' : row.status === 'failed' ? 'danger' : 'warning'}>
          {row.status}
        </StatusBadge>
      ),
    },
    { key: 'notes', header: 'Notes', render: (row) => row.resolutionNotes },
  ];

  return (
    <AppShell
      title="Inventory Control & Ledger"
      subtitle="Authoritative stock balances, append-only ledger, state transitions, adjustments, cycle counts, and WH-05 reconciliations."
      breadcrumbs={[{ label: 'Inventory Control' }]}
      headerActions={
        canManage ? (
          <div style={{ display: 'flex', gap: 'var(--space-2)' }}>
            {activeTab === 'adjustments' ? (
              <Button
                size="sm"
                variant="primary"
                onClick={() => {
                  setAdjKey(makeKey('adj'));
                  setAdjReasonNotes('');
                  setAdjError(null);
                  setAdjOpen(true);
                }}
              >
                Request Adjustment
              </Button>
            ) : null}
            {activeTab === 'cycle-counts' ? (
              <Button size="sm" variant="primary" onClick={() => { setCcError(null); setCcOpen(true); }}>
                New Cycle Count
              </Button>
            ) : null}
            {activeTab === 'reconciliations' ? (
              <Button
                size="sm"
                variant="primary"
                onClick={() => {
                  setReconKey(makeKey('recon'));
                  setReconExcId('');
                  setReconNotes('');
                  setReconError(null);
                  setReconOpen(true);
                }}
              >
                Reconcile WH-05 Exception
              </Button>
            ) : null}
          </div>
        ) : null
      }
    >
      <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-4)' }}>
        <Tabs
          items={[
            { id: 'balances', label: 'Balances' },
            { id: 'ledger', label: 'Ledger' },
            { id: 'adjustments', label: 'Adjustments' },
            { id: 'cycle-counts', label: 'Cycle Counts' },
            { id: 'reconciliations', label: 'WH-05 Reconciliations' },
          ]}
          activeId={activeTab}
          onChange={(id) => {
            setActiveTab(id as InventoryTab);
            setPage(1);
          }}
        />

        {/* Filter Bar */}
        <div
          style={{
            display: 'flex',
            flexWrap: 'wrap',
            gap: 'var(--space-3)',
            alignItems: 'flex-start',
            padding: 'var(--space-3)',
            background: 'var(--color-surface)',
            border: '1px solid var(--color-border)',
            borderRadius: 'var(--radius-md)',
          }}
        >
          <div style={{ minWidth: 190 }}>
            <FormField label="Warehouse" id="wh06-filter-warehouse">
              <WarehouseLookup
                id="wh06-filter-warehouse"
                value={warehouseFilter}
                emptyOptionLabel="All Accessible Warehouses"
                onChange={(val) => { setWarehouseFilter(val); setPage(1); }}
              />
            </FormField>
          </div>

          {(activeTab === 'balances' || activeTab === 'ledger' || activeTab === 'adjustments') ? (
            <div style={{ minWidth: 180 }}>
              <FormField label="Client" id="wh06-filter-client">
                <ClientLookup
                  id="wh06-filter-client"
                  value={clientFilter}
                  emptyOptionLabel="All Clients"
                  onChange={(val) => { setClientFilter(val); setPage(1); }}
                />
              </FormField>
            </div>
          ) : null}

          {(activeTab === 'balances' || activeTab === 'ledger') ? (
            <div style={{ minWidth: 150 }}>
              <FormField label="Stock State" id="wh06-filter-state">
                <Select
                  id="wh06-filter-state"
                  value={stockStateFilter}
                  onChange={(e) => { setStockStateFilter(e.target.value); setPage(1); }}
                  options={[
                    { value: '', label: 'All States' },
                    { value: 'available', label: 'Available' },
                    { value: 'quarantined', label: 'Quarantined' },
                    { value: 'blocked', label: 'Blocked' },
                    { value: 'damaged', label: 'Damaged' },
                  ]}
                />
              </FormField>
            </div>
          ) : null}

          {activeTab === 'balances' ? (
            <>
              <div style={{ minWidth: 130 }}>
                <FormField label="Batch" id="wh06-filter-batch">
                  <Input id="wh06-filter-batch" value={batchFilter} onChange={(e) => { setBatchFilter(e.target.value); setPage(1); }} placeholder="Batch #" />
                </FormField>
              </div>
              <div style={{ minWidth: 130 }}>
                <FormField label="Serial" id="wh06-filter-serial">
                  <Input id="wh06-filter-serial" value={serialFilter} onChange={(e) => { setSerialFilter(e.target.value); setPage(1); }} placeholder="Serial #" />
                </FormField>
              </div>
              <div style={{ paddingTop: '26px' }}>
                <Checkbox label="Positive On-Hand Only" checked={positiveOnly} onChange={(e) => { setPositiveOnly(e.target.checked); setPage(1); }} />
              </div>
            </>
          ) : null}

          {activeTab === 'ledger' ? (
            <div style={{ minWidth: 180 }}>
              <FormField label="Movement Type" id="wh06-filter-movement">
                <Select
                  id="wh06-filter-movement"
                  value={movementTypeFilter}
                  onChange={(e) => { setMovementTypeFilter(e.target.value); setPage(1); }}
                  options={[
                    { value: '', label: 'All Movements' },
                    ...Object.entries(MOVEMENT_TYPE_LABEL).map(([value, label]) => ({ value, label })),
                  ]}
                />
              </FormField>
            </div>
          ) : null}

          {activeTab === 'adjustments' ? (
            <div style={{ minWidth: 160 }}>
              <FormField label="Status" id="wh06-filter-adj-status">
                <Select
                  id="wh06-filter-adj-status"
                  value={adjustmentStatusFilter}
                  onChange={(e) => { setAdjustmentStatusFilter(e.target.value); setPage(1); }}
                  options={[
                    { value: '', label: 'All Statuses' },
                    { value: 'pending_approval', label: 'Pending Approval' },
                    { value: 'approved', label: 'Approved' },
                    { value: 'rejected', label: 'Rejected' },
                  ]}
                />
              </FormField>
            </div>
          ) : null}

          {activeTab === 'cycle-counts' ? (
            <div style={{ minWidth: 160 }}>
              <FormField label="Status" id="wh06-filter-cc-status">
                <Select
                  id="wh06-filter-cc-status"
                  value={cycleCountStatusFilter}
                  onChange={(e) => { setCycleCountStatusFilter(e.target.value); setPage(1); }}
                  options={[
                    { value: '', label: 'All Statuses' },
                    { value: 'draft', label: 'Draft' },
                    { value: 'in_progress', label: 'In Progress' },
                    { value: 'pending_review', label: 'Pending Review' },
                    { value: 'completed', label: 'Completed' },
                  ]}
                />
              </FormField>
            </div>
          ) : null}

          {activeTab === 'reconciliations' ? (
            <div style={{ minWidth: 150 }}>
              <FormField label="Status" id="wh06-filter-recon-status">
                <Select
                  id="wh06-filter-recon-status"
                  value={reconStatusFilter}
                  onChange={(e) => { setReconStatusFilter(e.target.value); setPage(1); }}
                  options={[
                    { value: '', label: 'All Statuses' },
                    { value: 'posted', label: 'Posted' },
                    { value: 'pending', label: 'Pending' },
                    { value: 'failed', label: 'Failed' },
                  ]}
                />
              </FormField>
            </div>
          ) : null}
        </div>

        {loading ? (
          <LoadingState message="Loading inventory data..." />
        ) : error ? (
          <ErrorState title="Unable to load inventory data" description={error} onAction={() => void loadTab()} />
        ) : activeTab === 'balances' ? (
          balances.length === 0 ? (
            <EmptyState title="No inventory balances found" description="Posted WH-05 placements and adjustments will appear here." />
          ) : (
            <>
              <DataTable columns={balanceColumns} rows={balances} getRowKey={(r) => r.id} emptyTitle="No balances" emptyDescription="No balances match filters." />
              <Pagination page={page} totalPages={totalPages} totalItems={totalItems} onPageChange={setPage} />
            </>
          )
        ) : activeTab === 'ledger' ? (
          ledger.length === 0 ? (
            <EmptyState title="No ledger entries found" description="Immutable inventory movements will appear here." />
          ) : (
            <>
              <DataTable columns={ledgerColumns} rows={ledger} getRowKey={(r) => r.id} emptyTitle="No ledger entries" emptyDescription="No entries match filters." />
              <Pagination page={page} totalPages={totalPages} totalItems={totalItems} onPageChange={setPage} />
            </>
          )
        ) : activeTab === 'adjustments' ? (
          adjustments.length === 0 ? (
            <EmptyState title="No inventory adjustments found" description="Requested adjustments and cycle-count variances will appear here." />
          ) : (
            <>
              <DataTable columns={adjustmentColumns} rows={adjustments} getRowKey={(r) => r.id} emptyTitle="No adjustments" emptyDescription="No adjustments match filters." />
              <Pagination page={page} totalPages={totalPages} totalItems={totalItems} onPageChange={setPage} />
            </>
          )
        ) : activeTab === 'cycle-counts' ? (
          cycleCounts.length === 0 ? (
            <EmptyState title="No cycle count sessions found" description="Create a targeted blind cycle count to verify bin accuracy." />
          ) : (
            <>
              <DataTable columns={cycleCountColumns} rows={cycleCounts} getRowKey={(r) => r.id} emptyTitle="No cycle counts" emptyDescription="No sessions match filters." />
              <Pagination page={page} totalPages={totalPages} totalItems={totalItems} onPageChange={setPage} />
            </>
          )
        ) : reconciliations.length === 0 ? (
          <EmptyState title="No WH-05 reconciliations found" description="Escalated WH-05 putaway exceptions reconciled in WH-06 appear here." />
        ) : (
          <>
            <DataTable columns={reconciliationColumns} rows={reconciliations} getRowKey={(r) => r.id} emptyTitle="No reconciliations" emptyDescription="No reconciliations match filters." />
            <Pagination page={page} totalPages={totalPages} totalItems={totalItems} onPageChange={setPage} />
          </>
        )}
      </div>

      {/* State Transition Drawer + Confirmation */}
      <Drawer open={transferTarget !== null} title="Transfer Stock State" onClose={() => setTransferTarget(null)}>
        {transferTarget ? (
          <form onSubmit={handleTransferPrecheck} style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-4)' }}>
            <Alert tone="info" title={transferTarget.skuCode ?? transferTarget.productId}>
              From <strong>{STOCK_STATE_LABEL[transferTarget.stockState]}</strong> · Available:{' '}
              <strong>{transferTarget.availableQtyBase} {transferTarget.baseUom}</strong>
            </Alert>
            {transferError ? <Alert tone="danger" title="Validation / Transfer error">{transferError}</Alert> : null}
            <FormField label="Destination Stock State" id="transfer-to-state">
              <Select
                id="transfer-to-state"
                value={transferToState}
                onChange={(e) => setTransferToState(e.target.value as StockState)}
                options={(['available', 'quarantined', 'blocked', 'damaged'] as const)
                  .filter((s) => s !== transferTarget.stockState)
                  .map((s) => ({ value: s, label: STOCK_STATE_LABEL[s] }))}
              />
            </FormField>
            <FormField label="Quantity (Base)" id="transfer-qty">
              <Input id="transfer-qty" type="number" step="any" min="0.0001" value={transferQty} onChange={(e) => setTransferQty(e.target.value)} required />
            </FormField>
            <FormField label="Reason Code" id="transfer-reason-code">
              <Input id="transfer-reason-code" value={transferReasonCode} onChange={(e) => setTransferReasonCode(e.target.value)} required />
            </FormField>
            <FormField label="Reason Notes" id="transfer-reason-notes">
              <Textarea id="transfer-reason-notes" value={transferReasonNotes} onChange={(e) => setTransferReasonNotes(e.target.value)} required />
            </FormField>
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 'var(--space-2)' }}>
              <Button type="button" variant="secondary" onClick={() => setTransferTarget(null)}>Cancel</Button>
              <Button type="submit" variant="primary" disabled={busy}>Review Transfer</Button>
            </div>
          </form>
        ) : null}
      </Drawer>

      <ConfirmationDialog
        open={transferConfirmOpen}
        title="Confirm Stock State Transition"
        description={`Move ${transferQty} from ${transferTarget ? STOCK_STATE_LABEL[transferTarget.stockState] : ''} to ${STOCK_STATE_LABEL[transferToState]}?`}
        confirmLabel="Confirm Transfer"
        onCancel={() => setTransferConfirmOpen(false)}
        onConfirm={() => void handleTransferConfirmed()}
      />

      {/* Request Adjustment Drawer */}
      <Drawer open={adjOpen} title="Request Inventory Adjustment" onClose={() => setAdjOpen(false)}>
        <form onSubmit={(e) => void handleRequestAdjustment(e)} style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-3)' }}>
          {adjError ? <Alert tone="danger" title="Adjustment request failed">{adjError}</Alert> : null}
          <FormField label="Warehouse" id="adj-wh">
            <Select id="adj-wh" value={adjWhId} onChange={(e) => setAdjWhId(e.target.value)} options={warehouses.map((w) => ({ value: w.id, label: `${w.code} — ${w.name}` }))} />
          </FormField>
          <FormField label="Client" id="adj-client">
            <Select id="adj-client" value={adjClientId} onChange={(e) => setAdjClientId(e.target.value)} options={clients.map((c) => ({ value: c.id, label: `${c.code} — ${c.displayName}` }))} />
          </FormField>
          <FormField label="Product" id="adj-prod">
            <Select id="adj-prod" value={adjProductId} onChange={(e) => setAdjProductId(e.target.value)} options={products.map((p) => ({ value: p.id, label: `${p.skuCode} — ${p.name}` }))} />
          </FormField>
          <FormField label="Location" id="adj-loc">
            <Select id="adj-loc" value={adjLocationId} onChange={(e) => setAdjLocationId(e.target.value)} options={locations.map((l) => ({ value: l.id, label: `${l.locationCode} (${l.locationType})` }))} />
          </FormField>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 'var(--space-2)' }}>
            <FormField label="State" id="adj-state">
              <Select id="adj-state" value={adjState} onChange={(e) => setAdjState(e.target.value as StockState)} options={(['available', 'quarantined', 'blocked', 'damaged'] as const).map((s) => ({ value: s, label: STOCK_STATE_LABEL[s] }))} />
            </FormField>
            <FormField label="Direction" id="adj-dir">
              <Select id="adj-dir" value={adjDir} onChange={(e) => setAdjDir(e.target.value as 'increase' | 'decrease')} options={[{ value: 'increase', label: 'Increase (+)' }, { value: 'decrease', label: 'Decrease (-)' }]} />
            </FormField>
            <FormField label="Qty (Base)" id="adj-qty">
              <Input id="adj-qty" type="number" step="any" min="0.0001" value={adjQty} onChange={(e) => setAdjQty(e.target.value)} required />
            </FormField>
          </div>
          <FormField label="Reason Code" id="adj-reason-code">
            <Input id="adj-reason-code" value={adjReasonCode} onChange={(e) => setAdjReasonCode(e.target.value)} required />
          </FormField>
          <FormField label="Reason Notes" id="adj-reason-notes">
            <Textarea id="adj-reason-notes" value={adjReasonNotes} onChange={(e) => setAdjReasonNotes(e.target.value)} required />
          </FormField>
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 'var(--space-2)' }}>
            <Button type="button" variant="secondary" onClick={() => setAdjOpen(false)}>Cancel</Button>
            <Button type="submit" variant="primary" disabled={busy}>{busy ? 'Submitting...' : 'Submit Request'}</Button>
          </div>
        </form>
      </Drawer>

      <ConfirmationDialog
        open={approveAdjTarget !== null}
        title="Approve & Post Adjustment"
        description={`Approve ${approveAdjTarget?.adjustmentNumber ?? ''}? This posts an immutable ledger entry immediately.`}
        confirmLabel="Approve & Post"
        onCancel={() => setApproveAdjTarget(null)}
        onConfirm={() => void handleApproveAdjustmentConfirmed()}
      />

      <Drawer open={rejectAdjTarget !== null} title="Reject Inventory Adjustment" onClose={() => setRejectAdjTarget(null)}>
        <form onSubmit={(e) => void handleRejectAdjustment(e)} style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-3)' }}>
          <FormField label="Rejection Reason" id="reject-adj-reason">
            <Textarea id="reject-adj-reason" value={rejectAdjReason} onChange={(e) => setRejectAdjReason(e.target.value)} required />
          </FormField>
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 'var(--space-2)' }}>
            <Button type="button" variant="secondary" onClick={() => setRejectAdjTarget(null)}>Cancel</Button>
            <Button type="submit" variant="danger" disabled={busy}>Confirm Rejection</Button>
          </div>
        </form>
      </Drawer>

      {/* Create Cycle Count Drawer */}
      <Drawer open={ccOpen} title="New Cycle Count Session" onClose={() => setCcOpen(false)}>
        <form onSubmit={(e) => void handleCreateCycleCount(e)} style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-3)' }}>
          {ccError ? <Alert tone="danger" title="Cycle count error">{ccError}</Alert> : null}
          <FormField label="Warehouse" id="cc-wh">
            <WarehouseLookup id="cc-wh" value={ccWhId} onChange={setCcWhId} required />
          </FormField>
          <FormField label="Client (Optional)" id="cc-client">
            <ClientLookup id="cc-client" value={ccClientId} emptyOptionLabel="All Clients" onChange={setCcClientId} />
          </FormField>
          <FormField label="Scope Type" id="cc-scope">
            <Select id="cc-scope" value={ccScopeType} onChange={(e) => setCcScopeType(e.target.value as 'location' | 'product' | 'mixed')} options={[{ value: 'location', label: 'Location' }, { value: 'product', label: 'Product' }, { value: 'mixed', label: 'Mixed' }]} />
          </FormField>
          <FormField label="Assign Counter (Optional)" id="cc-assigned">
            <Select id="cc-assigned" value={ccAssignedTo} onChange={(e) => setCcAssignedTo(e.target.value)} options={[{ value: '', label: 'Unassigned' }, ...operators.map((op) => ({ value: op.id, label: op.fullName }))]} />
          </FormField>
          <Checkbox label="Blind count (hide system quantities from counter)" checked={ccBlind} onChange={(e) => setCcBlind(e.target.checked)} />
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 'var(--space-2)' }}>
            <Button type="button" variant="secondary" onClick={() => setCcOpen(false)}>Cancel</Button>
            <Button type="submit" variant="primary" disabled={busy}>{busy ? 'Creating...' : 'Create Session'}</Button>
          </div>
        </form>
      </Drawer>

      {/* WH-05 Reconciliation Drawer */}
      <Drawer open={reconOpen} title="Reconcile WH-05 Putaway Exception" onClose={() => setReconOpen(false)}>
        <form onSubmit={(e) => void handleCreateReconciliation(e)} style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-3)' }}>
          <Alert tone="info" title="Immutable WH-05 Boundary">
            Records a WH-06 reconciliation and ledger adjustment without mutating terminal WH-05 putaway tasks.
          </Alert>
          {reconError ? <Alert tone="danger" title="Reconciliation failed">{reconError}</Alert> : null}
          <FormField label="WH-05 Putaway Exception ID (UUID)" id="recon-exc-id">
            <Input id="recon-exc-id" value={reconExcId} onChange={(e) => setReconExcId(e.target.value)} placeholder="xxxxxxxx-xxxx-4xxx-8xxx-xxxxxxxxxxxx" required />
          </FormField>
          <FormField label="Reconciliation Type" id="recon-type">
            <Select
              id="recon-type"
              value={reconType}
              onChange={(e) => setReconType(e.target.value as ReconciliationType)}
              options={[
                { value: 'shortfall_writeoff', label: 'Shortfall Write-Off' },
                { value: 'damaged_writeoff', label: 'Damaged Write-Off' },
                { value: 'manual_reconciliation', label: 'Manual Reconciliation' },
              ]}
            />
          </FormField>
          <FormField label="Resolution Notes" id="recon-notes">
            <Textarea id="recon-notes" value={reconNotes} onChange={(e) => setReconNotes(e.target.value)} required />
          </FormField>
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 'var(--space-2)' }}>
            <Button type="button" variant="secondary" onClick={() => setReconOpen(false)}>Cancel</Button>
            <Button type="submit" variant="primary" disabled={busy}>{busy ? 'Reconciling...' : 'Post Reconciliation'}</Button>
          </div>
        </form>
      </Drawer>
    </AppShell>
  );
}
