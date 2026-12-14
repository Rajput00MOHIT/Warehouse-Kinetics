import { useEffect, useState } from 'react';
import type { InboundPallet, Warehouse } from '@ops/contracts';
import { Alert, Button, FormField, Input, Select, StatusBadge } from '@ops/ui';
import { useAuth } from '../../app/AuthContext.js';
import { ScanInputBar } from '../../components/ScanInputBar.js';
import { ScanShell } from '../../layouts/ScanShell.js';
import {
  addInboundPalletItemScan,
  closeInboundPalletScan,
  createInboundPalletScan,
  listWarehouses,
  lookupProductBarcode,
} from '../../services/scanApi.js';

export function ScanInboundPalletizePage() {
  const { user } = useAuth();
  const [warehouses, setWarehouses] = useState<Warehouse[]>([]);
  const [warehouseId, setWarehouseId] = useState(user?.warehouseIds[0] ?? '');

  useEffect(() => {
    void listWarehouses().then((res) => {
      const list = res.items ?? [];
      setWarehouses(list);
      setWarehouseId((prev) => prev || user?.warehouseIds[0] || list[0]?.id || '');
    }).catch(() => undefined);
  }, [user]);
  const [palletNumber, setPalletNumber] = useState('');
  const [pallet, setPallet] = useState<InboundPallet | null>(null);
  const [barcode, setBarcode] = useState('');
  const [qtyBase, setQtyBase] = useState('1');
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const handleCreatePallet = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!warehouseId.trim() || !palletNumber.trim()) return;
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      const created = await createInboundPalletScan({
        warehouseId: warehouseId.trim(),
        palletNumber: palletNumber.trim(),
        isMixedSkuAllowed: true,
        palletCondition: 'good',
      });
      setPallet(created);
      setMessage(`Pallet ${created.palletNumber} opened.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create pallet.');
    } finally {
      setBusy(false);
    }
  };

  const handleScanItem = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!pallet || !barcode.trim()) return;
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      const lookup = await lookupProductBarcode({ barcode: barcode.trim() });
      const match = lookup.matches[0];
      if (!match) {
        setError(`No product matched barcode "${barcode.trim()}".`);
        return;
      }
      const updated = await addInboundPalletItemScan(pallet.id, {
        productId: match.productId,
        packagingLevel: 'each',
        qtyBase: Number(qtyBase) || 1,
      });
      setPallet(updated);
      setBarcode('');
      setMessage(`Added ${qtyBase} × ${match.skuCode} to ${updated.palletNumber}.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to add item to pallet.');
    } finally {
      setBusy(false);
    }
  };

  const handleClose = async () => {
    if (!pallet) return;
    setBusy(true);
    setError(null);
    try {
      const closed = await closeInboundPalletScan(pallet.id, pallet.version);
      setPallet(closed);
      setMessage(`Pallet ${closed.palletNumber} closed.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to close pallet.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <ScanShell title="Inbound Palletization" showBack backTo="/">
      {error ? (
        <Alert tone="danger" title="Error">
          {error}
        </Alert>
      ) : null}
      {message ? (
        <Alert tone="success" title="Status">
          {message}
        </Alert>
      ) : null}

      {!pallet ? (
        <form onSubmit={(e) => void handleCreatePallet(e)} className="mt-3 space-y-3">
          <FormField id="plt-wh" label="Warehouse">
            <Select
              id="plt-wh"
              value={warehouseId}
              onChange={(e) => setWarehouseId(e.target.value)}
              options={[
                { value: '', label: 'Select warehouse...' },
                ...warehouses.map((w) => ({ value: w.id, label: `${w.code} — ${w.name}` })),
              ]}
            />
          </FormField>
          <FormField id="plt-num" label="Scan / Enter Pallet LPN">
            <Input
              id="plt-num"
              placeholder="e.g. PLT-DOCK-001"
              value={palletNumber}
              onChange={(e) => setPalletNumber(e.target.value)}
            />
          </FormField>
          <Button type="submit" disabled={busy || !warehouseId.trim() || !palletNumber.trim()}>
            {busy ? 'Opening...' : 'Open Pallet'}
          </Button>
        </form>
      ) : (
        <div className="mt-3 space-y-4">
          <div className="flex items-center justify-between rounded-lg border border-slate-200 bg-white p-3">
            <div>
              <div className="font-mono text-sm font-bold">{pallet.palletNumber}</div>
              <div className="text-xs text-slate-500">{pallet.items.length} item(s)</div>
            </div>
            <StatusBadge tone={pallet.status === 'closed' ? 'success' : 'info'}>
              {pallet.status}
            </StatusBadge>
          </div>

          {pallet.status === 'open' ? (
            <div className="space-y-3">
              <ScanInputBar
                id="plt-sku"
                label="Scan SKU / Barcode"
                placeholder="Scan SKU or barcode..."
                busy={busy}
                onScan={(code) => {
                  setBarcode(code);
                }}
              />
              <form onSubmit={(e) => void handleScanItem(e)} className="space-y-3">
                <FormField id="plt-qty" label="Quantity (Base)">
                  <Input
                    id="plt-qty"
                    type="number"
                    min="1"
                    value={qtyBase}
                    onChange={(e) => setQtyBase(e.target.value)}
                  />
                </FormField>
                <div className="flex gap-2">
                  <Button type="submit" disabled={busy || !barcode.trim()}>
                    Add to Pallet
                  </Button>
                  <Button type="button" variant="secondary" disabled={busy} onClick={() => void handleClose()}>
                    Close Pallet
                  </Button>
                </div>
              </form>
            </div>
          ) : null}
        </div>
      )}
    </ScanShell>
  );
}
