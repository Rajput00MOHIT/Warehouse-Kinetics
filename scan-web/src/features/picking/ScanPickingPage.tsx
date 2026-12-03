import { useCallback, useEffect, useState } from 'react';
import type { PickTask, PickTaskLine, PickTaskZoneSegment, PickWave } from '@ops/contracts';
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
  claimPickTask,
  confirmPick,
  confirmWaveBatchPick,
  getPickTask,
  getWaveDetail,
  handoffZoneSegment,
  listPickTasks,
  listPickWaves,
  listZoneSegments,
  lookupProductBarcode,
  reportMobilePickException,
  startPickTask,
} from '../../services/scanApi.js';
import { createIdempotencyKey, resolveWarehouseLocationScan } from '../../utils/scanParsers.js';

export function ScanPickingPage() {
  const [tasks, setTasks] = useState<PickTask[]>([]);
  const [selected, setSelected] = useState<PickTask | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [verifiedLocId, setVerifiedLocId] = useState<string | null>(null);
  const [verifiedSku, setVerifiedSku] = useState(false);
  const [pickedQty, setPickedQty] = useState('1');
  const [serialNumber, setSerialNumber] = useState('');
  const [scanFeedback, setScanFeedback] = useState<ScanFeedback | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const [pickMode, setPickMode] = useState<'discrete' | 'wave'>('discrete');
  const [waves, setWaves] = useState<PickWave[]>([]);
  const [selectedWave, setSelectedWave] = useState<PickWave | null>(null);
  const [zoneSegments, setZoneSegments] = useState<PickTaskZoneSegment[]>([]);
  const [toteCode, setToteCode] = useState('TOTE-1');
  const [shortReason, setShortReason] = useState('');
  const [showShortForm, setShowShortForm] = useState(false);

  const loadTasks = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await listPickTasks();
      setTasks(
        res.items.filter(
          (t) =>
            t.status === 'pending' ||
            t.status === 'assigned' ||
            t.status === 'in_progress',
        ),
      );
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Unable to load pick tasks.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadTasks();
  }, [loadTasks]);

  const pickLines = selected?.lines ?? [];
  const activeLine: PickTaskLine | null =
    pickLines.find((l) => l.status !== 'picked' && l.targetBaseQty - l.pickedBaseQty > 0) ?? null;

  async function openTask(taskId: string) {
    setLoading(true);
    setError(null);
    setVerifiedLocId(null);
    setVerifiedSku(false);
    setScanFeedback(null);
    try {
      const [detail, zones] = await Promise.all([
        getPickTask(taskId),
        listZoneSegments(taskId).catch(() => []),
      ]);
      setSelected(detail);
      setZoneSegments(zones);
      const firstOpen = (detail.lines ?? []).find((l) => l.targetBaseQty - l.pickedBaseQty > 0);
      setPickedQty(
        firstOpen
          ? String(firstOpen.serialNumber ? 1 : firstOpen.targetBaseQty - firstOpen.pickedBaseQty)
          : '1',
      );
      setSerialNumber(firstOpen?.serialNumber ?? '');
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Unable to load pick task.');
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
        current = await claimPickTask(current.id, { version: current.version });
      }
      if (current.status === 'assigned') {
        current = await startPickTask(current.id, { version: current.version });
      }
      setSelected(current);
      setScanFeedback({ tone: 'info', message: 'Pick task started. Scan source location first.' });
    } catch (err: unknown) {
      setScanFeedback({
        tone: 'danger',
        message: err instanceof Error ? err.message : 'Unable to claim/start pick task.',
      });
    } finally {
      setSubmitting(false);
    }
  }

  async function handleStepScan(raw: string) {
    if (!selected || !activeLine) return;
    setScanFeedback(null);

    if (!verifiedLocId) {
      try {
        const loc = await resolveWarehouseLocationScan(selected.warehouseId, raw);
        if (loc.id !== activeLine.locationId) {
          setScanFeedback({
            tone: 'danger',
            message: `Scanned bin ${loc.locationCode} does not match expected ${activeLine.locationCode ?? activeLine.locationId}.`,
          });
          return;
        }
        setVerifiedLocId(loc.id);
        setScanFeedback({
          tone: 'success',
          message: `Source bin ${loc.locationCode} verified. Now scan SKU barcode.`,
        });
      } catch (err: unknown) {
        setScanFeedback({
          tone: 'danger',
          message: err instanceof Error ? err.message : 'Location scan failed.',
        });
      }
      return;
    }

    try {
      const lookup = await lookupProductBarcode({
        barcode: raw,
        clientId: selected.clientId,
      });
      const matched = lookup.matches.find((m) => m.productId === activeLine.productId);
      if (!matched) {
        setVerifiedSku(false);
        setScanFeedback({
          tone: 'danger',
          message: `Scanned barcode "${raw}" does not match expected SKU ${activeLine.skuCode ?? activeLine.productId}.`,
        });
        return;
      }
      setVerifiedSku(true);
      setScanFeedback({
        tone: 'success',
        message: `SKU ${matched.skuCode} verified. Confirm picked quantity.`,
      });
    } catch (err: unknown) {
      setScanFeedback({
        tone: 'danger',
        message: err instanceof Error ? err.message : 'Barcode lookup failed.',
      });
    }
  }

  async function handleConfirmPick() {
    if (!selected || !activeLine || !verifiedLocId || !verifiedSku) return;
    const qty = Number(pickedQty);
    if (!qty || qty <= 0) {
      setScanFeedback({ tone: 'danger', message: 'Enter valid picked quantity > 0.' });
      return;
    }
    setSubmitting(true);
    setScanFeedback(null);
    try {
      const res = await confirmPick(selected.id, {
        taskLineId: activeLine.id,
        pickedQtyBase: qty,
        locationId: verifiedLocId,
        productId: activeLine.productId,
        batchNumber: activeLine.batchNumber ?? null,
        serialNumber: serialNumber.trim() || activeLine.serialNumber || null,
        idempotencyKey: createIdempotencyKey('scan-pick'),
        version: selected.version,
      });
      setSelected(res.task);
      setVerifiedLocId(null);
      setVerifiedSku(false);
      const nextLine = (res.task.lines ?? []).find((l) => l.targetBaseQty - l.pickedBaseQty > 0);
      setPickedQty(
        nextLine
          ? String(nextLine.serialNumber ? 1 : nextLine.targetBaseQty - nextLine.pickedBaseQty)
          : '1',
      );
      setSerialNumber(nextLine?.serialNumber ?? '');
      setScanFeedback({
        tone: 'success',
        message: `Picked ${qty} ${activeLine.baseUom} of ${activeLine.skuCode ?? activeLine.productId}.`,
      });
    } catch (err: unknown) {
      setScanFeedback({
        tone: 'danger',
        message: err instanceof Error ? err.message : 'Pick confirmation failed.',
      });
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <ScanShell
      title={selected ? selected.taskNumber : 'Picking Scan'}
      subtitle="WH-09 Picking Execution"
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
                setVerifiedLocId(null);
                setVerifiedSku(false);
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
                {selected.status === 'pending' ? 'Claim & Start' : 'Start Pick'}
              </Button>
            ) : verifiedLocId && verifiedSku && activeLine ? (
              <Button
                variant="primary"
                className="scan-touch-btn"
                loading={submitting}
                onClick={() => void handleConfirmPick()}
              >
                Confirm Pick
              </Button>
            ) : null}
          </>
        ) : undefined
      }
    >
      {error ? <Alert tone="danger">{error}</Alert> : null}

      {!selected && !selectedWave ? (
        <div className="mb-3 flex gap-2">
          <Button
            variant={pickMode === 'discrete' ? 'primary' : 'secondary'}
            onClick={() => setPickMode('discrete')}
          >
            Discrete Tasks
          </Button>
          <Button
            variant={pickMode === 'wave' ? 'primary' : 'secondary'}
            onClick={() => {
              setPickMode('wave');
              void listPickWaves()
                .then((res) =>
                  setWaves(res.items.filter((w) => w.status === 'released' || w.status === 'in_progress')),
                )
                .catch(() => setWaves([]));
            }}
          >
            Batch / Cluster Waves
          </Button>
        </div>
      ) : null}

      {loading ? (
        <LoadingState message="Loading pick queue..." />
      ) : selectedWave ? (
        <div className="space-y-3">
          <div className="flex items-center justify-between">
            <strong>{selectedWave.waveNumber} ({selectedWave.waveType})</strong>
            <Button variant="secondary" onClick={() => setSelectedWave(null)}>Back</Button>
          </div>
          {selectedWave.waveType === 'cluster' ? (
            <FormField id="wave-tote" label="Target Cart / Tote Code">
              <Input id="wave-tote" value={toteCode} onChange={(e) => setToteCode(e.target.value)} />
            </FormField>
          ) : null}
          {(selectedWave.consolidatedLines ?? []).filter((l) => l.remainingQty > 0).map((line, idx) => (
            <div key={`${line.locationId}-${line.productId}-${idx}`} className="scan-task-card">
              <div className="scan-kv-row">
                <span className="scan-kv-label">Bin / SKU</span>
                <span className="scan-kv-value">{line.locationCode} · {line.skuCode}</span>
              </div>
              <div className="scan-kv-row">
                <span className="scan-kv-label">Remaining</span>
                <span className="scan-kv-value">{line.remainingQty}</span>
              </div>
              <Button
                variant="primary"
                className="scan-touch-btn"
                loading={submitting}
                onClick={() => {
                  setSubmitting(true);
                  void confirmWaveBatchPick(selectedWave.id, {
                    locationId: line.locationId,
                    productId: line.productId,
                    ...(line.batchNumber ? { batchNumber: line.batchNumber } : {}),
                    pickedQtyBase: line.remainingQty,
                    idempotencyKey: createIdempotencyKey('wave-pick'),
                  })
                    .then((updated) => {
                      setSelectedWave(updated);
                      setScanFeedback({ tone: 'success', message: `Confirmed ${line.remainingQty} x ${line.skuCode}` });
                    })
                    .catch((e) => setError(e instanceof Error ? e.message : 'Batch pick failed'))
                    .finally(() => setSubmitting(false));
                }}
              >
                Confirm Batch Pick ({line.remainingQty})
              </Button>
            </div>
          ))}
        </div>
      ) : pickMode === 'wave' ? (
        waves.length === 0 ? (
          <EmptyState title="No active waves" description="No released batch or cluster waves available." />
        ) : (
          <div className="scan-hub-grid">
            {waves.map((w) => (
              <div key={w.id} className="scan-task-card">
                <div className="scan-kv-row">
                  <strong>{w.waveNumber}</strong>
                  <StatusBadge tone="info">{w.waveType}</StatusBadge>
                </div>
                <Button
                  variant="primary"
                  className="scan-touch-btn"
                  onClick={() => void getWaveDetail(w.id).then(setSelectedWave)}
                >
                  Open Wave
                </Button>
              </div>
            ))}
          </div>
        )
      ) : !selected ? (
        tasks.length === 0 ? (
          <EmptyState title="No active pick tasks" description="No open or in-progress pick tasks." />
        ) : (
          <div className="scan-hub-grid">
            {tasks.map((t) => (
              <div key={t.id} className="scan-task-card">
                <div className="scan-kv-row">
                  <strong>{t.taskNumber}</strong>
                  <StatusBadge tone="info">{t.status}</StatusBadge>
                </div>
                <div className="scan-kv-row">
                  <span className="scan-kv-label">Order</span>
                  <span className="scan-kv-value">{t.orderNumber ?? t.orderId}</span>
                </div>
                <div className="scan-kv-row">
                  <span className="scan-kv-label">Lines</span>
                  <span className="scan-kv-value">{(t.lines ?? []).length}</span>
                </div>
                <Button variant="primary" className="scan-touch-btn" onClick={() => void openTask(t.id)}>
                  Open Pick Task
                </Button>
              </div>
            ))}
          </div>
        )
      ) : !activeLine ? (
        <Alert tone="success">All lines on {selected.taskNumber} are picked ({selected.status}).</Alert>
      ) : (
        <>
          <div className="scan-task-card">
            <div className="scan-kv-row">
              <span className="scan-kv-label">Source Bin</span>
              <span className="scan-kv-value">{activeLine.locationCode ?? activeLine.locationId}</span>
            </div>
            <div className="scan-kv-row">
              <span className="scan-kv-label">SKU</span>
              <span className="scan-kv-value">{activeLine.skuCode ?? activeLine.productId}</span>
            </div>
            <div className="scan-kv-row">
              <span className="scan-kv-label">Remaining</span>
              <span className="scan-kv-value">
                {activeLine.targetBaseQty - activeLine.pickedBaseQty} {activeLine.baseUom}
              </span>
            </div>
          </div>

          {selected.status === 'in_progress' ? (
            <>
              <ScanInputBar
                id="pick-step-scan"
                label={!verifiedLocId ? 'Step 1: Scan Source Location' : 'Step 2: Scan Product Barcode'}
                placeholder={!verifiedLocId ? 'Scan bin QR or barcode...' : 'Scan product barcode...'}
                busy={submitting}
                feedback={scanFeedback}
                onScan={handleStepScan}
              />

              {verifiedLocId && verifiedSku ? (
                <div className="scan-task-card">
                  <FormField id="pick-qty" label={`Picked Qty (${activeLine.baseUom})`} required>
                    <Input
                      id="pick-qty"
                      type="number"
                      min={0}
                      step="any"
                      value={pickedQty}
                      onChange={(e) => setPickedQty(e.target.value)}
                      style={{ minHeight: 48 }}
                    />
                  </FormField>
                  {activeLine.serialNumber ? (
                    <FormField id="pick-serial" label="Serial Number" required>
                      <Input
                        id="pick-serial"
                        value={serialNumber}
                        onChange={(e) => setSerialNumber(e.target.value)}
                        style={{ minHeight: 48 }}
                      />
                    </FormField>
                  ) : null}
                </div>
              ) : null}

              <div className="mt-3">
                <Button variant="secondary" onClick={() => setShowShortForm((v) => !v)}>
                  Report Short-Pick / Damage
                </Button>
                {showShortForm ? (
                  <div className="scan-task-card mt-2">
                    <FormField id="short-reason" label="Exception Reason" required>
                      <Input
                        id="short-reason"
                        value={shortReason}
                        onChange={(e) => setShortReason(e.target.value)}
                        placeholder="e.g. Bin empty / damaged units"
                      />
                    </FormField>
                    <Button
                      variant="secondary"
                      loading={submitting}
                      onClick={() => {
                        if (!shortReason.trim()) return;
                        setSubmitting(true);
                        void reportMobilePickException(selected.id, {
                          taskLineId: activeLine.id,
                          exceptionType: 'short_pick',
                          affectedQtyBase: Math.max(1, activeLine.targetBaseQty - activeLine.pickedBaseQty),
                          reason: shortReason.trim(),
                          version: selected.version,
                          fireCountTrigger: true,
                        })
                          .then(() => {
                            setShowShortForm(false);
                            setShortReason('');
                            setScanFeedback({ tone: 'info', message: 'Short-pick exception reported.' });
                            return openTask(selected.id);
                          })
                          .catch((e) => setError(e instanceof Error ? e.message : 'Exception failed'))
                          .finally(() => setSubmitting(false));
                      }}
                    >
                      Submit Short-Pick Exception
                    </Button>
                  </div>
                ) : null}
              </div>

              {zoneSegments.length > 0 ? (
                <div className="scan-task-card mt-3">
                  <strong>Zone Pick-and-Pass Segments</strong>
                  {zoneSegments.map((seg) => (
                    <div key={seg.id} className="scan-kv-row">
                      <span>
                        #{seg.sequenceOrder} {seg.zoneCode ?? seg.zoneId.slice(0, 6)} ({seg.status})
                      </span>
                      {seg.status === 'pending' || seg.status === 'in_progress' ? (
                        <Button
                          size="sm"
                          onClick={() =>
                            void handoffZoneSegment(selected.id, seg.id, {
                              toteCode,
                              version: seg.version,
                            }).then(() => openTask(selected.id))
                          }
                        >
                          Handoff Tote
                        </Button>
                      ) : null}
                    </div>
                  ))}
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
