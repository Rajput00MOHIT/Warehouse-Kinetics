import { useCallback, useEffect, useState, type FormEvent } from 'react';
import {
  CARRIER_EXECUTE_ROLES,
  CARRIER_MANAGE_ROLES,
  type CarrierAccount,
  type ReverseArrivalStatus,
  type ReversePickupStatus,
  type ReverseShipment,
  type RmaStatus,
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
import { GatePassLookup } from '../../components/EntityLookups.js';
import { ApiClientError } from '../../services/apiClient.js';
import { listCarrierAccounts } from '../../services/carrierClient.js';
import {
  bookReversePickup,
  cancelReverseShipment,
  getReverseShipmentLabel,
  getRmaReverseShipment,
  linkReverseGatePass,
  rescheduleReversePickup,
  syncReverseShipmentTracking,
  type ReverseLabelResponse,
} from '../../services/reverseClient.js';

const PICKUP_TONE: Record<
  ReversePickupStatus,
  'neutral' | 'info' | 'warning' | 'success' | 'danger'
> = {
  pending: 'neutral',
  pickup_requested: 'info',
  pickup_scheduled: 'info',
  pickup_assigned: 'info',
  picked_up: 'info',
  in_transit: 'info',
  arrived_at_facility: 'info',
  out_for_delivery: 'info',
  delivered_to_warehouse: 'success',
  pickup_failed: 'danger',
  delivery_failed: 'danger',
  returned_to_origin: 'danger',
  cancelled: 'neutral',
};

const ARRIVAL_TONE: Record<
  ReverseArrivalStatus,
  'neutral' | 'info' | 'warning' | 'success' | 'danger'
> = {
  not_arrived: 'neutral',
  carrier_delivered: 'warning',
  gate_checked_in: 'info',
  receiving_started: 'info',
  received: 'success',
};

function makeKey(rmaId: string): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `rev-${rmaId.slice(0, 8)}-${crypto.randomUUID()}`;
  }
  return `rev-${rmaId.slice(0, 8)}-${Date.now()}`;
}

export interface ReverseShipmentPanelProps {
  rmaId: string;
  warehouseId: string;
  rmaStatus: RmaStatus;
  onRmaUpdated?: () => Promise<void> | void;
}

export function ReverseShipmentPanel({
  rmaId,
  warehouseId,
  rmaStatus,
  onRmaUpdated,
}: ReverseShipmentPanelProps) {
  const { user } = useAuth();
  const { pushToast } = useToast();
  const roles = user?.roles ?? [];
  const canExecute = CARRIER_EXECUTE_ROLES.some((r) => roles.includes(r));
  const canManage = CARRIER_MANAGE_ROLES.some((r) => roles.includes(r));

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [rev, setRev] = useState<ReverseShipment | null>(null);
  const [accounts, setAccounts] = useState<CarrierAccount[]>([]);

  const [bookOpen, setBookOpen] = useState(false);
  const [accountId, setAccountId] = useState('');
  const [serviceCode, setServiceCode] = useState('SR_SURFACE');
  const [contactName, setContactName] = useState('');
  const [contactPhone, setContactPhone] = useState('');
  const [address1, setAddress1] = useState('');
  const [city, setCity] = useState('');
  const [stateCode, setStateCode] = useState('');
  const [postalCode, setPostalCode] = useState('');
  const [pkgCount, setPkgCount] = useState('1');
  const [weightKg, setWeightKg] = useState('1.5');
  const [pickupDate, setPickupDate] = useState('');
  const [bookPending, setBookPending] = useState(false);
  const [bookError, setBookError] = useState<string | null>(null);

  const [labelOpen, setLabelOpen] = useState(false);
  const [labelLoading, setLabelLoading] = useState(false);
  const [labelData, setLabelData] = useState<ReverseLabelResponse | null>(null);
  const [labelError, setLabelError] = useState<string | null>(null);

  const [reschedOpen, setReschedOpen] = useState(false);
  const [reschedDate, setReschedDate] = useState('');
  const [reschedNotes, setReschedNotes] = useState('');
  const [reschedPending, setReschedPending] = useState(false);

  const [gateOpen, setGateOpen] = useState(false);
  const [gatePassId, setGatePassId] = useState('');
  const [gatePending, setGatePending] = useState(false);

  const [cancelOpen, setCancelOpen] = useState(false);
  const [cancelReason, setCancelReason] = useState('');
  const [cancelPending, setCancelPending] = useState(false);

  const [syncPending, setSyncPending] = useState(false);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [ship, accts] = await Promise.all([
        getRmaReverseShipment(rmaId),
        listCarrierAccounts(warehouseId),
      ]);
      setRev(ship);
      setAccounts(accts.filter((a) => a.isActive));
      const firstAcct = accts.find((a) => a.isActive);
      if (firstAcct && !accountId) {
        setAccountId(firstAcct.id);
        if (firstAcct.defaultServiceCode) setServiceCode(firstAcct.defaultServiceCode);
      }
    } catch (err) {
      setError(
        err instanceof ApiClientError ? err.message : 'Failed to load reverse shipment details',
      );
    } finally {
      setLoading(false);
    }
  }, [rmaId, warehouseId, accountId]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const handleBookSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setBookPending(true);
    setBookError(null);
    try {
      await bookReversePickup(rmaId, {
        carrierAccountId: accountId,
        serviceCode,
        pickupContactName: contactName,
        ...(contactPhone.trim() ? { pickupContactPhone: contactPhone.trim() } : {}),
        pickupAddressLine1: address1,
        pickupCity: city,
        pickupState: stateCode,
        pickupPostalCode: postalCode,
        pickupCountry: 'IN',
        packageCount: Math.max(1, Number(pkgCount) || 1),
        weightKg: Math.max(0.1, Number(weightKg) || 1.0),
        ...(pickupDate ? { scheduledPickupDate: pickupDate } : {}),
        idempotencyKey: makeKey(rmaId),
      });
      pushToast({ tone: 'success', title: 'Reverse pickup booked' });
      setBookOpen(false);
      await loadData();
      if (onRmaUpdated) await onRmaUpdated();
    } catch (err) {
      setBookError(err instanceof ApiClientError ? err.message : 'Reverse pickup booking failed');
    } finally {
      setBookPending(false);
    }
  };

  const handleOpenLabel = async () => {
    if (!rev) return;
    setLabelOpen(true);
    setLabelLoading(true);
    setLabelError(null);
    try {
      const res = await getReverseShipmentLabel(rev.id);
      setLabelData(res);
      await loadData();
    } catch (err) {
      setLabelError(err instanceof ApiClientError ? err.message : 'Failed to load return label');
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
    a.download = `return-label-${labelData.awb ?? rev?.reverseShipmentNumber ?? 'rma'}.svg`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleSync = async () => {
    if (!rev) return;
    setSyncPending(true);
    try {
      const updated = await syncReverseShipmentTracking(rev.id);
      pushToast({
        tone: 'success',
        title: `Tracking synced (${updated.pickupStatus.replace(/_/g, ' ')})`,
      });
      await loadData();
    } catch (err) {
      pushToast({
        tone: 'danger',
        title: err instanceof ApiClientError ? err.message : 'Tracking sync failed',
      });
    } finally {
      setSyncPending(false);
    }
  };

  const handleReschedule = async (e: FormEvent) => {
    e.preventDefault();
    if (!rev) return;
    setReschedPending(true);
    try {
      await rescheduleReversePickup(rev.id, {
        scheduledPickupDate: reschedDate,
        ...(reschedNotes.trim() ? { notes: reschedNotes.trim() } : {}),
      });
      pushToast({ tone: 'success', title: 'Pickup rescheduled' });
      setReschedOpen(false);
      await loadData();
    } catch (err) {
      pushToast({
        tone: 'danger',
        title: err instanceof ApiClientError ? err.message : 'Reschedule failed',
      });
    } finally {
      setReschedPending(false);
    }
  };

  const handleLinkGatePass = async (e: FormEvent) => {
    e.preventDefault();
    if (!rev) return;
    setGatePending(true);
    try {
      await linkReverseGatePass(rev.id, gatePassId.trim());
      pushToast({ tone: 'success', title: 'Gate pass linked to reverse shipment' });
      setGateOpen(false);
      setGatePassId('');
      await loadData();
    } catch (err) {
      pushToast({
        tone: 'danger',
        title: err instanceof ApiClientError ? err.message : 'Gate pass link failed',
      });
    } finally {
      setGatePending(false);
    }
  };

  const handleCancel = async (e: FormEvent) => {
    e.preventDefault();
    if (!rev) return;
    setCancelPending(true);
    try {
      await cancelReverseShipment(rev.id, { reason: cancelReason });
      pushToast({ tone: 'success', title: 'Reverse pickup cancelled' });
      setCancelOpen(false);
      setCancelReason('');
      await loadData();
    } catch (err) {
      pushToast({
        tone: 'danger',
        title: err instanceof ApiClientError ? err.message : 'Cancellation failed',
      });
    } finally {
      setCancelPending(false);
    }
  };

  const eligibleForBooking =
    canExecute &&
    (rmaStatus === 'expected' || rmaStatus === 'partially_received') &&
    (!rev || rev.bookingStatus === 'cancelled' || rev.bookingStatus === 'failed');

  return (
    <section className="space-y-3 rounded-lg border border-slate-200 bg-white p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-lg font-semibold text-slate-900">
            Reverse Logistics &amp; Carrier Pickup
          </h2>
          <p className="text-xs text-slate-500">
            Carrier pickup booking, return label, tracking, and gate arrival. Physical receiving &amp; inventory remain governed by WH-12.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {eligibleForBooking && (
            <Button
              size="sm"
              variant="primary"
              disabled={accounts.length === 0}
              onClick={() => {
                setBookError(null);
                setBookOpen(true);
              }}
            >
              Book Reverse Pickup
            </Button>
          )}
          {rev && rev.bookingStatus !== 'cancelled' && (
            <>
              <Button size="sm" variant="secondary" onClick={() => void handleOpenLabel()}>
                Return Label
              </Button>
              {canExecute && (
                <>
                  <Button
                    size="sm"
                    variant="secondary"
                    disabled={syncPending}
                    onClick={() => void handleSync()}
                  >
                    {syncPending ? 'Syncing...' : 'Sync Tracking'}
                  </Button>
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={() => {
                      setReschedDate(rev.scheduledPickupDate ?? '');
                      setReschedNotes('');
                      setReschedOpen(true);
                    }}
                  >
                    Reschedule
                  </Button>
                  <Button size="sm" variant="secondary" onClick={() => setGateOpen(true)}>
                    Link Gate Pass
                  </Button>
                </>
              )}
              {canManage && rev.pickupStatus !== 'delivered_to_warehouse' && (
                <Button size="sm" variant="danger" onClick={() => setCancelOpen(true)}>
                  Cancel Pickup
                </Button>
              )}
            </>
          )}
        </div>
      </div>

      {loading ? (
        <LoadingState message="Loading reverse logistics..." />
      ) : error ? (
        <Alert tone="danger" title="Reverse Logistics Error">
          {error}
        </Alert>
      ) : !rev ? (
        <EmptyState
          title="No reverse pickup booked"
          description={
            accounts.length === 0
              ? 'No active carrier account is configured for this return warehouse.'
              : 'Book a reverse carrier pickup to generate a return AWB, printable label, and tracking timeline.'
          }
        />
      ) : (
        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-3 rounded border border-slate-200 bg-slate-50 p-3 text-sm md:grid-cols-5">
            <div>
              <div className="text-xs text-slate-500">Reverse Ref / Mode</div>
              <div className="mt-1 font-medium">{rev.reverseShipmentNumber}</div>
              <div className="text-xs text-slate-500">{rev.executionMode}</div>
            </div>
            <div>
              <div className="text-xs text-slate-500">Carrier / AWB</div>
              <div className="mt-1 font-mono font-medium">
                {rev.awbTrackingNumber ?? '—'}
              </div>
              <div className="text-xs text-slate-500">
                {rev.providerCode.toUpperCase()} • {rev.serviceCode}
              </div>
            </div>
            <div>
              <div className="text-xs text-slate-500">Pickup &amp; Transit</div>
              <div className="mt-1">
                <StatusBadge tone={PICKUP_TONE[rev.pickupStatus]}>
                  {rev.pickupStatus.replace(/_/g, ' ')}
                </StatusBadge>
              </div>
              {rev.scheduledPickupDate && (
                <div className="mt-0.5 text-xs text-slate-500">
                  Sched: {rev.scheduledPickupDate}
                </div>
              )}
            </div>
            <div>
              <div className="text-xs text-slate-500">Warehouse Arrival</div>
              <div className="mt-1">
                <StatusBadge tone={ARRIVAL_TONE[rev.warehouseArrivalStatus]}>
                  {rev.warehouseArrivalStatus.replace(/_/g, ' ')}
                </StatusBadge>
              </div>
              <div className="mt-0.5 text-xs text-slate-500">
                Gate: {rev.gatePassId ? rev.gatePassId.slice(0, 8) : 'Not linked'}
              </div>
            </div>
            <div>
              <div className="text-xs text-slate-500">Pickup Origin / Label</div>
              <div className="mt-1 text-xs text-slate-700">
                {rev.pickupCity}, {rev.pickupState} ({rev.pickupPostalCode})
              </div>
              <div className="text-xs text-slate-500">
                Reprints: {rev.labelReprintCount}
              </div>
            </div>
          </div>

          <div>
            <h3 className="mb-2 text-sm font-semibold text-slate-800">
              Reverse Tracking Timeline ({rev.events?.length ?? 0})
            </h3>
            {!rev.events || rev.events.length === 0 ? (
              <p className="text-sm text-slate-500">No tracking events recorded yet.</p>
            ) : (
              <ol className="space-y-2 border-l-2 border-slate-200 pl-4">
                {rev.events.map((ev) => (
                  <li key={ev.id} className="text-sm">
                    <div className="flex flex-wrap items-center gap-2">
                      <StatusBadge tone={PICKUP_TONE[ev.canonicalStatus]}>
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

      {/* Book Reverse Pickup Drawer */}
      <Drawer open={bookOpen} onClose={() => setBookOpen(false)} title="Book Reverse Pickup">
        <form className="space-y-3" onSubmit={(e) => void handleBookSubmit(e)}>
          {bookError && (
            <Alert tone="danger" title="Booking Failed">
              {bookError}
            </Alert>
          )}
          <FormField id="rev-acct" label="Carrier Account" required>
            <Select
              value={accountId}
              onChange={(e) => setAccountId(e.target.value)}
              options={accounts.map((a) => ({
                value: a.id,
                label: `${a.accountName} (${a.providerCode.toUpperCase()} • ${a.environment})`,
              }))}
            />
          </FormField>
          <FormField id="rev-service" label="Service Code" required>
            <Input
              value={serviceCode}
              onChange={(e) => setServiceCode(e.target.value)}
              required
            />
          </FormField>
          <FormField id="rev-name" label="Pickup Contact Name" required>
            <Input
              id="rev-name"
              value={contactName}
              onChange={(e) => setContactName(e.target.value)}
              placeholder="Customer / Consignee Name"
              required
            />
          </FormField>
          <FormField id="rev-phone" label="Pickup Phone">
            <Input
              id="rev-phone"
              value={contactPhone}
              onChange={(e) => setContactPhone(e.target.value)}
              placeholder="+91..."
            />
          </FormField>
          <FormField id="rev-addr" label="Pickup Address" required>
            <Input
              id="rev-addr"
              value={address1}
              onChange={(e) => setAddress1(e.target.value)}
              placeholder="Street address"
              required
            />
          </FormField>
          <div className="grid grid-cols-3 gap-2">
            <FormField id="rev-city" label="City" required>
              <Input id="rev-city" value={city} onChange={(e) => setCity(e.target.value)} required />
            </FormField>
            <FormField id="rev-state" label="State" required>
              <Input id="rev-state" value={stateCode} onChange={(e) => setStateCode(e.target.value)} required />
            </FormField>
            <FormField id="rev-pin" label="Postal Code" required>
              <Input id="rev-pin" value={postalCode} onChange={(e) => setPostalCode(e.target.value)} required />
            </FormField>
          </div>
          <div className="grid grid-cols-3 gap-2">
            <FormField id="rev-pkgs" label="Packages" required>
              <Input
                type="number"
                min="1"
                value={pkgCount}
                onChange={(e) => setPkgCount(e.target.value)}
                required
              />
            </FormField>
            <FormField id="rev-wt" label="Weight (kg)" required>
              <Input
                type="number"
                step="0.1"
                min="0.1"
                value={weightKg}
                onChange={(e) => setWeightKg(e.target.value)}
                required
              />
            </FormField>
            <FormField id="rev-date" label="Pickup Date">
              <Input
                type="date"
                value={pickupDate}
                onChange={(e) => setPickupDate(e.target.value)}
              />
            </FormField>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="secondary" onClick={() => setBookOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" disabled={bookPending}>
              {bookPending ? 'Booking...' : 'Confirm Reverse Pickup'}
            </Button>
          </div>
        </form>
      </Drawer>

      {/* Return Label Drawer */}
      <Drawer
        open={labelOpen}
        onClose={() => setLabelOpen(false)}
        title={`Return Label ${labelData?.awb ?? ''}`}
      >
        {labelLoading ? (
          <LoadingState message="Loading return label..." />
        ) : labelError ? (
          <Alert tone="danger" title="Label Error">
            {labelError}
          </Alert>
        ) : labelData ? (
          <div className="space-y-4">
            <div className="text-xs text-slate-500">
              Format: {labelData.format.toUpperCase()} • AWB: {labelData.awb ?? '—'} • Reprints:{' '}
              {labelData.reprintCount ?? 0}
            </div>
            {labelData.format === 'svg' ? (
              <div className="overflow-auto rounded border border-slate-200 bg-white p-2">
                <img
                  src={`data:image/svg+xml;utf8,${encodeURIComponent(labelData.payload)}`}
                  alt={`Return shipping label ${labelData.awb ?? ''}`}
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
                Open Return PDF Label
              </a>
            )}
            <div className="flex justify-end gap-2">
              {labelData.format === 'svg' && (
                <Button variant="primary" onClick={handleDownloadSvg}>
                  Download Return Label
                </Button>
              )}
              <Button variant="secondary" onClick={() => setLabelOpen(false)}>
                Close
              </Button>
            </div>
          </div>
        ) : null}
      </Drawer>

      {/* Reschedule Pickup Drawer */}
      <Drawer open={reschedOpen} onClose={() => setReschedOpen(false)} title="Reschedule Pickup">
        <form className="space-y-4" onSubmit={(e) => void handleReschedule(e)}>
          <FormField id="rev-resched-date" label="New Pickup Date" required>
            <Input
              type="date"
              value={reschedDate}
              onChange={(e) => setReschedDate(e.target.value)}
              required
            />
          </FormField>
          <FormField id="rev-resched-notes" label="Notes">
            <Input
              value={reschedNotes}
              onChange={(e) => setReschedNotes(e.target.value)}
              placeholder="Reason for reschedule..."
            />
          </FormField>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="secondary" onClick={() => setReschedOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" disabled={reschedPending}>
              {reschedPending ? 'Saving...' : 'Confirm Reschedule'}
            </Button>
          </div>
        </form>
      </Drawer>

      {/* Link Gate Pass Drawer */}
      <Drawer open={gateOpen} onClose={() => setGateOpen(false)} title="Link Inbound Gate Pass">
        <form className="space-y-4" onSubmit={(e) => void handleLinkGatePass(e)}>
          <FormField id="rev-gate-id" label="Gate Pass" required>
            <GatePassLookup
              id="rev-gate-id"
              value={gatePassId}
              onChange={setGatePassId}
              required
            />
          </FormField>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="secondary" onClick={() => setGateOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" disabled={gatePending}>
              {gatePending ? 'Linking...' : 'Link Gate Pass'}
            </Button>
          </div>
        </form>
      </Drawer>

      {/* Cancel Reverse Pickup Drawer */}
      <Drawer open={cancelOpen} onClose={() => setCancelOpen(false)} title="Cancel Reverse Pickup">
        <form className="space-y-4" onSubmit={(e) => void handleCancel(e)}>
          <FormField id="rev-cancel-reason" label="Cancellation Reason" required>
            <Input
              value={cancelReason}
              onChange={(e) => setCancelReason(e.target.value)}
              placeholder="Reason for cancelling carrier pickup..."
              required
            />
          </FormField>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="secondary" onClick={() => setCancelOpen(false)}>
              Back
            </Button>
            <Button type="submit" variant="danger" disabled={cancelPending}>
              {cancelPending ? 'Cancelling...' : 'Confirm Cancellation'}
            </Button>
          </div>
        </form>
      </Drawer>
    </section>
  );
}
