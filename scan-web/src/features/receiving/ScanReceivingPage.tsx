import { useCallback, useEffect, useState } from 'react';
import {
  WH04_BLIND_ROLES,
  type BarcodeLookupMatch,
  type Receipt,
  type ReceiptDetail,
} from '@ops/contracts';
import {
  Alert,
  Button,
  EmptyState,
  FormField,
  Input,
  LoadingState,
  StatusBadge,
} from '@ops/ui';
import { useAuth } from '../../app/AuthContext.js';
import { ScanInputBar, type ScanFeedback } from '../../components/ScanInputBar.js';
import { UnknownBarcodeOnboardCard } from '../../components/UnknownBarcodeOnboardCard.js';
import { ScanShell } from '../../layouts/ScanShell.js';
import {
  getReceiptDetail,
  listActiveReceipts,
  lookupProductBarcode,
  recordReceiptLine,
} from '../../services/scanApi.js';
import { createIdempotencyKey } from '../../utils/scanParsers.js';

export function ScanReceivingPage() {
  const { hasAnyRole } = useAuth();
  const canSeeExpectedQty = hasAnyRole(WH04_BLIND_ROLES);

  const [receipts, setReceipts] = useState<Receipt[]>([]);
  const [selected, setSelected] = useState<ReceiptDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [matchedProduct, setMatchedProduct] = useState<BarcodeLookupMatch | null>(null);
  const [unknownBarcode, setUnknownBarcode] = useState<string | null>(null);
  const [acceptedQty, setAcceptedQty] = useState('1');
  const [damagedQty, setDamagedQty] = useState('0');
  const [batchNumber, setBatchNumber] = useState('');
  const [serialNumber, setSerialNumber] = useState('');
  const [expiryDate, setExpiryDate] = useState('');
  const [scanFeedback, setScanFeedback] = useState<ScanFeedback | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const loadReceipts = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await listActiveReceipts();
      setReceipts(res.items);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Unable to load active receipts.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadReceipts();
  }, [loadReceipts]);

  async function openReceipt(receiptId: string) {
    setLoading(true);
    setError(null);
    setMatchedProduct(null);
    setUnknownBarcode(null);
    setScanFeedback(null);
    try {
      const detail = await getReceiptDetail(receiptId);
      setSelected(detail);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Unable to load receipt detail.');
    } finally {
      setLoading(false);
    }
  }

  async function handleBarcodeScan(barcode: string) {
    if (!selected) return;
    setScanFeedback(null);
    try {
      const result = await lookupProductBarcode({
        barcode,
        clientId: selected.clientId,
      });
      const match = result.matches[0];
      if (result.resolution === 'not_found' || !match) {
        setMatchedProduct(null);
        setUnknownBarcode(barcode.trim());
        setScanFeedback({ tone: 'info', message: `Barcode "${barcode}" not found — complete onboarding below.` });
        return;
      }
      setUnknownBarcode(null);
      if (result.resolution === 'ambiguous') {
        setMatchedProduct(null);
        setScanFeedback({
          tone: 'danger',
          message: `Barcode "${barcode}" matched multiple SKUs (${result.matches.length}).`,
        });
        return;
      }
      setMatchedProduct(match);
      setAcceptedQty('1');
      setDamagedQty('0');
      setBatchNumber('');
      setSerialNumber('');
      setExpiryDate('');
      setScanFeedback({
        tone: 'success',
        message: `Matched ${match.skuCode} — ${match.productName} (${match.uomCode})`,
      });
    } catch (err: unknown) {
      setScanFeedback({
        tone: 'danger',
        message: err instanceof Error ? err.message : 'Barcode lookup failed.',
      });
    }
  }

  async function handleConfirmLine() {
    if (!selected || !matchedProduct) return;
    const accepted = Number(acceptedQty) || 0;
    const damaged = Number(damagedQty) || 0;
    if (accepted + damaged <= 0) {
      setScanFeedback({ tone: 'danger', message: 'Enter accepted or damaged quantity > 0.' });
      return;
    }

    setSubmitting(true);
    setScanFeedback(null);
    try {
      const hasTracking =
        batchNumber.trim().length > 0 ||
        serialNumber.trim().length > 0 ||
        expiryDate.trim().length > 0;
      const trackingEntries = hasTracking
        ? [
            {
              disposition: 'accepted' as const,
              batchNumber: batchNumber.trim() || null,
              serialNumber: serialNumber.trim() || null,
              expiryDate: expiryDate.trim() || null,
              qtyBase: accepted,
            },
          ]
        : undefined;

      await recordReceiptLine(selected.id, {
        productId: matchedProduct.productId,
        countedUomCode: matchedProduct.uomCode,
        countedQty: accepted + damaged,
        acceptedQty: accepted,
        damagedQty: damaged,
        rejectedQty: 0,
        expectedReceiptVersion: selected.version,
        idempotencyKey: createIdempotencyKey('scan-rcv'),
        ...(trackingEntries ? { tracking: trackingEntries } : {}),
      });

      const refreshed = await getReceiptDetail(selected.id);
      setSelected(refreshed);
      setMatchedProduct(null);
      setScanFeedback({
        tone: 'success',
        message: `Recorded ${accepted} ${matchedProduct.uomCode} for ${matchedProduct.skuCode}.`,
      });
    } catch (err: unknown) {
      setScanFeedback({
        tone: 'danger',
        message: err instanceof Error ? err.message : 'Failed to record receipt line.',
      });
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <ScanShell
      title={selected ? selected.grnNumber : 'Receiving Scan'}
      subtitle="WH-04 Inbound Receiving"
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
                setMatchedProduct(null);
                setScanFeedback(null);
              }}
            >
              Switch GRN
            </Button>
            {matchedProduct ? (
              <Button
                variant="primary"
                className="scan-touch-btn"
                loading={submitting}
                onClick={() => void handleConfirmLine()}
              >
                Confirm Line
              </Button>
            ) : null}
          </>
        ) : undefined
      }
    >
      {error ? <Alert tone="danger">{error}</Alert> : null}

      {loading ? (
        <LoadingState message="Loading receiving sessions..." />
      ) : !selected ? (
        receipts.length === 0 ? (
          <EmptyState
            title="No active receiving sessions"
            description="No in-progress GRNs found for your warehouse scope."
          />
        ) : (
          <div className="scan-hub-grid">
            {receipts.map((r) => (
              <div key={r.id} className="scan-task-card">
                <div className="scan-kv-row">
                  <strong>{r.grnNumber}</strong>
                  <StatusBadge tone="info">{r.isBlindReceiving ? 'Blind' : r.status}</StatusBadge>
                </div>
                <div className="scan-kv-row">
                  <span className="scan-kv-label">Lines</span>
                  <span className="scan-kv-value">{r.status}</span>
                </div>
                <Button
                  variant="primary"
                  className="scan-touch-btn"
                  onClick={() => void openReceipt(r.id)}
                >
                  Open Receiving Scan
                </Button>
              </div>
            ))}
          </div>
        )
      ) : (
        <>
          <div className="scan-task-card">
            <div className="scan-kv-row">
              <span className="scan-kv-label">GRN</span>
              <span className="scan-kv-value">{selected.grnNumber}</span>
            </div>
            <div className="scan-kv-row">
              <span className="scan-kv-label">Mode</span>
              <span className="scan-kv-value">
                {selected.isBlindReceiving && !canSeeExpectedQty
                  ? 'Blind Count'
                  : 'Standard Count'}
              </span>
            </div>
            <div className="scan-kv-row">
              <span className="scan-kv-label">Recorded Lines</span>
              <span className="scan-kv-value">{selected.lines.length}</span>
            </div>
          </div>

          <ScanInputBar
            id="rcv-barcode-scan"
            label="Scan Product Barcode"
            placeholder="Scan EAN / UPC / Code128..."
            busy={submitting}
            feedback={scanFeedback}
            onScan={handleBarcodeScan}
          />

          {unknownBarcode && selected ? (
            <UnknownBarcodeOnboardCard
              scannedBarcode={unknownBarcode}
              lockedClientId={selected.clientId}
              onCancel={() => setUnknownBarcode(null)}
              onOnboarded={(match) => {
                setUnknownBarcode(null);
                setMatchedProduct(match);
                setAcceptedQty('1');
                setDamagedQty('0');
                setScanFeedback({
                  tone: 'success',
                  message: `Onboarded & matched ${match.skuCode} — ${match.productName} (${match.uomCode})`,
                });
              }}
            />
          ) : null}

          {matchedProduct ? (
            <div className="scan-task-card">
              <div className="scan-kv-row">
                <strong>{matchedProduct.skuCode}</strong>
                <StatusBadge tone="success">{matchedProduct.uomCode}</StatusBadge>
              </div>
              <div style={{ fontSize: 'var(--text-sm)', color: 'var(--color-text-secondary)' }}>
                {matchedProduct.productName}
              </div>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px', margin: '6px 0', fontSize: 'var(--text-xs)' }}>
                <StatusBadge tone="neutral">{matchedProduct.clientCode}</StatusBadge>
                <StatusBadge tone="info">{matchedProduct.barcodeType}</StatusBadge>
                <StatusBadge tone="neutral">{`1 ${matchedProduct.uomCode} = ${matchedProduct.baseQuantityMultiplier} ${matchedProduct.baseUom}`}</StatusBadge>
              </div>

              <FormField id="rcv-accepted-qty" label={`Accepted Qty (${matchedProduct.uomCode})`} required>
                <Input
                  id="rcv-accepted-qty"
                  type="number"
                  min={0}
                  step="any"
                  value={acceptedQty}
                  onChange={(e) => setAcceptedQty(e.target.value)}
                  style={{ minHeight: 48 }}
                />
              </FormField>

              <FormField id="rcv-damaged-qty" label="Damaged Qty">
                <Input
                  id="rcv-damaged-qty"
                  type="number"
                  min={0}
                  step="any"
                  value={damagedQty}
                  onChange={(e) => setDamagedQty(e.target.value)}
                  style={{ minHeight: 48 }}
                />
              </FormField>

              <FormField id="rcv-batch" label="Batch / Lot (if tracked)">
                <Input
                  id="rcv-batch"
                  value={batchNumber}
                  onChange={(e) => setBatchNumber(e.target.value)}
                  style={{ minHeight: 48 }}
                />
              </FormField>

              <FormField id="rcv-serial" label="Serial Number (if tracked)">
                <Input
                  id="rcv-serial"
                  value={serialNumber}
                  onChange={(e) => setSerialNumber(e.target.value)}
                  style={{ minHeight: 48 }}
                />
              </FormField>

              <FormField id="rcv-expiry" label="Expiry Date (if tracked)">
                <Input
                  id="rcv-expiry"
                  type="date"
                  value={expiryDate}
                  onChange={(e) => setExpiryDate(e.target.value)}
                  style={{ minHeight: 48 }}
                />
              </FormField>
            </div>
          ) : null}
        </>
      )}
    </ScanShell>
  );
}
