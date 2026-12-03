import { useCallback, useEffect, useState } from 'react';
import { CheckCircle2 } from 'lucide-react';
import type { CycleCountLine, CycleCountSession, CycleCountSessionDetail, Location } from '@ops/contracts';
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
  getCycleCountSessionDetail,
  listCycleCountSessions,
  lookupProductBarcode,
  startCycleCountSession,
  submitCycleCountLine,
} from '../../services/scanApi.js';
import { resolveWarehouseLocationScan } from '../../utils/scanParsers.js';

export function ScanCycleCountPage() {
  const [sessions, setSessions] = useState<CycleCountSession[]>([]);
  const [selectedSession, setSelectedSession] = useState<CycleCountSessionDetail | null>(null);
  const [selectedLine, setSelectedLine] = useState<CycleCountLine | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [scannedLoc, setScannedLoc] = useState<Location | null>(null);
  const [scannedProductVerified, setScannedProductVerified] = useState(false);
  const [countedQty, setCountedQty] = useState('');
  const [sessionSearch, setSessionSearch] = useState('');
  const [scanFeedback, setScanFeedback] = useState<ScanFeedback | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const loadSessions = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await listCycleCountSessions();
      setSessions(
        res.items.filter((s) => s.status === 'in_progress' || s.status === 'draft'),
      );
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Unable to load cycle count sessions.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadSessions();
  }, [loadSessions]);

  async function openSession(sessionId: string) {
    setLoading(true);
    setError(null);
    setSelectedLine(null);
    setScannedLoc(null);
    setScannedProductVerified(false);
    setCountedQty('');
    setScanFeedback(null);
    try {
      const detail = await getCycleCountSessionDetail(sessionId);
      setSelectedSession(detail);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Unable to load cycle count session.');
    } finally {
      setLoading(false);
    }
  }

  async function handleStartSession() {
    if (!selectedSession) return;
    setSubmitting(true);
    setScanFeedback(null);
    try {
      const updated = await startCycleCountSession(selectedSession.id, selectedSession.version);
      setSelectedSession((prev) => (prev ? { ...prev, status: updated.status, version: updated.version } : null));
      setScanFeedback({
        tone: 'info',
        message: 'Cycle count session started. Select a location/line to begin counting.',
      });
    } catch (err: unknown) {
      setScanFeedback({
        tone: 'danger',
        message: err instanceof Error ? err.message : 'Unable to start cycle count session.',
      });
    } finally {
      setSubmitting(false);
    }
  }

  function selectLineToCount(line: CycleCountLine) {
    setSelectedLine(line);
    setScannedLoc(null);
    setScannedProductVerified(false);
    setCountedQty('');
    setScanFeedback(null);
  }

  async function handleScanLocation(rawScan: string) {
    if (!selectedSession || !selectedLine) return;
    setScanFeedback(null);
    try {
      const loc = await resolveWarehouseLocationScan(selectedSession.warehouseId, rawScan);
      if (loc.id !== selectedLine.locationId) {
        setScanFeedback({
          tone: 'danger',
          message: `Location mismatch. Scanned "${loc.locationCode}". Please go to the assigned location for this count.`,
        });
        return;
      }
      setScannedLoc(loc);
      setScanFeedback({
        tone: 'success',
        message: `Location verified: ${loc.locationCode}. Now scan the product barcode.`,
      });
    } catch (err: unknown) {
      setScanFeedback({
        tone: 'danger',
        message: err instanceof Error ? err.message : 'Location validation failed.',
      });
    }
  }

  async function handleScanProduct(rawScan: string) {
    if (!selectedSession || !selectedLine) return;
    setScanFeedback(null);

    try {
      const res = await lookupProductBarcode({ barcode: rawScan, clientId: selectedLine.clientId });
      if (res.resolution === 'not_found' || !res.matches || res.matches.length === 0) {
        setScanFeedback({
          tone: 'danger',
          message: `Barcode "${rawScan}" not found in catalog.`,
        });
        return;
      }

      const match = res.matches.find((m) => m.productId === selectedLine.productId);
      if (!match) {
        const firstMatch = res.matches[0];
        setScanFeedback({
          tone: 'danger',
          message: `Scanned barcode belongs to "${firstMatch?.skuCode ?? 'unknown'}", but line requires product for this count.`,
        });
        return;
      }

      setScannedProductVerified(true);
      setScanFeedback({
        tone: 'success',
        message: `Product verified: ${match.skuCode}. Enter the physically counted quantity.`,
      });
    } catch (err: unknown) {
      setScanFeedback({
        tone: 'danger',
        message: err instanceof Error ? err.message : 'Product barcode lookup failed.',
      });
    }
  }

  async function handleSubmitCount() {
    if (!selectedSession || !selectedLine || !scannedLoc) return;
    const qty = Number(countedQty);
    if (isNaN(qty) || qty < 0) {
      setScanFeedback({
        tone: 'danger',
        message: 'Enter a valid count quantity (zero or greater).',
      });
      return;
    }

    setSubmitting(true);
    setScanFeedback(null);
    try {
      await submitCycleCountLine(selectedSession.id, selectedLine.id, {
        countedQtyBase: qty,
      });

      // Refresh session lines
      const refreshed = await getCycleCountSessionDetail(selectedSession.id);
      setSelectedSession(refreshed);
      setSelectedLine(null);
      setScannedLoc(null);
      setScannedProductVerified(false);
      setCountedQty('');

      setScanFeedback({
        tone: 'success',
        message: `Count submitted successfully (${qty} units recorded).`,
      });
    } catch (err: unknown) {
      setScanFeedback({
        tone: 'danger',
        message: err instanceof Error ? err.message : 'Failed to submit cycle count.',
      });
    } finally {
      setSubmitting(false);
    }
  }

  const uncountedLines =
    selectedSession?.lines.filter(
      (l) => l.lineStatus === 'pending' || l.lineStatus === 'recount_requested',
    ) ?? [];
  const countedLinesCount =
    (selectedSession?.lines.length ?? 0) - uncountedLines.length;

  return (
    <ScanShell
      title={
        selectedSession
          ? `Count ${selectedSession.countNumber || selectedSession.id.slice(0, 8)}`
          : 'Cycle Count Scan'
      }
      subtitle="WH-06 Blind Cycle Counting"
      showBack
      backTo="/"
      footer={
        selectedSession ? (
          <>
            <Button
              variant="secondary"
              className="scan-touch-btn"
              onClick={() => {
                if (selectedLine) {
                  setSelectedLine(null);
                  setScannedLoc(null);
                  setScannedProductVerified(false);
                  setCountedQty('');
                  setScanFeedback(null);
                } else {
                  setSelectedSession(null);
                  setScanFeedback(null);
                  void loadSessions();
                }
              }}
            >
              {selectedLine ? 'Back to Lines' : 'Session List'}
            </Button>
            {selectedSession.status === 'draft' ? (
              <Button
                variant="primary"
                className="scan-touch-btn"
                loading={submitting}
                onClick={() => void handleStartSession()}
              >
                Start Session
              </Button>
            ) : selectedLine && scannedLoc && scannedProductVerified ? (
              <Button
                variant="primary"
                className="scan-touch-btn"
                loading={submitting}
                disabled={countedQty.trim() === ''}
                onClick={() => void handleSubmitCount()}
              >
                Submit Count
              </Button>
            ) : null}
          </>
        ) : null
      }
    >
      {loading ? (
        <LoadingState message="Loading cycle count sessions..." />
      ) : error ? (
        <Alert tone="danger">{error}</Alert>
      ) : !selectedSession ? (
        <>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
            <span style={{ fontWeight: 600, fontSize: 'var(--text-sm)' }}>
              Eligible Count Sessions ({sessions.length})
            </span>
            <Button variant="ghost" size="sm" onClick={() => void loadSessions()}>
              Refresh
            </Button>
          </div>

          <Alert tone="info">
            Blind counting mode is active. Expected quantities and variances are not displayed to counters.
          </Alert>

          <Input
            aria-label="Filter cycle count sessions"
            value={sessionSearch}
            onChange={(e) => setSessionSearch(e.target.value)}
            placeholder="Filter by session # or count type..."
          />

          {sessions.length === 0 ? (
            <EmptyState
              title="No active cycle count sessions"
              description="There are no draft or in-progress cycle count sessions assigned to your warehouse."
            />
          ) : (
            <div className="scan-hub-grid">
              {sessions
                .filter((s) => {
                  const q = sessionSearch.trim().toLowerCase();
                  if (!q) return true;
                  return (
                    (s.countNumber ?? '').toLowerCase().includes(q) ||
                    (s.status ?? '').toLowerCase().includes(q)
                  );
                })
                .map((session) => (
                <div key={session.id} className="scan-task-card">
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <span style={{ fontWeight: 700, fontSize: 'var(--text-md)' }}>
                      {session.countNumber || `Session ${session.id.slice(0, 8)}`}
                    </span>
                    <StatusBadge tone={session.status === 'completed' ? 'success' : 'info'}>
                      {session.status}
                    </StatusBadge>
                  </div>

                  <div className="scan-kv-row">
                    <span className="scan-kv-label">Scope</span>
                    <span className="scan-kv-value" style={{ textTransform: 'capitalize' }}>
                      {session.scopeType} Count
                    </span>
                  </div>

                  <div className="scan-kv-row">
                    <span className="scan-kv-label">Created</span>
                    <span className="scan-kv-value">
                      {new Date(session.createdAt).toLocaleDateString()}
                    </span>
                  </div>

                  <Button
                    variant="primary"
                    className="scan-touch-btn"
                    style={{ marginTop: 'var(--space-2)' }}
                    onClick={() => void openSession(session.id)}
                  >
                    Open Session
                  </Button>
                </div>
              ))}
            </div>
          )}
        </>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-3)' }}>
          <div className="scan-task-card">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <div>
                <div style={{ fontWeight: 700, fontSize: 'var(--text-lg)' }}>
                  {selectedSession.countNumber || `Session ${selectedSession.id.slice(0, 8)}`}
                </div>
                <div style={{ fontSize: 'var(--text-xs)', color: 'var(--color-text-secondary)' }}>
                  {selectedSession.scopeType.toUpperCase()} COUNT · BLIND VERIFICATION
                </div>
              </div>
              <StatusBadge tone={selectedSession.status === 'completed' ? 'success' : 'info'}>
                {selectedSession.status}
              </StatusBadge>
            </div>

            <div className="scan-kv-row">
              <span className="scan-kv-label">Progress</span>
              <span className="scan-kv-value">
                {countedLinesCount} / {selectedSession.lines.length} lines counted
              </span>
            </div>
          </div>

          {selectedSession.status === 'draft' ? (
            <Alert tone="info">
              This session is in draft. Click &ldquo;Start Session&rdquo; below to begin blind physical counts.
            </Alert>
          ) : !selectedLine ? (
            <>
              {scanFeedback ? <Alert tone={scanFeedback.tone}>{scanFeedback.message}</Alert> : null}

              {uncountedLines.length === 0 ? (
                <Alert tone="success" title="All Lines Counted">
                  All {selectedSession.lines.length} lines in this session have been submitted and are pending supervisory review.
                </Alert>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-2)' }}>
                  <span style={{ fontWeight: 600, fontSize: 'var(--text-sm)' }}>
                    Uncounted Lines ({uncountedLines.length})
                  </span>

                  {uncountedLines.map((line, idx) => (
                    <div
                      key={line.id}
                      className="scan-task-card"
                      style={{ cursor: 'pointer' }}
                      onClick={() => selectLineToCount(line)}
                    >
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                        <span style={{ fontWeight: 700, fontSize: 'var(--text-sm)' }}>
                          Line #{idx + 1}
                        </span>
                        <StatusBadge tone={line.lineStatus === 'counted' ? 'success' : 'info'}>
                          {line.lineStatus}
                        </StatusBadge>
                      </div>

                      <div className="scan-kv-row">
                        <span className="scan-kv-label">Location ID</span>
                        <span className="scan-kv-value" style={{ fontFamily: 'monospace' }}>
                          {line.locationId.slice(0, 8)}...
                        </span>
                      </div>

                      <div className="scan-kv-row">
                        <span className="scan-kv-label">Product ID</span>
                        <span className="scan-kv-value" style={{ fontFamily: 'monospace' }}>
                          {line.productId.slice(0, 8)}...
                        </span>
                      </div>

                      {line.batchNumber ? (
                        <div className="scan-kv-row">
                          <span className="scan-kv-label">Batch</span>
                          <span className="scan-kv-value">{line.batchNumber}</span>
                        </div>
                      ) : null}

                      <Button
                        variant="secondary"
                        size="sm"
                        style={{ marginTop: 'var(--space-1)' }}
                        onClick={(e) => {
                          e.stopPropagation();
                          selectLineToCount(line);
                        }}
                      >
                        Count Line
                      </Button>
                    </div>
                  ))}
                </div>
              )}
            </>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-3)' }}>
              <div className="scan-task-card">
                <span style={{ fontWeight: 600, fontSize: 'var(--text-sm)', color: 'var(--color-text-secondary)' }}>
                  Target Line Verification
                </span>
                <div className="scan-kv-row">
                  <span className="scan-kv-label">Location ID</span>
                  <span className="scan-kv-value" style={{ fontFamily: 'monospace' }}>
                    {selectedLine.locationId}
                  </span>
                </div>
                <div className="scan-kv-row">
                  <span className="scan-kv-label">Product ID</span>
                  <span className="scan-kv-value" style={{ fontFamily: 'monospace' }}>
                    {selectedLine.productId}
                  </span>
                </div>
                {selectedLine.batchNumber ? (
                  <div className="scan-kv-row">
                    <span className="scan-kv-label">Batch Number</span>
                    <span className="scan-kv-value">{selectedLine.batchNumber}</span>
                  </div>
                ) : null}
              </div>

              {/* Step 1: Scan Location */}
              {scannedLoc ? (
                <div className="scan-task-card" style={{ borderColor: 'var(--color-success)' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-2)' }}>
                    <CheckCircle2 size={18} style={{ color: 'var(--color-success)' }} />
                    <span style={{ fontWeight: 600 }}>1. Location Verified:</span>
                    <span style={{ fontFamily: 'monospace', fontWeight: 700 }}>
                      {scannedLoc.locationCode}
                    </span>
                  </div>
                </div>
              ) : (
                <ScanInputBar
                  id="scan-count-loc"
                  label="1. Scan Location Barcode / QR"
                  placeholder="Scan bin barcode or QR code..."
                  busy={submitting}
                  feedback={scanFeedback}
                  onScan={(val) => void handleScanLocation(val)}
                />
              )}

              {/* Step 2: Scan Product Barcode */}
              {scannedLoc && (
                scannedProductVerified ? (
                  <div className="scan-task-card" style={{ borderColor: 'var(--color-success)' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-2)' }}>
                      <CheckCircle2 size={18} style={{ color: 'var(--color-success)' }} />
                      <span style={{ fontWeight: 600 }}>2. Product Verified</span>
                    </div>
                  </div>
                ) : (
                  <ScanInputBar
                    id="scan-count-sku"
                    label="2. Scan Product Barcode"
                    placeholder="Scan product barcode..."
                    busy={submitting}
                    feedback={scanFeedback}
                    onScan={(val) => void handleScanProduct(val)}
                  />
                )
              )}

              {/* Step 3: Enter Physical Counted Quantity */}
              {scannedLoc && scannedProductVerified && (
                <div className="scan-task-card">
                  <FormField
                    id="scan-count-qty"
                    label="3. Enter Physically Counted Quantity"
                    required
                  >
                    <Input
                      id="scan-count-qty"
                      type="number"
                      min={0}
                      step={1}
                      placeholder="0"
                      value={countedQty}
                      onChange={(e) => setCountedQty(e.target.value)}
                      disabled={submitting}
                      style={{ minHeight: 48, fontSize: 'var(--text-lg)', fontWeight: 700 }}
                    />
                  </FormField>

                  {scanFeedback ? <Alert tone={scanFeedback.tone}>{scanFeedback.message}</Alert> : null}

                  <Button
                    variant="primary"
                    className="scan-touch-btn"
                    loading={submitting}
                    disabled={countedQty.trim() === ''}
                    onClick={() => void handleSubmitCount()}
                    style={{ marginTop: 'var(--space-2)' }}
                  >
                    Submit Count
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
