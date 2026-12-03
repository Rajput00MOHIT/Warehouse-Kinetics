import { useCallback, useEffect, useState } from 'react';
import type { BarcodeLookupMatch, PackPackage, PackTask, PackTaskLine } from '@ops/contracts';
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
  claimPackTask,
  createPackPackage,
  getPackTask,
  listPackTasks,
  lookupProductBarcode,
  packItem,
  sealPackPackage,
  startPackTask,
} from '../../services/scanApi.js';
import { createIdempotencyKey } from '../../utils/scanParsers.js';

export function ScanPackingPage() {
  const [tasks, setTasks] = useState<PackTask[]>([]);
  const [selected, setSelected] = useState<PackTask | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [matchedLine, setMatchedLine] = useState<{
    line: PackTaskLine;
    match: BarcodeLookupMatch;
  } | null>(null);
  const [packQty, setPackQty] = useState('1');
  const [scanFeedback, setScanFeedback] = useState<ScanFeedback | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const loadTasks = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await listPackTasks();
      setTasks(
        res.items.filter(
          (t) =>
            t.status === 'pending' ||
            t.status === 'assigned' ||
            t.status === 'in_progress',
        ),
      );
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Unable to load pack tasks.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadTasks();
  }, [loadTasks]);

  const openPackage: PackPackage | null =
    (selected?.packages ?? []).find((p) => p.status === 'open') ?? null;

  async function openTask(taskId: string) {
    setLoading(true);
    setError(null);
    setMatchedLine(null);
    setScanFeedback(null);
    try {
      const detail = await getPackTask(taskId);
      setSelected(detail);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Unable to load pack task.');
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
        current = await claimPackTask(current.id, { version: current.version });
      }
      if (current.status === 'assigned') {
        current = await startPackTask(current.id, { version: current.version });
      }
      setSelected(current);
      setScanFeedback({ tone: 'info', message: 'Pack task started. Create a carton and scan SKUs.' });
    } catch (err: unknown) {
      setScanFeedback({
        tone: 'danger',
        message: err instanceof Error ? err.message : 'Unable to claim/start pack task.',
      });
    } finally {
      setSubmitting(false);
    }
  }

  async function handleCreateCarton() {
    if (!selected) return;
    setSubmitting(true);
    setScanFeedback(null);
    try {
      const pkg = await createPackPackage(selected.id, {
        cartonTypeCode: 'STD',
        version: selected.version,
      });
      const refreshed = await getPackTask(selected.id);
      setSelected(refreshed);
      setScanFeedback({
        tone: 'success',
        message: `Created carton ${pkg.lpnCode}. Scan product barcode to pack.`,
      });
    } catch (err: unknown) {
      setScanFeedback({
        tone: 'danger',
        message: err instanceof Error ? err.message : 'Unable to create carton.',
      });
    } finally {
      setSubmitting(false);
    }
  }

  async function handleBarcodeScan(barcode: string) {
    if (!selected) return;
    setScanFeedback(null);
    try {
      const lookup = await lookupProductBarcode({
        barcode,
        clientId: selected.clientId,
      });
      const match = lookup.matches[0];
      if (lookup.resolution === 'not_found' || !match) {
        setMatchedLine(null);
        setScanFeedback({ tone: 'danger', message: `Barcode "${barcode}" not found.` });
        return;
      }
      const line = (selected.lines ?? []).find(
        (l) => l.productId === match.productId && l.pickedBaseQty - l.packedBaseQty > 0,
      );
      if (!line) {
        setMatchedLine(null);
        setScanFeedback({
          tone: 'danger',
          message: `SKU ${match.skuCode} has no remaining quantity on this pack task.`,
        });
        return;
      }
      const remaining = line.pickedBaseQty - line.packedBaseQty;
      setMatchedLine({ line, match });
      setPackQty(String(line.serialNumber ? 1 : remaining));
      setScanFeedback({
        tone: 'success',
        message: `Matched ${match.skuCode} (${remaining} ${line.baseUom} remaining).`,
      });
    } catch (err: unknown) {
      setScanFeedback({
        tone: 'danger',
        message: err instanceof Error ? err.message : 'Barcode lookup failed.',
      });
    }
  }

  async function handlePackItem() {
    if (!selected || !openPackage || !matchedLine) return;
    const qty = Number(packQty);
    if (!qty || qty <= 0) {
      setScanFeedback({ tone: 'danger', message: 'Enter valid quantity > 0.' });
      return;
    }
    setSubmitting(true);
    setScanFeedback(null);
    try {
      await packItem(selected.id, {
        packageId: openPackage.id,
        taskLineId: matchedLine.line.id,
        productId: matchedLine.line.productId,
        packedQtyBase: qty,
        batchNumber: matchedLine.line.batchNumber ?? null,
        serialNumber: matchedLine.line.serialNumber ?? null,
        idempotencyKey: createIdempotencyKey('scan-pack'),
        version: selected.version,
      });
      const refreshed = await getPackTask(selected.id);
      setSelected(refreshed);
      setMatchedLine(null);
      setScanFeedback({
        tone: 'success',
        message: `Packed ${qty} ${matchedLine.line.baseUom} into ${openPackage.lpnCode}.`,
      });
    } catch (err: unknown) {
      setScanFeedback({
        tone: 'danger',
        message: err instanceof Error ? err.message : 'Pack item failed.',
      });
    } finally {
      setSubmitting(false);
    }
  }

  async function handleSealCarton() {
    if (!selected || !openPackage) return;
    setSubmitting(true);
    setScanFeedback(null);
    try {
      await sealPackPackage(openPackage.id, { version: openPackage.version });
      const refreshed = await getPackTask(selected.id);
      setSelected(refreshed);
      setScanFeedback({ tone: 'success', message: `Sealed carton ${openPackage.lpnCode}.` });
    } catch (err: unknown) {
      setScanFeedback({
        tone: 'danger',
        message: err instanceof Error ? err.message : 'Unable to seal carton.',
      });
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <ScanShell
      title={selected ? selected.taskNumber : 'Packing Scan'}
      subtitle="WH-10 Packing & Cartonization"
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
                setMatchedLine(null);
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
                {selected.status === 'pending' ? 'Claim & Start' : 'Start Pack'}
              </Button>
            ) : matchedLine && openPackage ? (
              <Button
                variant="primary"
                className="scan-touch-btn"
                loading={submitting}
                onClick={() => void handlePackItem()}
              >
                Pack into {openPackage.lpnCode}
              </Button>
            ) : openPackage ? (
              <Button
                variant="primary"
                className="scan-touch-btn"
                loading={submitting}
                onClick={() => void handleSealCarton()}
              >
                Seal {openPackage.lpnCode}
              </Button>
            ) : null}
          </>
        ) : undefined
      }
    >
      {error ? <Alert tone="danger">{error}</Alert> : null}

      {loading ? (
        <LoadingState message="Loading pack queue..." />
      ) : !selected ? (
        tasks.length === 0 ? (
          <EmptyState title="No active pack tasks" description="No open or in-progress pack tasks." />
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
                <Button variant="primary" className="scan-touch-btn" onClick={() => void openTask(t.id)}>
                  Open Pack Task
                </Button>
              </div>
            ))}
          </div>
        )
      ) : (
        <>
          <div className="scan-task-card">
            <div className="scan-kv-row">
              <span className="scan-kv-label">Order</span>
              <span className="scan-kv-value">{selected.orderNumber ?? selected.orderId}</span>
            </div>
            <div className="scan-kv-row">
              <span className="scan-kv-label">Open Carton</span>
              <span className="scan-kv-value">{openPackage ? openPackage.lpnCode : 'None'}</span>
            </div>
          </div>

          {selected.status === 'in_progress' ? (
            !openPackage ? (
              <Button
                variant="primary"
                className="scan-touch-btn"
                loading={submitting}
                onClick={() => void handleCreateCarton()}
              >
                Create Carton
              </Button>
            ) : (
              <>
                <ScanInputBar
                  id="pack-barcode-scan"
                  label="Scan Product Barcode"
                  placeholder="Scan EAN / UPC / Code128..."
                  busy={submitting}
                  feedback={scanFeedback}
                  onScan={handleBarcodeScan}
                />

                {matchedLine ? (
                  <div className="scan-task-card">
                    <div className="scan-kv-row">
                      <strong>{matchedLine.match.skuCode}</strong>
                      <StatusBadge tone="success">{matchedLine.line.baseUom}</StatusBadge>
                    </div>
                    <FormField id="pack-qty" label={`Pack Qty (${matchedLine.line.baseUom})`} required>
                      <Input
                        id="pack-qty"
                        type="number"
                        min={0}
                        step="any"
                        value={packQty}
                        onChange={(e) => setPackQty(e.target.value)}
                        style={{ minHeight: 48 }}
                      />
                    </FormField>
                  </div>
                ) : null}
              </>
            )
          ) : (
            scanFeedback ? <Alert tone={scanFeedback.tone}>{scanFeedback.message}</Alert> : null
          )}
        </>
      )}
    </ScanShell>
  );
}
