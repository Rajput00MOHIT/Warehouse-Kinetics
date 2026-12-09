import { useCallback, useEffect, useState, type FormEvent } from 'react';
import {
  CARRIER_EXECUTE_ROLES,
  CARRIER_MANAGE_ROLES,
  type CarrierAccount,
  type CarrierBooking,
  type CarrierRateQuote,
  type CarrierTrackingEvent,
  type CarrierTrackingStatus,
  type ShipmentStatus,
} from '@ops/contracts';
import {
  Alert,
  Button,
  Drawer,
  EmptyState,
  FormField,
  Input,
  LoadingState,
  Select,
  StatusBadge,
  useToast,
} from '@ops/ui';
import { useAuth } from '../../app/AuthContext.js';
import { ApiClientError } from '../../services/apiClient.js';
import {
  bookCarrierShipment,
  cancelCarrierBooking,
  getCarrierBookingLabel,
  getCarrierRateQuotes,
  getShipmentCarrierBooking,
  listCarrierAccounts,
  rateShopCarrierShipment,
  syncCarrierBookingTracking,
  type CarrierLabelResponse,
} from '../../services/carrierClient.js';

const TRACKING_TONE: Record<
  CarrierTrackingStatus,
  'neutral' | 'info' | 'warning' | 'success' | 'danger'
> = {
  shipment_created: 'neutral',
  picked_up: 'info',
  in_transit: 'info',
  arrived_at_facility: 'info',
  out_for_delivery: 'info',
  delivered: 'success',
  delivery_attempted: 'warning',
  delivery_exception: 'danger',
  returned_to_origin: 'danger',
  cancelled: 'neutral',
};

function createIdempotencyKey(shipmentId: string): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `book-${shipmentId.slice(0, 8)}-${crypto.randomUUID()}`;
  }
  return `book-${shipmentId.slice(0, 8)}-${Date.now()}`;
}

export interface CarrierBookingPanelProps {
  shipmentId: string;
  shipmentStatus: ShipmentStatus;
  onShipmentUpdated: () => Promise<void> | void;
}

export function CarrierBookingPanel({
  shipmentId,
  shipmentStatus,
  onShipmentUpdated,
}: CarrierBookingPanelProps) {
  const { user } = useAuth();
  const { pushToast } = useToast();
  const userRoles = user?.roles ?? [];
  const canExecute = CARRIER_EXECUTE_ROLES.some((r) => userRoles.includes(r));
  const canManage = CARRIER_MANAGE_ROLES.some((r) => userRoles.includes(r));

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [booking, setBooking] = useState<CarrierBooking | null>(null);
  const [events, setEvents] = useState<CarrierTrackingEvent[]>([]);
  const [accounts, setAccounts] = useState<CarrierAccount[]>([]);

  const [bookOpen, setBookOpen] = useState(false);
  const [selectedAccountId, setSelectedAccountId] = useState('');
  const [weightKg, setWeightKg] = useState('1.5');
  const [quotes, setQuotes] = useState<CarrierRateQuote[]>([]);
  const [quotesLoading, setQuotesLoading] = useState(false);
  const [selectedServiceCode, setSelectedServiceCode] = useState('');
  const [bookPending, setBookPending] = useState(false);
  const [bookError, setBookError] = useState<string | null>(null);

  const [labelOpen, setLabelOpen] = useState(false);
  const [labelLoading, setLabelLoading] = useState(false);
  const [labelData, setLabelData] = useState<CarrierLabelResponse | null>(null);
  const [labelError, setLabelError] = useState<string | null>(null);

  const [syncPending, setSyncPending] = useState(false);
  const [cancelPending, setCancelPending] = useState(false);

  const loadCarrierDetail = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [detail, acctList] = await Promise.all([
        getShipmentCarrierBooking(shipmentId),
        listCarrierAccounts(),
      ]);
      const safeBooking =
        detail && typeof detail === 'object' && 'id' in detail && detail.providerCode
          ? detail
          : null;
      const safeAccounts = Array.isArray(acctList) ? acctList : [];
      setBooking(safeBooking);
      setEvents(Array.isArray(safeBooking?.events) ? safeBooking.events : []);
      setAccounts(safeAccounts);
      const firstActive = safeAccounts.find((a) => a.isActive);
      if (firstActive && !selectedAccountId) {
        setSelectedAccountId(firstActive.id);
      }
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Failed to load carrier integration');
    } finally {
      setLoading(false);
    }
  }, [shipmentId, selectedAccountId]);

  useEffect(() => {
    void loadCarrierDetail();
  }, [loadCarrierDetail]);

  const handleFetchQuotes = async (acctId: string, wt: string) => {
    if (!acctId) return;
    setQuotesLoading(true);
    setBookError(null);
    try {
      const parsedWeight = Number(wt);
      const list = await getCarrierRateQuotes(
        shipmentId,
        acctId,
        Number.isFinite(parsedWeight) && parsedWeight > 0 ? parsedWeight : 1.5,
      );
      setQuotes(list);
      if (list[0] && !list.some((q) => q.serviceCode === selectedServiceCode)) {
        setSelectedServiceCode(list[0].serviceCode);
      }
    } catch (err) {
      setBookError(err instanceof ApiClientError ? err.message : 'Failed to fetch rate quotes');
    } finally {
      setQuotesLoading(false);
    }
  };

  const openBookDrawer = () => {
    const activeAccounts = (Array.isArray(accounts) ? accounts : []).filter((a) => a.isActive);
    const defaultAcct = activeAccounts[0]?.id ?? '';
    setSelectedAccountId(defaultAcct);
    setSelectedServiceCode(activeAccounts[0]?.defaultServiceCode ?? '');
    setQuotes([]);
    setBookError(null);
    setBookOpen(true);
    if (defaultAcct) {
      void handleFetchQuotes(defaultAcct, weightKg);
    }
  };

  const handleBookSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!selectedAccountId || !selectedServiceCode) {
      setBookError('Select a carrier account and service option.');
      return;
    }
    setBookPending(true);
    setBookError(null);
    try {
      const parsedWeight = Number(weightKg);
      await bookCarrierShipment(shipmentId, {
        carrierAccountId: selectedAccountId,
        serviceCode: selectedServiceCode,
        idempotencyKey: createIdempotencyKey(shipmentId),
        ...(Number.isFinite(parsedWeight) && parsedWeight > 0
          ? { packageWeightKg: parsedWeight }
          : {}),
      });
      pushToast({ tone: 'success', title: 'Carrier shipment booked' });
      setBookOpen(false);
      await loadCarrierDetail();
      await onShipmentUpdated();
    } catch (err) {
      setBookError(err instanceof ApiClientError ? err.message : 'Carrier booking failed');
    } finally {
      setBookPending(false);
    }
  };

  const handleOpenLabel = async () => {
    if (!booking) return;
    setLabelOpen(true);
    setLabelLoading(true);
    setLabelError(null);
    setLabelData(null);
    try {
      const res = await getCarrierBookingLabel(booking.id);
      setLabelData(res);
    } catch (err) {
      setLabelError(err instanceof ApiClientError ? err.message : 'Failed to fetch shipping label');
    } finally {
      setLabelLoading(false);
    }
  };

  const handleDownloadSvg = () => {
    if (!labelData || labelData.format !== 'svg') return;
    const blob = new Blob([labelData.payload], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `label-${labelData.awb ?? booking?.id ?? 'carrier'}.svg`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleSyncTracking = async () => {
    if (!booking) return;
    setSyncPending(true);
    try {
      const updated = await syncCarrierBookingTracking(booking.id);
      pushToast({
        tone: 'success',
        title: `Tracking synced (${updated.carrierTrackingStatus.replace(/_/g, ' ')})`,
      });
      await loadCarrierDetail();
    } catch (err) {
      pushToast({
        tone: 'danger',
        title: err instanceof ApiClientError ? err.message : 'Failed to sync tracking',
      });
    } finally {
      setSyncPending(false);
    }
  };

  const handleCancelBooking = async () => {
    if (!booking) return;
    setCancelPending(true);
    try {
      await cancelCarrierBooking(booking.id);
      pushToast({ tone: 'success', title: 'Carrier booking cancelled' });
      await loadCarrierDetail();
      await onShipmentUpdated();
    } catch (err) {
      pushToast({
        tone: 'danger',
        title: err instanceof ApiClientError ? err.message : 'Failed to cancel booking',
      });
    } finally {
      setCancelPending(false);
    }
  };

  const activeAccounts = (Array.isArray(accounts) ? accounts : []).filter((a) => a.isActive);
  const canBook =
    canExecute &&
    shipmentStatus !== 'cancelled' &&
    (!booking || booking.bookingStatus === 'cancelled' || booking.bookingStatus === 'failed');

  return (
    <section className="space-y-3 rounded-lg border border-slate-200 bg-white p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-lg font-semibold text-slate-900">
            Carrier Integration &amp; Live Tracking
          </h2>
          <p className="text-xs text-slate-500">
            Book external carrier AWB, generate shipping labels, and sync delivery milestones without altering physical warehouse dispatch controls.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {canBook && (
            <Button
              size="sm"
              variant="primary"
              disabled={activeAccounts.length === 0}
              onClick={openBookDrawer}
            >
              Book Carrier Shipment
            </Button>
          )}
          {booking && booking.bookingStatus !== 'cancelled' && (
            <>
              <Button size="sm" variant="secondary" onClick={() => void handleOpenLabel()}>
                Shipping Label
              </Button>
              {canExecute && (
                <Button
                  size="sm"
                  variant="secondary"
                  disabled={syncPending}
                  onClick={() => void handleSyncTracking()}
                >
                  {syncPending ? 'Syncing...' : 'Sync Tracking'}
                </Button>
              )}
              {canManage && shipmentStatus !== 'dispatched' && (
                <Button
                  size="sm"
                  variant="danger"
                  disabled={cancelPending}
                  onClick={() => void handleCancelBooking()}
                >
                  {cancelPending ? 'Cancelling...' : 'Cancel Booking'}
                </Button>
              )}
            </>
          )}
        </div>
      </div>

      {loading ? (
        <LoadingState message="Loading carrier booking status..." />
      ) : error ? (
        <Alert tone="danger" title="Carrier Integration Error">
          {error}
        </Alert>
      ) : !booking ? (
        <EmptyState
          title="No carrier booking yet"
          description={
            activeAccounts.length === 0
              ? 'No active carrier account is configured for this warehouse. Configure one under Dispatch -> Carrier & Tracking.'
              : 'Click "Book Carrier Shipment" to quote rates, book an AWB, and generate a carrier shipping label.'
          }
        />
      ) : (
        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-3 rounded border border-slate-200 bg-slate-50 p-3 text-sm md:grid-cols-5">
            <div>
              <div className="text-xs text-slate-500">Provider / Service</div>
              <div className="mt-1 font-medium">
                {booking.providerCode.toUpperCase()} • {booking.serviceCode}
              </div>
              <div className="text-xs text-slate-500">Mode: {booking.executionMode}</div>
            </div>
            <div>
              <div className="text-xs text-slate-500">AWB Tracking Number</div>
              <div className="mt-1 font-mono font-medium">
                {booking.awbTrackingNumber ?? '—'}
              </div>
              <div className="text-xs text-slate-500">Ref: {booking.carrierShipmentRef ?? '—'}</div>
            </div>
            <div>
              <div className="text-xs text-slate-500">Booking Status</div>
              <div className="mt-1">
                <StatusBadge
                  tone={
                    booking.bookingStatus === 'label_ready' || booking.bookingStatus === 'booked'
                      ? 'success'
                      : booking.bookingStatus === 'failed'
                        ? 'danger'
                        : 'neutral'
                  }
                >
                  {booking.bookingStatus.replace(/_/g, ' ')}
                </StatusBadge>
              </div>
            </div>
            <div>
              <div className="text-xs text-slate-500">Carrier Tracking</div>
              <div className="mt-1">
                <StatusBadge tone={TRACKING_TONE[booking.carrierTrackingStatus]}>
                  {booking.carrierTrackingStatus.replace(/_/g, ' ')}
                </StatusBadge>
              </div>
            </div>
            <div>
              <div className="text-xs text-slate-500">Quoted Rate</div>
              <div className="mt-1 font-medium">
                {booking.quotedRate !== null
                  ? `${booking.currency} ${booking.quotedRate.toFixed(2)}`
                  : '—'}
              </div>
              <div className="text-xs text-slate-500">
                Synced: {booking.lastSyncedAt ? new Date(booking.lastSyncedAt).toLocaleString() : '—'}
              </div>
            </div>
          </div>

          <div>
            <h3 className="mb-2 text-sm font-semibold text-slate-800">
              Tracking Event Timeline ({events.length})
            </h3>
            {events.length === 0 ? (
              <p className="text-sm text-slate-500">No tracking events recorded yet.</p>
            ) : (
              <ol className="space-y-2 border-l-2 border-slate-200 pl-4">
                {events.map((ev) => (
                  <li key={ev.id} className="text-sm">
                    <div className="flex flex-wrap items-center gap-2">
                      <StatusBadge tone={TRACKING_TONE[ev.canonicalStatus]}>
                        {ev.canonicalStatus.replace(/_/g, ' ')}
                      </StatusBadge>
                      <span className="font-medium text-slate-900">{ev.rawStatus}</span>
                      <span className="text-xs text-slate-500">
                        ({ev.source}) • {new Date(ev.eventTimestamp).toLocaleString()}
                      </span>
                    </div>
                    {(ev.locationText || ev.description) && (
                      <div className="mt-0.5 text-xs text-slate-600">
                        {[ev.locationText, ev.description].filter(Boolean).join(' — ')}
                      </div>
                    )}
                  </li>
                ))}
              </ol>
            )}
          </div>
        </div>
      )}

      {/* Book Carrier Shipment Drawer */}
      <Drawer
        open={bookOpen}
        onClose={() => setBookOpen(false)}
        title="Book Carrier Shipment"
      >
        <form className="space-y-4" onSubmit={(e) => void handleBookSubmit(e)}>
          {bookError && (
            <Alert tone="danger" title="Booking Error">
              {bookError}
            </Alert>
          )}
          <FormField id="carrier-book-account" label="Carrier Account" required>
            <Select
              value={selectedAccountId}
              onChange={(e) => {
                setSelectedAccountId(e.target.value);
                void handleFetchQuotes(e.target.value, weightKg);
              }}
              options={activeAccounts.map((a) => ({
                value: a.id,
                label: `${a.accountName} (${a.providerCode.toUpperCase()} • ${a.environment})`,
              }))}
            />
          </FormField>
          <div className="flex items-end gap-2">
            <div className="flex-1">
              <FormField id="carrier-book-weight" label="Package Weight (kg)">
                <Input
                  type="number"
                  step="0.1"
                  min="0.1"
                  value={weightKg}
                  onChange={(e) => setWeightKg(e.target.value)}
                />
              </FormField>
            </div>
            <Button
              type="button"
              variant="secondary"
              disabled={quotesLoading || !selectedAccountId}
              onClick={() => void handleFetchQuotes(selectedAccountId, weightKg)}
            >
              {quotesLoading ? 'Quoting...' : 'Refresh Quotes'}
            </Button>
            <Button
              type="button"
              variant="secondary"
              disabled={quotesLoading || activeAccounts.length === 0}
              onClick={async () => {
                try {
                  const parsedWt = Number(weightKg);
                  const ranked = await rateShopCarrierShipment(
                    shipmentId,
                    Number.isFinite(parsedWt) && parsedWt > 0 ? parsedWt : 1.5,
                  );
                  if (ranked[0]) {
                    setSelectedAccountId(ranked[0].carrierAccountId);
                    setSelectedServiceCode(ranked[0].serviceCode);
                    setQuotes(ranked);
                    pushToast({
                      tone: 'success',
                      title: 'Best Rate Selected',
                      description: `${ranked[0].accountLabel} · ${ranked[0].serviceName} (${ranked[0].currency} ${ranked[0].quotedRate.toFixed(2)})`,
                    });
                  } else {
                    pushToast({ tone: 'info', title: 'No carrier quotes returned' });
                  }
                } catch (err) {
                  pushToast({
                    tone: 'danger',
                    title: 'Rate-Shop Failed',
                    description: err instanceof ApiClientError ? err.message : 'Unable to rate-shop',
                  });
                }
              }}
            >
              Best Rate
            </Button>
          </div>

          <FormField id="carrier-book-service" label="Service / Rate Option" required>
            {quotes.length > 0 ? (
              <Select
                value={selectedServiceCode}
                onChange={(e) => setSelectedServiceCode(e.target.value)}
                options={quotes.map((q) => ({
                  value: q.serviceCode,
                  label: `${q.serviceName} — ${q.currency} ${q.quotedRate.toFixed(2)} (${q.estimatedDays}d, ${q.mode})`,
                }))}
              />
            ) : (
              <Input
                value={selectedServiceCode}
                onChange={(e) => setSelectedServiceCode(e.target.value)}
                placeholder="e.g. surface_std"
                required
              />
            )}
          </FormField>

          <div className="flex justify-end gap-2">
            <Button type="button" variant="secondary" onClick={() => setBookOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" disabled={bookPending}>
              {bookPending ? 'Booking...' : 'Confirm Carrier Booking'}
            </Button>
          </div>
        </form>
      </Drawer>

      {/* Shipping Label Preview Drawer */}
      <Drawer
        open={labelOpen}
        onClose={() => setLabelOpen(false)}
        title={`Carrier Label ${labelData?.awb ?? ''}`}
      >
        {labelLoading ? (
          <LoadingState message="Fetching shipping label..." />
        ) : labelError ? (
          <Alert tone="danger" title="Label Error">
            {labelError}
          </Alert>
        ) : labelData ? (
          <div className="space-y-4">
            <div className="text-xs text-slate-500">
              Format: {labelData.format.toUpperCase()} • AWB: {labelData.awb ?? '—'}
            </div>
            {labelData.format === 'svg' ? (
              <div className="overflow-auto rounded border border-slate-200 bg-white p-2">
                <img
                  src={`data:image/svg+xml;utf8,${encodeURIComponent(labelData.payload)}`}
                  alt={`Shipping label ${labelData.awb ?? ''}`}
                  style={{ maxWidth: '100%', height: 'auto', display: 'block' }}
                />
              </div>
            ) : (
              <a
                href={labelData.payload}
                target="_blank"
                rel="noreferrer"
                className="text-sm font-medium text-blue-600 underline"
              >
                Open Carrier PDF Label
              </a>
            )}
            <div className="flex justify-end gap-2">
              {labelData.format === 'svg' && (
                <Button variant="primary" onClick={handleDownloadSvg}>
                  Download SVG Label
                </Button>
              )}
              <Button variant="secondary" onClick={() => setLabelOpen(false)}>
                Close
              </Button>
            </div>
          </div>
        ) : null}
      </Drawer>
    </section>
  );
}
