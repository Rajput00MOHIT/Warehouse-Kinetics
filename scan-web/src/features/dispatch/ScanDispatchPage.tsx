import { useCallback, useEffect, useState } from 'react';
import { Alert, Button, EmptyState, LoadingState, StatusBadge } from '@ops/ui';
import { ScanInputBar, type ScanFeedback } from '../../components/ScanInputBar.js';
import { ScanShell } from '../../layouts/ScanShell.js';
import {
  confirmDispatch,
  getShipmentDetail,
  listShipments,
  startLoadingShipment,
  verifyShipmentLpn,
  type ScanShipmentSummary,
} from '../../services/scanApi.js';
import { createIdempotencyKey } from '../../utils/scanParsers.js';

export function ScanDispatchPage() {
  const [shipments, setShipments] = useState<ScanShipmentSummary[]>([]);
  const [selected, setSelected] = useState<ScanShipmentSummary | null>(null);
  const [verifiedLpns, setVerifiedLpns] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<ScanFeedback | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const loadShipments = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await listShipments();
      setShipments(res.items.filter((s) => s.status !== 'dispatched' && s.status !== 'cancelled'));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load shipments.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadShipments();
  }, [loadShipments]);

  const openShipment = async (id: string) => {
    setLoading(true);
    setError(null);
    setVerifiedLpns([]);
    setFeedback(null);
    try {
      const detail = await getShipmentDetail(id);
      setSelected(detail);
      setVerifiedLpns(
        (detail.packages ?? [])
          .filter((p) => p.loadingStatus === 'verified' || p.loadingStatus === 'loaded')
          .map((p) => p.lpnCode),
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load shipment.');
    } finally {
      setLoading(false);
    }
  };

  const handleScanLpn = async (raw: string) => {
    const code = raw.trim();
    if (!code || !selected) return;

    const packages = selected.packages ?? [];
    const matchedPkg = packages.find(
      (p) => p.lpnCode.toLowerCase() === code.toLowerCase(),
    );

    if (!matchedPkg) {
      setFeedback({
        tone: 'danger',
        message: `LPN ${code} is not assigned to shipment ${selected.shipmentNumber}.`,
      });
      return;
    }

    if (
      matchedPkg.loadingStatus === 'verified' ||
      matchedPkg.loadingStatus === 'loaded' ||
      verifiedLpns.includes(matchedPkg.lpnCode)
    ) {
      setFeedback({ tone: 'info', message: `LPN ${matchedPkg.lpnCode} already verified.` });
      return;
    }

    setSubmitting(true);
    setError(null);
    try {
      let current = selected;
      if (current.status === 'staged') {
        current = await startLoadingShipment(current.id, { version: current.version });
      }
      const updated = await verifyShipmentLpn(current.id, {
        packageId: matchedPkg.packageId,
        lpnCode: matchedPkg.lpnCode,
        version: current.version,
      });
      setSelected(updated);
      setVerifiedLpns(
        (updated.packages ?? [])
          .filter((p) => p.loadingStatus === 'verified' || p.loadingStatus === 'loaded')
          .map((p) => p.lpnCode),
      );
      setFeedback({ tone: 'success', message: `Server verified LPN ${matchedPkg.lpnCode} for loading.` });
    } catch (err) {
      setFeedback({
        tone: 'danger',
        message: err instanceof Error ? err.message : `LPN ${code} verification failed.`,
      });
    } finally {
      setSubmitting(false);
    }
  };

  const handleConfirmDispatch = async () => {
    if (!selected) return;
    setSubmitting(true);
    try {
      const updated = await confirmDispatch(selected.id, {
        version: selected.version,
        idempotencyKey: createIdempotencyKey('scan-disp'),
      });
      setSelected(updated);
      setFeedback({ tone: 'success', message: `Shipment ${updated.shipmentNumber} dispatched.` });
      await loadShipments();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Dispatch confirmation failed.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <ScanShell
      title={selected ? selected.shipmentNumber : 'Dispatch Loading'}
      subtitle={selected ? `Status: ${selected.status}` : 'Scan LPNs and confirm trailer dispatch'}
      showBack
      {...(selected ? {} : { backTo: '/' })}
      {...(selected && selected.status !== 'dispatched'
        ? {
            footer: (
              <div className="flex gap-2">
                <Button variant="secondary" onClick={() => setSelected(null)}>
                  Back
                </Button>
                <Button
                  variant="primary"
                  className="scan-touch-btn"
                  loading={submitting}
                  onClick={() => void handleConfirmDispatch()}
                >
                  Confirm Dispatch
                </Button>
              </div>
            ),
          }
        : {})}
    >
      {error ? <Alert tone="danger">{error}</Alert> : null}

      {loading ? (
        <LoadingState message="Loading shipments..." />
      ) : !selected ? (
        shipments.length === 0 ? (
          <EmptyState title="No pending shipments" description="All shipments are dispatched or none are staged." />
        ) : (
          <div className="scan-hub-grid">
            {shipments.map((s) => (
              <div key={s.id} className="scan-task-card">
                <div className="scan-kv-row">
                  <strong>{s.shipmentNumber}</strong>
                  <StatusBadge tone="info">{s.status}</StatusBadge>
                </div>
                <div className="scan-kv-row">
                  <span className="scan-kv-label">Carrier</span>
                  <span className="scan-kv-value">{s.carrierName ?? '-'}</span>
                </div>
                <Button variant="primary" className="scan-touch-btn" onClick={() => void openShipment(s.id)}>
                  Open Shipment
                </Button>
              </div>
            ))}
          </div>
        )
      ) : (
        <div className="space-y-3">
          <ScanInputBar
            id="dispatch-lpn-scan"
            label="Scan Carton / Pallet LPN"
            placeholder="Scan LPN barcode..."
            busy={submitting}
            feedback={feedback}
            onScan={handleScanLpn}
          />
          <div className="scan-task-card">
            <div className="scan-kv-row">
              <span className="scan-kv-label">Verified LPNs</span>
              <span className="scan-kv-value">{verifiedLpns.length}</span>
            </div>
            {verifiedLpns.map((lpn) => (
              <div key={lpn} className="font-mono text-sm">
                ✓ {lpn}
              </div>
            ))}
          </div>
        </div>
      )}
    </ScanShell>
  );
}
