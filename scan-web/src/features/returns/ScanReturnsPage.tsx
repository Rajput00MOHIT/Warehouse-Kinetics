import { useCallback, useEffect, useState } from 'react';
import { CheckCircle2 } from 'lucide-react';
import type { Location, RmaLine, RmaRequest } from '@ops/contracts';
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
  getRmaDetail,
  listRmas,
  lookupProductBarcode,
  receiveRmaLine,
} from '../../services/scanApi.js';
import { createIdempotencyKey, resolveWarehouseLocationScan } from '../../utils/scanParsers.js';

export function ScanReturnsPage() {
  const [rmas, setRmas] = useState<RmaRequest[]>([]);
  const [selectedRma, setSelectedRma] = useState<RmaRequest | null>(null);
  const [selectedLine, setSelectedLine] = useState<RmaLine | null>(null);
  const [searchTerm, setSearchTerm] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [scannedLoc, setScannedLoc] = useState<Location | null>(null);
  const [scannedProductVerified, setScannedProductVerified] = useState(false);
  const [receivedQty, setReceivedQty] = useState('1');
  const [batchNumber, setBatchNumber] = useState('');
  const [scanFeedback, setScanFeedback] = useState<ScanFeedback | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const loadRmas = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await listRmas(undefined, searchTerm.trim() || undefined);
      setRmas(
        res.items.filter((r) =>
          ['expected', 'received', 'partially_received', 'inspecting'].includes(r.status),
        ),
      );
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Unable to load incoming RMAs.');
    } finally {
      setLoading(false);
    }
  }, [searchTerm]);

  useEffect(() => {
    void loadRmas();
  }, [loadRmas]);

  async function openRma(rmaId: string) {
    setLoading(true);
    setError(null);
    setSelectedLine(null);
    setScannedLoc(null);
    setScannedProductVerified(false);
    setReceivedQty('1');
    setBatchNumber('');
    setScanFeedback(null);
    try {
      const detail = await getRmaDetail(rmaId);
      setSelectedRma(detail);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Unable to load RMA details.');
    } finally {
      setLoading(false);
    }
  }

  async function handleRmaLookupScan(rawValue: string) {
    const trimmed = rawValue.trim().toLowerCase();
    const match = rmas.find(
      (r) =>
        r.rmaNumber.toLowerCase() === trimmed ||
        (r.trackingNumber ?? '').toLowerCase() === trimmed,
    );
    if (match) {
      await openRma(match.id);
      return;
    }
    setScanFeedback({
      tone: 'danger',
      message: `No eligible incoming RMA matched '${rawValue}'.`,
    });
  }

  function selectLine(line: RmaLine) {
    setSelectedLine(line);
    setScannedLoc(null);
    setScannedProductVerified(false);
    const remaining = Math.max(1, line.expectedBaseQty - line.receivedBaseQty);
    setReceivedQty(String(remaining));
    setBatchNumber(line.batchNumber ?? '');
    setScanFeedback({
      tone: 'info',
      message: 'Step 1: Scan quarantine / receiving location barcode.',
    });
  }

  async function handleFloorScan(rawValue: string) {
    if (!selectedRma || !selectedLine) return;
    setScanFeedback(null);

    if (!scannedLoc) {
      try {
        const loc = await resolveWarehouseLocationScan(selectedRma.warehouseId, rawValue);
        setScannedLoc(loc);
        setScanFeedback({
          tone: 'success',
          message: `Location ${loc.locationCode} verified. Step 2: Scan returned SKU barcode.`,
        });
      } catch (err: unknown) {
        setScanFeedback({
          tone: 'danger',
          message: err instanceof Error ? err.message : 'Invalid location scan.',
        });
      }
      return;
    }

    if (!scannedProductVerified) {
      if (!selectedLine.productId) {
        setScannedProductVerified(true);
        setScanFeedback({
          tone: 'success',
          message: 'Unplanned item acknowledged. Confirm received quantity.',
        });
        return;
      }
      try {
        const res = await lookupProductBarcode({ barcode: rawValue, clientId: selectedRma.clientId });
        const match = res.matches.find((m) => m.productId === selectedLine.productId) ?? res.matches[0];
        if (!match || match.productId !== selectedLine.productId) {
          setScanFeedback({
            tone: 'danger',
            message: `Unexpected SKU '${match?.skuCode ?? rawValue}'. Expected ${selectedLine.sku ?? selectedLine.productId}.`,
          });
          return;
        }
        setScannedProductVerified(true);
        setScanFeedback({
          tone: 'success',
          message: `SKU ${match.skuCode} verified. Enter received quantity and confirm intake.`,
        });
      } catch (err: unknown) {
        setScanFeedback({
          tone: 'danger',
          message: err instanceof Error ? err.message : 'Unrecognized product barcode.',
        });
      }
    }
  }

  async function handleConfirmIntake() {
    if (!selectedRma || !selectedLine || !scannedLoc) return;
    const qty = Number(receivedQty);
    if (!Number.isFinite(qty) || qty <= 0) {
      setScanFeedback({ tone: 'danger', message: 'Enter a valid positive received quantity.' });
      return;
    }
    setSubmitting(true);
    setScanFeedback(null);
    try {
      const res = await receiveRmaLine(selectedRma.id, {
        rmaLineId: selectedLine.id,
        locationId: scannedLoc.id,
        receivedQtyBase: qty,
        batchNumber: batchNumber.trim() || null,
        idempotencyKey: createIdempotencyKey('scan-rma'),
        version: selectedRma.version,
      });
      setSelectedRma(res.rma);
      setSelectedLine(null);
      setScannedLoc(null);
      setScannedProductVerified(false);
      setScanFeedback({
        tone: 'success',
        message: `Received ${qty} unit(s) into quarantine (${res.receipt.receiptNumber}). Routed to WH-12 inspection.`,
      });
    } catch (err: unknown) {
      setScanFeedback({
        tone: 'danger',
        message: err instanceof Error ? err.message : 'RMA intake failed.',
      });
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <ScanShell
      title={selectedRma ? selectedRma.rmaNumber : 'RMA Intake Scan'}
      subtitle="WH-12 Mobile Return Receiving"
      showBack
      backTo="/"
      footer={
        selectedRma ? (
          <>
            <Button
              variant="secondary"
              className="scan-touch-btn"
              onClick={() => {
                if (selectedLine) {
                  setSelectedLine(null);
                  setScannedLoc(null);
                  setScannedProductVerified(false);
                  setScanFeedback(null);
                } else {
                  setSelectedRma(null);
                  setScanFeedback(null);
                  void loadRmas();
                }
              }}
            >
              {selectedLine ? 'Back to RMA Lines' : 'RMA List'}
            </Button>
            {selectedLine && scannedLoc && scannedProductVerified ? (
              <Button
                variant="primary"
                className="scan-touch-btn"
                loading={submitting}
                onClick={() => void handleConfirmIntake()}
              >
                Confirm Intake
              </Button>
            ) : null}
          </>
        ) : null
      }
    >
      {loading ? (
        <LoadingState message="Loading incoming RMAs..." />
      ) : error ? (
        <Alert tone="danger">{error}</Alert>
      ) : !selectedRma ? (
        <>
          <ScanInputBar
            id="rma-lookup-scan"
            label="Scan RMA # or Tracking #"
            placeholder="Scan RMA-xxxx or tracking barcode..."
            onScan={(val) => void handleRmaLookupScan(val)}
            feedback={scanFeedback}
          />

          <Input
            aria-label="Filter RMAs"
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            placeholder="Search RMA # or customer reference..."
          />

          {rmas.length === 0 ? (
            <EmptyState
              title="No incoming RMAs ready for intake"
              description="Expected and partially received RMAs appear here."
            />
          ) : (
            <div className="scan-hub-grid">
              {rmas.map((rma) => (
                <div key={rma.id} className="scan-task-card">
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <span style={{ fontWeight: 700, fontSize: 'var(--text-md)' }}>
                      {rma.rmaNumber}
                    </span>
                    <StatusBadge tone="info">{rma.status}</StatusBadge>
                  </div>
                  <div className="scan-kv-row">
                    <span>Type: {rma.returnType}</span>
                    {rma.orderNumber ? <span>Order: {rma.orderNumber}</span> : null}
                  </div>
                  <Button
                    variant="primary"
                    className="scan-touch-btn"
                    onClick={() => void openRma(rma.id)}
                  >
                    Open RMA
                  </Button>
                </div>
              ))}
            </div>
          )}
        </>
      ) : !selectedLine ? (
        <>
          <Alert tone="info">
            Received items are posted to quarantine for WH-12 inspection and non-self disposition approval.
          </Alert>
          {scanFeedback ? <Alert tone={scanFeedback.tone}>{scanFeedback.message}</Alert> : null}
          <div className="scan-hub-grid">
            {(selectedRma.lines ?? []).map((line) => (
              <div key={line.id} className="scan-task-card">
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <span style={{ fontWeight: 700 }}>{line.sku ?? line.unknownSkuDescription ?? 'Unplanned Item'}</span>
                  <StatusBadge tone={line.status === 'received' ? 'success' : 'warning'}>
                    {line.status}
                  </StatusBadge>
                </div>
                <div className="scan-kv-row">
                  <span>Expected: {line.expectedBaseQty}</span>
                  <span>Received: {line.receivedBaseQty}</span>
                </div>
                <Button
                  variant="primary"
                  className="scan-touch-btn"
                  onClick={() => selectLine(line)}
                >
                  Receive Line
                </Button>
              </div>
            ))}
          </div>
        </>
      ) : (
        <>
          <div className="scan-task-card">
            <div style={{ fontWeight: 700 }}>
              {selectedLine.sku ?? selectedLine.unknownSkuDescription ?? 'Returned Item'}
            </div>
            <div className="scan-kv-row">
              <span>Expected: {selectedLine.expectedBaseQty}</span>
              <span>Already Received: {selectedLine.receivedBaseQty}</span>
            </div>
            <div className="scan-kv-row">
              <span>
                Quarantine Loc: {scannedLoc ? scannedLoc.locationCode : 'Pending scan'}
              </span>
              {scannedProductVerified ? (
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                  <CheckCircle2 size={14} /> SKU Verified
                </span>
              ) : null}
            </div>
          </div>

          <ScanInputBar
            id="rma-floor-scan"
            label={!scannedLoc ? 'Scan Quarantine Location' : 'Scan Returned SKU Barcode'}
            placeholder={!scannedLoc ? 'Scan LOC:... barcode' : 'Scan product barcode'}
            onScan={(val) => void handleFloorScan(val)}
            feedback={scanFeedback}
          />

          {scannedLoc && scannedProductVerified ? (
            <div className="scan-task-card">
              <FormField id="rma-rcv-qty" label="Received Quantity (Base)">
                <Input
                  id="rma-rcv-qty"
                  type="number"
                  value={receivedQty}
                  onChange={(e) => setReceivedQty(e.target.value)}
                />
              </FormField>
              <FormField id="rma-batch" label="Batch / Lot (Optional)">
                <Input
                  id="rma-batch"
                  value={batchNumber}
                  onChange={(e) => setBatchNumber(e.target.value)}
                />
              </FormField>
            </div>
          ) : null}
        </>
      )}
    </ScanShell>
  );
}
