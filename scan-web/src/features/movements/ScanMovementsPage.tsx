import { useCallback, useEffect, useState } from 'react';
import { CheckCircle2 } from 'lucide-react';
import type { InternalMovementTask, Location, ReplenishmentRecommendation } from '@ops/contracts';
import {
  Alert,
  Button,
  EmptyState,
  FormField,
  Input,
  LoadingState,
  StatusBadge,
} from '@ops/ui';
import { ScanInputBar, type ScanFeedback } from '../../components/ScanInputBar.js';
import { ScanShell } from '../../layouts/ScanShell.js';
import {
  claimMovementTask,
  executeMovementTask,
  executeReplenishmentTask,
  getMovementTaskDetail,
  listMovementTasks,
  listReplenishmentTasks,
  lookupProductBarcode,
  startMovementTask,
  startReplenishmentTask,
} from '../../services/scanApi.js';
import { createIdempotencyKey, resolveWarehouseLocationScan } from '../../utils/scanParsers.js';

export function ScanMovementsPage() {
  const [mode, setMode] = useState<'movements' | 'replenishment'>('movements');
  const [tasks, setTasks] = useState<InternalMovementTask[]>([]);
  const [replenishments, setReplenishments] = useState<ReplenishmentRecommendation[]>([]);
  const [selected, setSelected] = useState<InternalMovementTask | null>(null);
  const [selectedRpl, setSelectedRpl] = useState<ReplenishmentRecommendation | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [scannedSourceLoc, setScannedSourceLoc] = useState<Location | null>(null);
  const [scannedProductVerified, setScannedProductVerified] = useState(false);
  const [scannedDestLoc, setScannedDestLoc] = useState<Location | null>(null);
  const [moveQty, setMoveQty] = useState('1');
  const [scanFeedback, setScanFeedback] = useState<ScanFeedback | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const loadTasks = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [movRes, rplRes] = await Promise.all([
        listMovementTasks(),
        listReplenishmentTasks().catch(() => [] as ReplenishmentRecommendation[]),
      ]);
      setTasks(
        movRes.items.filter(
          (t) =>
            t.status === 'pending' ||
            t.status === 'assigned' ||
            t.status === 'in_progress',
        ),
      );
      setReplenishments(rplRes);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Unable to load movement tasks.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadTasks();
  }, [loadTasks]);

  async function openTask(taskId: string) {
    setLoading(true);
    setError(null);
    setScannedSourceLoc(null);
    setScannedProductVerified(false);
    setScannedDestLoc(null);
    setScanFeedback(null);
    try {
      const detail = await getMovementTaskDetail(taskId);
      setSelected(detail);
      setMoveQty(String(detail.remainingQtyBase || detail.targetQtyBase));
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Unable to load movement task.');
    } finally {
      setLoading(false);
    }
  }

  async function handleClaimAndStart() {
    if (!selected) return;
    setSubmitting(true);
    setScanFeedback(null);
    try {
      let current = selected;
      if (current.status === 'pending') {
        current = await claimMovementTask(current.id, current.version);
      }
      if (current.status === 'assigned') {
        current = await startMovementTask(current.id, current.version);
      }
      setSelected(current);
      setScanFeedback({
        tone: 'info',
        message: 'Task in progress. Please scan or enter the source location.',
      });
    } catch (err: unknown) {
      setScanFeedback({
        tone: 'danger',
        message: err instanceof Error ? err.message : 'Unable to claim/start task.',
      });
    } finally {
      setSubmitting(false);
    }
  }

  async function handleScanSourceLoc(rawScan: string) {
    if (!selected) return;
    setScanFeedback(null);
    try {
      const loc = await resolveWarehouseLocationScan(selected.warehouseId, rawScan);
      const expectedSourceId = selected.sourceLocationId || selected.suggestedSourceLocationId;
      if (expectedSourceId && loc.id !== expectedSourceId) {
        setScanFeedback({
          tone: 'danger',
          message: `Source location mismatch. Scanned: "${loc.locationCode}", expected: "${selected.sourceLocationCode || selected.suggestedSourceLocationCode || expectedSourceId}".`,
        });
        return;
      }
      setScannedSourceLoc(loc);
      setScanFeedback({
        tone: 'success',
        message: `Source verified: ${loc.locationCode}. Now scan the product barcode.`,
      });
    } catch (err: unknown) {
      setScanFeedback({
        tone: 'danger',
        message: err instanceof Error ? err.message : 'Invalid source location.',
      });
    }
  }

  async function handleScanProduct(rawScan: string) {
    if (!selected) return;
    setScanFeedback(null);
    const trimmed = rawScan.trim().toUpperCase();

    // Check direct SKU code match first
    if (selected.skuCode && trimmed === selected.skuCode.toUpperCase()) {
      setScannedProductVerified(true);
      setScanFeedback({
        tone: 'success',
        message: `Product verified: ${selected.skuCode}. Now scan the destination location.`,
      });
      return;
    }

    try {
      const res = await lookupProductBarcode({ barcode: rawScan, clientId: selected.clientId });
      if (res.resolution === 'not_found' || !res.matches || res.matches.length === 0) {
        setScanFeedback({
          tone: 'danger',
          message: `Barcode "${rawScan}" not found in catalog.`,
        });
        return;
      }

      const match = res.matches.find((m) => m.productId === selected.productId);
      if (!match) {
        const firstMatch = res.matches[0];
        setScanFeedback({
          tone: 'danger',
          message: `Scanned barcode belongs to "${firstMatch?.skuCode ?? 'unknown'}", but task requires "${selected.skuCode || selected.productId}".`,
        });
        return;
      }

      setScannedProductVerified(true);
      setScanFeedback({
        tone: 'success',
        message: `Product verified: ${match.skuCode}. Now scan the destination location.`,
      });
    } catch (err: unknown) {
      setScanFeedback({
        tone: 'danger',
        message: err instanceof Error ? err.message : 'Product barcode lookup failed.',
      });
    }
  }

  async function handleScanDestLoc(rawScan: string) {
    if (!selected) return;
    setScanFeedback(null);
    try {
      const loc = await resolveWarehouseLocationScan(selected.warehouseId, rawScan);
      if (loc.id !== selected.destinationLocationId) {
        setScanFeedback({
          tone: 'danger',
          message: `Destination mismatch. Scanned: "${loc.locationCode}", expected: "${selected.destinationLocationCode || selected.destinationLocationId}".`,
        });
        return;
      }
      if (!loc.isLeafStorable) {
        setScanFeedback({
          tone: 'danger',
          message: `Location "${loc.locationCode}" is not leaf storable.`,
        });
        return;
      }
      setScannedDestLoc(loc);
      setScanFeedback({
        tone: 'success',
        message: `Destination verified: ${loc.locationCode}. Enter quantity and confirm movement.`,
      });
    } catch (err: unknown) {
      setScanFeedback({
        tone: 'danger',
        message: err instanceof Error ? err.message : 'Invalid destination location.',
      });
    }
  }

  async function handleConfirmExecution() {
    if (!selected || !scannedSourceLoc || !scannedDestLoc) return;
    const qty = Number(moveQty);
    if (!qty || qty <= 0) {
      setScanFeedback({ tone: 'danger', message: 'Enter a valid movement quantity > 0.' });
      return;
    }
    if (qty > selected.remainingQtyBase) {
      setScanFeedback({
        tone: 'danger',
        message: `Quantity ${qty} exceeds task remaining quantity (${selected.remainingQtyBase}).`,
      });
      return;
    }

    setSubmitting(true);
    setScanFeedback(null);
    try {
      const result = await executeMovementTask(selected.id, {
        fromLocationId: scannedSourceLoc.id,
        toLocationId: scannedDestLoc.id,
        qty,
        version: selected.version,
        confirmAdvisoryCapacity: true,
        idempotencyKey: createIdempotencyKey('scan-mov'),
      });
      setSelected(result.task);
      setScanFeedback({
        tone: 'success',
        message: `Successfully moved ${qty} units to ${scannedDestLoc.locationCode}.`,
      });
    } catch (err: unknown) {
      setScanFeedback({
        tone: 'danger',
        message: err instanceof Error ? err.message : 'Movement execution failed.',
      });
    } finally {
      setSubmitting(false);
    }
  }

  async function openReplenishment(rec: ReplenishmentRecommendation) {
    setSelectedRpl(rec);
    setScannedSourceLoc(null);
    setScannedProductVerified(false);
    setScannedDestLoc(null);
    setMoveQty(String(rec.remainingQtyBase));
    setScanFeedback({
      tone: 'info',
      message: `Replenishment ${rec.recommendationNumber}: Scan source location (${rec.suggestedSourceLocationCode ?? 'reserve'}).`,
    });
  }

  async function handleRplScan(rawValue: string) {
    if (!selectedRpl) return;
    setScanFeedback(null);

    if (!scannedSourceLoc) {
      try {
        const loc = await resolveWarehouseLocationScan(selectedRpl.warehouseId, rawValue);
        setScannedSourceLoc(loc);
        setScanFeedback({
          tone: 'success',
          message: `Source ${loc.locationCode} verified. Next, scan SKU ${selectedRpl.sku ?? selectedRpl.productId}.`,
        });
      } catch (err: unknown) {
        setScanFeedback({
          tone: 'danger',
          message: err instanceof Error ? err.message : 'Invalid source location.',
        });
      }
      return;
    }

    if (!scannedProductVerified) {
      try {
        const res = await lookupProductBarcode({ barcode: rawValue, clientId: selectedRpl.clientId });
        const match = res.matches.find((m) => m.productId === selectedRpl.productId) ?? res.matches[0];
        if (!match || match.productId !== selectedRpl.productId) {
          setScanFeedback({
            tone: 'danger',
            message: `Wrong SKU '${match?.skuCode ?? rawValue}'. Expected ${selectedRpl.sku ?? selectedRpl.productId}.`,
          });
          return;
        }
        setScannedProductVerified(true);
        setScanFeedback({
          tone: 'success',
          message: `SKU verified. Next, scan destination pick bin (${selectedRpl.destinationLocationCode ?? selectedRpl.destinationLocationId}).`,
        });
      } catch (err: unknown) {
        setScanFeedback({
          tone: 'danger',
          message: err instanceof Error ? err.message : 'Unrecognized SKU barcode.',
        });
      }
      return;
    }

    if (!scannedDestLoc) {
      try {
        const loc = await resolveWarehouseLocationScan(selectedRpl.warehouseId, rawValue);
        if (loc.id !== selectedRpl.destinationLocationId) {
          setScanFeedback({
            tone: 'danger',
            message: `Wrong destination '${loc.locationCode}'. Expected ${selectedRpl.destinationLocationCode ?? selectedRpl.destinationLocationId}.`,
          });
          return;
        }
        setScannedDestLoc(loc);
        setScanFeedback({
          tone: 'success',
          message: `Destination ${loc.locationCode} verified. Confirm replenishment below.`,
        });
      } catch (err: unknown) {
        setScanFeedback({
          tone: 'danger',
          message: err instanceof Error ? err.message : 'Invalid destination location.',
        });
      }
    }
  }

  async function handleConfirmReplenishment() {
    if (!selectedRpl || !scannedSourceLoc || !scannedDestLoc) return;
    const qty = Number(moveQty);
    if (!Number.isFinite(qty) || qty <= 0) {
      setScanFeedback({ tone: 'danger', message: 'Enter a valid positive quantity.' });
      return;
    }
    setSubmitting(true);
    try {
      if (selectedRpl.status === 'planned' || selectedRpl.status === 'assigned') {
        await startReplenishmentTask(selectedRpl.id);
      }
      const updated = await executeReplenishmentTask(selectedRpl.id, {
        sourceLocationId: scannedSourceLoc.id,
        destinationLocationId: scannedDestLoc.id,
        qtyBase: qty,
        idempotencyKey: createIdempotencyKey('scan-rpl'),
      });
      setSelectedRpl(updated);
      setScanFeedback({
        tone: 'success',
        message: `Replenished ${qty} units (${updated.status}). Remaining: ${updated.remainingQtyBase}.`,
      });
    } catch (err: unknown) {
      setScanFeedback({
        tone: 'danger',
        message: err instanceof Error ? err.message : 'Replenishment execution failed.',
      });
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <ScanShell
      title={selected ? selected.taskNumber : selectedRpl ? selectedRpl.recommendationNumber : 'Movement & Replenishment'}
      subtitle={mode === 'replenishment' ? 'WMS-REPLENISH01 Forward-Pick Replenishment' : 'WH-07 Internal Stock Movements'}
      showBack
      backTo="/"
      footer={
        selectedRpl ? (
          <>
            <Button
              variant="secondary"
              className="scan-touch-btn"
              onClick={() => {
                setSelectedRpl(null);
                setScannedSourceLoc(null);
                setScannedProductVerified(false);
                setScannedDestLoc(null);
                setScanFeedback(null);
                void loadTasks();
              }}
            >
              Task List
            </Button>
            {scannedSourceLoc && scannedProductVerified && scannedDestLoc && !['completed', 'cancelled', 'failed'].includes(selectedRpl.status) ? (
              <Button
                variant="primary"
                className="scan-touch-btn"
                loading={submitting}
                onClick={() => void handleConfirmReplenishment()}
              >
                Confirm Replenishment
              </Button>
            ) : null}
          </>
        ) : selected ? (
          <>
            <Button
              variant="secondary"
              className="scan-touch-btn"
              onClick={() => {
                setSelected(null);
                setScannedSourceLoc(null);
                setScannedProductVerified(false);
                setScannedDestLoc(null);
                setScanFeedback(null);
                void loadTasks();
              }}
            >
              Task List
            </Button>
            {selected.status === 'pending' || selected.status === 'assigned' ? (
              <Button
                variant="primary"
                className="scan-touch-btn"
                loading={submitting}
                onClick={() => void handleClaimAndStart()}
              >
                {selected.status === 'pending' ? 'Claim & Start' : 'Start Task'}
              </Button>
            ) : scannedSourceLoc && scannedProductVerified && scannedDestLoc && selected.status === 'in_progress' ? (
              <Button
                variant="primary"
                className="scan-touch-btn"
                loading={submitting}
                onClick={() => void handleConfirmExecution()}
              >
                Confirm Movement
              </Button>
            ) : null}
          </>
        ) : null
      }
    >
      {loading ? (
        <LoadingState message="Loading movement tasks..." />
      ) : error ? (
        <Alert tone="danger">{error}</Alert>
      ) : selectedRpl ? (
        <>
          <div className="scan-task-card">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <span style={{ fontWeight: 700 }}>{selectedRpl.sku ?? selectedRpl.productId}</span>
              <StatusBadge tone="warning">{selectedRpl.priority}</StatusBadge>
            </div>
            <div className="scan-kv-row">
              <span>Source: {scannedSourceLoc ? scannedSourceLoc.locationCode : selectedRpl.suggestedSourceLocationCode ?? 'Scan reserve'}</span>
              <span>Dest: {scannedDestLoc ? scannedDestLoc.locationCode : selectedRpl.destinationLocationCode ?? selectedRpl.destinationLocationId}</span>
            </div>
            <div className="scan-kv-row">
              <span>Remaining Qty: {selectedRpl.remainingQtyBase}</span>
              <span>Status: {selectedRpl.status}</span>
            </div>
          </div>

          <ScanInputBar
            id="rpl-scan-input"
            label={
              !scannedSourceLoc
                ? 'Scan Source Location'
                : !scannedProductVerified
                  ? 'Scan SKU Barcode'
                  : 'Scan Destination Pick Bin'
            }
            placeholder="Scan barcode..."
            onScan={(val) => void handleRplScan(val)}
            feedback={scanFeedback}
          />

          {scannedSourceLoc && scannedProductVerified ? (
            <div className="scan-task-card">
              <FormField id="rpl-move-qty" label="Replenish Quantity (Base)">
                <Input
                  id="rpl-move-qty"
                  type="number"
                  value={moveQty}
                  onChange={(e) => setMoveQty(e.target.value)}
                />
              </FormField>
            </div>
          ) : null}
        </>
      ) : !selected ? (
        <>
          <div style={{ display: 'flex', gap: 'var(--space-2)' }}>
            <Button
              size="sm"
              variant={mode === 'movements' ? 'primary' : 'secondary'}
              onClick={() => setMode('movements')}
            >
              Movements ({tasks.length})
            </Button>
            <Button
              size="sm"
              variant={mode === 'replenishment' ? 'primary' : 'secondary'}
              onClick={() => setMode('replenishment')}
            >
              Replenishment ({replenishments.length})
            </Button>
          </div>

          {mode === 'replenishment' ? (
            replenishments.length === 0 ? (
              <EmptyState
                title="No active replenishment tasks"
                description="Planned and assigned forward-pick replenishments appear here."
              />
            ) : (
              <div className="scan-hub-grid">
                {replenishments.map((r) => (
                  <div key={r.id} className="scan-task-card">
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                      <span style={{ fontWeight: 700 }}>{r.recommendationNumber}</span>
                      <StatusBadge tone="warning">{r.priority}</StatusBadge>
                    </div>
                    <div className="scan-kv-row">
                      <span>{r.sku ?? r.productId}</span>
                      <span>Qty: {r.remainingQtyBase}</span>
                    </div>
                    <div className="scan-kv-row">
                      <span>{r.suggestedSourceLocationCode ?? 'Reserve'} → {r.destinationLocationCode ?? r.destinationLocationId}</span>
                    </div>
                    <Button
                      variant="primary"
                      className="scan-touch-btn"
                      onClick={() => void openReplenishment(r)}
                    >
                      Execute Replenishment
                    </Button>
                  </div>
                ))}
              </div>
            )
          ) : (
            <>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                <span style={{ fontWeight: 600, fontSize: 'var(--text-sm)' }}>
                  Active Movement Tasks ({tasks.length})
                </span>
                <Button variant="ghost" size="sm" onClick={() => void loadTasks()}>
              Refresh
            </Button>
          </div>

          {tasks.length === 0 ? (
            <EmptyState
              title="No active movement tasks"
              description="There are no pending or in-progress movement tasks in your assigned warehouse."
            />
          ) : (
            <div className="scan-hub-grid">
              {tasks.map((task) => (
                <div key={task.id} className="scan-task-card">
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <span style={{ fontWeight: 700, fontSize: 'var(--text-md)' }}>
                      {task.taskNumber}
                    </span>
                    <StatusBadge tone={task.status === 'completed' ? 'success' : 'info'}>
                      {task.status}
                    </StatusBadge>
                  </div>

                  <div className="scan-kv-row">
                    <span className="scan-kv-label">Product SKU</span>
                    <span className="scan-kv-value">{task.skuCode || 'N/A'}</span>
                  </div>

                  <div className="scan-kv-row">
                    <span className="scan-kv-label">From Location</span>
                    <span className="scan-kv-value">
                      {task.sourceLocationCode || task.suggestedSourceLocationCode || 'Open/Unset'}
                    </span>
                  </div>

                  <div className="scan-kv-row">
                    <span className="scan-kv-label">To Location</span>
                    <span className="scan-kv-value">{task.destinationLocationCode || 'N/A'}</span>
                  </div>

                  <div className="scan-kv-row">
                    <span className="scan-kv-label">Remaining Qty</span>
                    <span className="scan-kv-value">
                      {task.remainingQtyBase} / {task.targetQtyBase} units
                    </span>
                  </div>

                  <Button
                    variant="primary"
                    className="scan-touch-btn"
                    style={{ marginTop: 'var(--space-2)' }}
                    onClick={() => void openTask(task.id)}
                  >
                    Open Movement Task
                  </Button>
                </div>
              ))}
            </div>
          )}
            </>
          )}
        </>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-3)' }}>
          <div className="scan-task-card">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <div>
                <div style={{ fontWeight: 700, fontSize: 'var(--text-lg)' }}>{selected.taskNumber}</div>
                <div style={{ fontSize: 'var(--text-xs)', color: 'var(--color-text-secondary)' }}>
                  SKU: {selected.skuCode}
                </div>
              </div>
              <StatusBadge tone={selected.status === 'completed' ? 'success' : 'info'}>
                {selected.status}
              </StatusBadge>
            </div>

            <div className="scan-kv-row">
              <span className="scan-kv-label">Source Location</span>
              <span className="scan-kv-value">
                {selected.sourceLocationCode || selected.suggestedSourceLocationCode || 'Unassigned'}
              </span>
            </div>
            <div className="scan-kv-row">
              <span className="scan-kv-label">Destination Location</span>
              <span className="scan-kv-value">{selected.destinationLocationCode || 'N/A'}</span>
            </div>
            <div className="scan-kv-row">
              <span className="scan-kv-label">Remaining to Move</span>
              <span className="scan-kv-value">{selected.remainingQtyBase} units</span>
            </div>
          </div>

          {selected.status === 'completed' ? (
            <Alert tone="success" title="Movement Task Completed">
              All inventory for this task has been successfully transferred.
            </Alert>
          ) : selected.status === 'pending' || selected.status === 'assigned' ? (
            <Alert tone="info">
              Task is {selected.status}. Click below to claim and start the movement execution.
            </Alert>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-3)' }}>
              {/* Step 1: Source Location */}
              {scannedSourceLoc ? (
                <div className="scan-task-card" style={{ borderColor: 'var(--color-success)' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-2)' }}>
                    <CheckCircle2 size={18} style={{ color: 'var(--color-success)' }} />
                    <span style={{ fontWeight: 600 }}>1. Source Verified:</span>
                    <span style={{ fontFamily: 'monospace', fontWeight: 700 }}>
                      {scannedSourceLoc.locationCode}
                    </span>
                  </div>
                </div>
              ) : (
                <ScanInputBar
                  id="scan-src-loc"
                  label="1. Scan Source Location"
                  placeholder="Scan or enter source bin..."
                  busy={submitting}
                  feedback={scanFeedback}
                  onScan={(val) => void handleScanSourceLoc(val)}
                />
              )}

              {/* Step 2: Product Barcode */}
              {scannedSourceLoc && (
                scannedProductVerified ? (
                  <div className="scan-task-card" style={{ borderColor: 'var(--color-success)' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-2)' }}>
                      <CheckCircle2 size={18} style={{ color: 'var(--color-success)' }} />
                      <span style={{ fontWeight: 600 }}>2. Product Verified:</span>
                      <span style={{ fontFamily: 'monospace', fontWeight: 700 }}>
                        {selected.skuCode}
                      </span>
                    </div>
                  </div>
                ) : (
                  <ScanInputBar
                    id="scan-sku-barcode"
                    label="2. Scan Product Barcode"
                    placeholder="Scan product barcode or SKU..."
                    busy={submitting}
                    feedback={scanFeedback}
                    onScan={(val) => void handleScanProduct(val)}
                  />
                )
              )}

              {/* Step 3: Destination Location */}
              {scannedSourceLoc && scannedProductVerified && (
                scannedDestLoc ? (
                  <div className="scan-task-card" style={{ borderColor: 'var(--color-success)' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-2)' }}>
                      <CheckCircle2 size={18} style={{ color: 'var(--color-success)' }} />
                      <span style={{ fontWeight: 600 }}>3. Destination Verified:</span>
                      <span style={{ fontFamily: 'monospace', fontWeight: 700 }}>
                        {scannedDestLoc.locationCode}
                      </span>
                    </div>
                  </div>
                ) : (
                  <ScanInputBar
                    id="scan-dest-loc"
                    label="3. Scan Destination Location"
                    placeholder="Scan or enter destination bin..."
                    busy={submitting}
                    feedback={scanFeedback}
                    onScan={(val) => void handleScanDestLoc(val)}
                  />
                )
              )}

              {/* Step 4: Quantity & Execution */}
              {scannedSourceLoc && scannedProductVerified && scannedDestLoc && (
                <div className="scan-task-card">
                  <FormField id="scan-move-qty" label="4. Quantity to Move" required>
                    <Input
                      id="scan-move-qty"
                      type="number"
                      min={1}
                      max={selected.remainingQtyBase}
                      value={moveQty}
                      onChange={(e) => setMoveQty(e.target.value)}
                      disabled={submitting}
                      style={{ minHeight: 48, fontSize: 'var(--text-lg)' }}
                    />
                  </FormField>
                  <Button
                    variant="primary"
                    className="scan-touch-btn"
                    loading={submitting}
                    onClick={() => void handleConfirmExecution()}
                    style={{ marginTop: 'var(--space-2)' }}
                  >
                    Confirm Movement
                  </Button>
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </ScanShell>
  );
}
