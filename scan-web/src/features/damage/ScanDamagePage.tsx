import { useEffect, useState, type FormEvent } from 'react';
import { Alert, Button, FormField, Input, Select, useToast } from '@ops/ui';
import { ScanInputBar } from '../../components/ScanInputBar.js';
import { ScanShell } from '../../layouts/ScanShell.js';
import { apiFetch, getCsrfToken } from '../../services/apiClient.js';
import { lookupProductBarcode } from '../../services/scanApi.js';

interface WarehouseOpt {
  id: string;
  code: string;
  name: string;
}

export function ScanDamagePage() {
  const { pushToast } = useToast();
  const [warehouses, setWarehouses] = useState<WarehouseOpt[]>([]);
  const [warehouseId, setWarehouseId] = useState('');
  const [skuOrBarcode, setSkuOrBarcode] = useState('');
  const [productId, setProductId] = useState('');
  const [clientId, setClientId] = useState('');
  const [category, setCategory] = useState('handling_damage');
  const [severity, setSeverity] = useState('medium');
  const [qty, setQty] = useState('1');
  const [notes, setNotes] = useState('');
  const [photoFile, setPhotoFile] = useState<File | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    apiFetch<{ items: WarehouseOpt[] }>('/api/v1/warehouses?page=1&pageSize=50')
      .then((res) => {
        setWarehouses(res.items);
        if (res.items[0]) setWarehouseId(res.items[0].id);
      })
      .catch(() => undefined);
  }, []);

  async function handleBarcodeScan(code: string) {
    setSkuOrBarcode(code);
    try {
      const res = await lookupProductBarcode({ barcode: code });
      if (res.matches[0]) {
        setProductId(res.matches[0].productId);
        setClientId(res.matches[0].clientId);
        pushToast({ tone: 'info', title: `Matched ${res.matches[0].skuCode}` });
      }
    } catch {
      // Allow manual entry
    }
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (!warehouseId || !productId || !clientId) {
      setError('Select warehouse and scan a valid product barcode first.');
      return;
    }
    try {
      setSubmitting(true);
      setError(null);
      const incident = await apiFetch<{ id: string; incidentNumber: string }>('/api/v1/damage/incidents', {
        method: 'POST',
        body: JSON.stringify({
          warehouseId,
          clientId,
          productId,
          damageCategory: category,
          severity,
          affectedQtyBase: Number(qty),
          description: notes.trim() || `Mobile damage report (${skuOrBarcode})`,
        }),
      });

      if (photoFile) {
        const fd = new FormData();
        fd.append('file', photoFile);
        const csrf = getCsrfToken();
        const uploadRes = await fetch('/api/v1/files/upload', {
          method: 'POST',
          credentials: 'include',
          ...(csrf ? { headers: { 'x-csrf-token': csrf } } : {}),
          body: fd,
        });
        if (uploadRes.ok) {
          const uploaded = (await uploadRes.json()) as { data?: { id?: string } };
          if (uploaded.data?.id) {
            await apiFetch(`/api/v1/damage/incidents/${incident.id}/evidence`, {
              method: 'POST',
              body: JSON.stringify({ fileId: uploaded.data.id, caption: 'Mobile scanner photo' }),
            });
          }
        }
      }

      pushToast({ tone: 'success', title: `Incident ${incident.incidentNumber} Reported` });
      setNotes('');
      setPhotoFile(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to report damage.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <ScanShell title="Damage Report & Photo" showBack backTo="/">
      <div className="space-y-4">
        <ScanInputBar
          id="scan-dmg-barcode"
          label="Scan Damaged SKU / Barcode"
          placeholder="Scan barcode..."
          onScan={(c) => void handleBarcodeScan(c)}
        />
        {error ? <Alert tone="danger">{error}</Alert> : null}
        <form onSubmit={(e) => void handleSubmit(e)} className="space-y-3 rounded-lg border border-slate-200 bg-white p-3">
          <FormField id="dmg-wh" label="Warehouse" required>
            <Select
              id="dmg-wh"
              value={warehouseId}
              onChange={(e) => setWarehouseId(e.target.value)}
              options={warehouses.map((w) => ({ value: w.id, label: `${w.code} — ${w.name}` }))}
            />
          </FormField>
          <FormField id="dmg-cat" label="Category" required>
            <Select
              id="dmg-cat"
              value={category}
              onChange={(e) => setCategory(e.target.value)}
              options={[
                { value: 'handling_damage', label: 'Handling Damage' },
                { value: 'water_moisture', label: 'Water / Moisture' },
                { value: 'packaging_torn', label: 'Packaging Torn' },
                { value: 'expired_spoiled', label: 'Expired / Spoiled' },
              ]}
            />
          </FormField>
          <FormField id="dmg-sev" label="Severity" required>
            <Select
              id="dmg-sev"
              value={severity}
              onChange={(e) => setSeverity(e.target.value)}
              options={[
                { value: 'low', label: 'Low' },
                { value: 'medium', label: 'Medium' },
                { value: 'high', label: 'High' },
                { value: 'critical', label: 'Critical' },
              ]}
            />
          </FormField>
          <FormField id="dmg-qty" label="Damaged Qty" required>
            <Input id="dmg-qty" type="number" min={1} value={qty} onChange={(e) => setQty(e.target.value)} required />
          </FormField>
          <FormField id="dmg-photo" label="Camera Photo (Optional)">
            <input
              id="dmg-photo"
              type="file"
              accept="image/*"
              capture="environment"
              onChange={(e) => setPhotoFile(e.target.files?.[0] ?? null)}
            />
          </FormField>
          <FormField id="dmg-notes" label="Notes">
            <Input id="dmg-notes" value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Describe damage..." />
          </FormField>
          <Button type="submit" variant="primary" loading={submitting} className="w-full">
            Submit Damage Report
          </Button>
        </form>
      </div>
    </ScanShell>
  );
}
