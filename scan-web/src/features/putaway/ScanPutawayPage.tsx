import { useCallback, useEffect, useState } from 'react';
import type { Location, PutawayTask, PutawayTaskDetail } from '@ops/contracts';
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
  claimPutawayTask,
  getPutawayTaskDetail,
  listPutawayTasks,
  recordPutawayPlacement,
  startPutawayTask,
} from '../../services/scanApi.js';
import { createIdempotencyKey, resolveWarehouseLocationScan } from '../../utils/scanParsers.js';

export function ScanPutawayPage() {
  const [tasks, setTasks] = useState<PutawayTask[]>([]);
  const [selected, setSelected] = useState<PutawayTaskDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [scannedLoc, setScannedLoc] = useState<Location | null>(null);
  const [placedQty, setPlacedQty] = useState('');
  const [scanFeedback, setScanFeedback] = useState<ScanFeedback | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const loadTasks = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await listPutawayTasks();
      setTasks(
        res.items.filter(
          (t) =>
            t.status === 'pending' ||
            t.status === 'assigned' ||
            t.status === 'in_progress',
        ),
      );
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Unable to load putaway tasks.');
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
    setScannedLoc(null);
    setScanFeedback(null);
    try {
      const detail = await getPutawayTaskDetail(taskId);
      setSelected(detail);
      setPlacedQty(String(detail.outstandingQtyBase));
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Unable to load putaway task.');
    } finally {
      setLoading(false);
    }
  }

  async function handleClaimAndStart() {
    if (!selected) return;
    setSubmitting(true);
    setScanFeedback(null);
    try {
      let current = selected as PutawayTask;
      if (current.status === 'pending') {
        current = await claimPutawayTask(current.id, current.version);
      }
      if (current.status === 'assigned') {
        await startPutawayTask(current.id, current.version);
      }
      const refreshed = await getPutawayTaskDetail(selected.id);
      setSelected(refreshed);
      setPlacedQty(String(refreshed.outstandingQtyBase));
      setScanFeedback({ tone: 'info', message: 'Task started. Scan destination bin QR or barcode.' });
    } catch (err: unknown) {
      setScanFeedback({
        tone: 'danger',
        message: err instanceof Error ? err.message : 'Unable to claim/start task.',
      });
    } finally {
      setSubmitting(false);
    }
  }

  async function handleLocationScan(raw: string) {
    if (!selected) return;
    setScanFeedback(null);
    try {
      const loc = await resolveWarehouseLocationScan(selected.warehouseId, raw);
      if (!loc.isPutawayEligible || !loc.isLeafStorable) {
        setScannedLoc(null);
        setScanFeedback({
          tone: 'danger',
          message: `Location "${loc.locationCode}" is not putaway-eligible.`,
        });
        return;
      }
      setScannedLoc(loc);
      setScanFeedback({
        tone: 'success',
        message: `Destination verified: ${loc.locationCode}`,
      });
    } catch (err: unknown) {
      setScannedLoc(null);
      setScanFeedback({
        tone: 'danger',
        message: err instanceof Error ? err.message : 'Location validation failed.',
      });
    }
  }

  async function handleConfirmPlacement() {
    if (!selected || !scannedLoc) return;
    const qty = Number(placedQty);
    if (!qty || qty <= 0) {
      setScanFeedback({ tone: 'danger', message: 'Enter a valid quantity > 0.' });
      return;
    }
    setSubmitting(true);
    setScanFeedback(null);
    try {
      await recordPutawayPlacement(selected.id, {
        actualLocationId: scannedLoc.id,
        placedUomCode: selected.baseUom ?? 'unit',
        placedQty: qty,
        confirmAdvisoryCapacity: true,
        expectedTaskVersion: selected.version,
        idempotencyKey: createIdempotencyKey('scan-put'),
      });
      const refreshed = await getPutawayTaskDetail(selected.id);
      setSelected(refreshed);
      setScannedLoc(null);
      setPlacedQty(String(refreshed.outstandingQtyBase));
      setScanFeedback({
        tone: 'success',
        message: `Placed ${qty} ${selected.baseUom ?? 'unit'} into ${scannedLoc.locationCode}.`,
      });
    } catch (err: unknown) {
      setScanFeedback({
        tone: 'danger',
        message: err instanceof Error ? err.message : 'Putaway placement failed.',
      });
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <ScanShell
      title={selected ? selected.taskNumber : 'Putaway Scan'}
      subtitle="WH-05 Putaway & Storage"
      showBack
      backTo="/"
      footer={
        selected ? (
          <>
            <Button
              variant="secondary"
              className="scan-touch-btn"
              onClick={() => {
                setSelected(null);
                setScannedLoc(null);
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
            ) : scannedLoc ? (
              <Button
                variant="primary"
                className="scan-touch-btn"
                loading={submitting}
                onClick={() => void handleConfirmPlacement()}
              >
                Confirm Placement
              </Button>
            ) : null}
          </>
        ) : undefined
      }
    >
      {error ? <Alert tone="danger">{error}</Alert> : null}

      {loading ? (
        <LoadingState message="Loading putaway queue..." />
      ) : !selected ? (
        tasks.length === 0 ? (
          <EmptyState
            title="No active putaway tasks"
            description="No open or in-progress putaway tasks found."
          />
        ) : (
          <div className="scan-hub-grid">
            {tasks.map((t) => (
              <div key={t.id} className="scan-task-card">
                <div className="scan-kv-row">
                  <strong>{t.taskNumber}</strong>
                  <StatusBadge tone="info">{t.status}</StatusBadge>
                </div>
                <div className="scan-kv-row">
                  <span className="scan-kv-label">SKU</span>
                  <span className="scan-kv-value">{t.skuCode ?? t.productId}</span>
                </div>
                <div className="scan-kv-row">
                  <span className="scan-kv-label">Remaining</span>
                  <span className="scan-kv-value">
                    {t.outstandingQtyBase} {t.baseUom ?? 'unit'}
                  </span>
                </div>
                <Button
                  variant="primary"
                  className="scan-touch-btn"
                  onClick={() => void openTask(t.id)}
                >
                  Open Task
                </Button>
              </div>
            ))}
          </div>
        )
      ) : (
        <>
          <div className="scan-task-card">
            <div className="scan-kv-row">
              <span className="scan-kv-label">Status</span>
              <StatusBadge tone={selected.status === 'completed' ? 'success' : 'info'}>
                {selected.status}
              </StatusBadge>
            </div>
            <div className="scan-kv-row">
              <span className="scan-kv-label">SKU</span>
              <span className="scan-kv-value">{selected.skuCode ?? selected.productId}</span>
            </div>
            <div className="scan-kv-row">
              <span className="scan-kv-label">Source</span>
              <span className="scan-kv-value">{selected.sourceLocationCode ?? selected.sourceLocationId}</span>
            </div>
            <div className="scan-kv-row">
              <span className="scan-kv-label">Planned Bin</span>
              <span className="scan-kv-value">{selected.plannedLocationCode ?? 'Operator Choice'}</span>
            </div>
            <div className="scan-kv-row">
              <span className="scan-kv-label">Remaining</span>
              <span className="scan-kv-value">
                {selected.outstandingQtyBase} {selected.baseUom ?? 'unit'}
              </span>
            </div>
          </div>

          {selected.status === 'in_progress' ? (
            <>
              <ScanInputBar
                id="put-loc-scan"
                label="Scan Destination Location (QR or Barcode)"
                placeholder="LOC:WH-01:BIN-01 or BIN-01..."
                busy={submitting}
                feedback={scanFeedback}
                onScan={handleLocationScan}
              />

              {scannedLoc ? (
                <div className="scan-task-card">
                  <div className="scan-kv-row">
                    <strong>Bin: {scannedLoc.locationCode}</strong>
                    <StatusBadge tone="success">Active</StatusBadge>
                  </div>
                  <FormField id="put-qty" label={`Quantity (${selected.baseUom ?? 'unit'})`} required>
                    <Input
                      id="put-qty"
                      type="number"
                      min={0}
                      step="any"
                      value={placedQty}
                      onChange={(e) => setPlacedQty(e.target.value)}
                      style={{ minHeight: 48 }}
                    />
                  </FormField>
                </div>
              ) : null}
            </>
          ) : (
            scanFeedback ? <Alert tone={scanFeedback.tone}>{scanFeedback.message}</Alert> : null
          )}
        </>
      )}
    </ScanShell>
  );
}
