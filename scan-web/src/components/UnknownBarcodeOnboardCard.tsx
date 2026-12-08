import { useEffect, useState } from 'react';
import type {
  BarcodeLookupMatch,
  BarcodeType,
  Client,
  Product,
  ProductBaseUom,
  ProductUomCode,
} from '@ops/contracts';
import { Alert, Button, FormField, Input, Select, StatusBadge } from '@ops/ui';
import {
  listClientsScan,
  scanOnboardBarcode,
  searchProductsScan,
} from '../services/scanApi.js';

interface UnknownBarcodeOnboardCardProps {
  scannedBarcode: string;
  lockedClientId?: string;
  onOnboarded: (match: BarcodeLookupMatch) => void;
  onCancel: () => void;
}

export function UnknownBarcodeOnboardCard({
  scannedBarcode,
  lockedClientId,
  onOnboarded,
  onCancel,
}: UnknownBarcodeOnboardCardProps) {
  const [clients, setClients] = useState<Client[]>([]);
  const [clientId, setClientId] = useState(lockedClientId ?? '');
  const [mode, setMode] = useState<'link_existing' | 'create_product'>('link_existing');

  const [productSearch, setProductSearch] = useState('');
  const [products, setProducts] = useState<Product[]>([]);
  const [selectedProductId, setSelectedProductId] = useState('');

  const [skuCode, setSkuCode] = useState('');
  const [name, setName] = useState('');
  const [baseUom, setBaseUom] = useState<ProductBaseUom>('unit');

  const [uomCode, setUomCode] = useState<ProductUomCode>('unit');
  const [barcodeType, setBarcodeType] = useState<BarcodeType>('CODE128');
  const [conversionQty, setConversionQty] = useState('');
  const [isPrimary, setIsPrimary] = useState(false);

  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (lockedClientId) {
      setClientId(lockedClientId);
      return;
    }
    void listClientsScan()
      .then((res) => setClients(res.items.filter((c) => c.status !== 'offboarded')))
      .catch(() => {});
  }, [lockedClientId]);

  useEffect(() => {
    if (!clientId || mode !== 'link_existing') return;
    const timer = setTimeout(() => {
      void searchProductsScan(clientId, productSearch)
        .then((res) => setProducts(res.items))
        .catch(() => {});
    }, 200);
    return () => clearTimeout(timer);
  }, [clientId, mode, productSearch]);

  const isPkgUom = uomCode === 'inner_pack' || uomCode === 'carton' || uomCode === 'pallet';

  const handleSave = async () => {
    setErr(null);
    if (!clientId) {
      setErr('Select a client before saving.');
      return;
    }
    if (mode === 'link_existing' && !selectedProductId) {
      setErr('Select an existing product to link this barcode.');
      return;
    }
    if (mode === 'create_product' && (!skuCode.trim() || !name.trim())) {
      setErr('SKU Code and Product Name are required.');
      return;
    }
    if (isPkgUom && (!conversionQty.trim() || Number(conversionQty) <= 0)) {
      setErr(`Enter verified packaging conversion quantity for ${uomCode}.`);
      return;
    }

    setBusy(true);
    try {
      const res = await scanOnboardBarcode({
        action: mode,
        clientId,
        barcodeValue: scannedBarcode,
        barcodeType,
        uomCode,
        baseUom,
        isPrimary,
        ...(isPkgUom ? { baseQuantityMultiplier: Number(conversionQty) } : {}),
        ...(mode === 'link_existing'
          ? { productId: selectedProductId }
          : { skuCode: skuCode.trim().toUpperCase(), name: name.trim() }),
      });
      onOnboarded(res.match);
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Failed to onboard scanned barcode.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="scan-task-card" style={{ borderColor: 'var(--color-warning, #d97706)' }}>
      <div className="scan-kv-row">
        <strong>Unknown Barcode</strong>
        <StatusBadge tone="warning">{scannedBarcode}</StatusBadge>
      </div>
      <p style={{ margin: '4px 0 8px', fontSize: 'var(--text-xs)', color: 'var(--color-text-secondary)' }}>
        Verify product identity and client ownership before receiving inventory.
      </p>

      {err ? <Alert tone="danger">{err}</Alert> : null}

      {!lockedClientId ? (
        <FormField id="ob-client" label="Client" required>
          <Select
            id="ob-client"
            value={clientId}
            onChange={(e) => {
              setClientId(e.target.value);
              setSelectedProductId('');
            }}
            options={[
              { value: '', label: 'Select client...' },
              ...clients.map((c) => ({ value: c.id, label: `${c.code} — ${c.displayName}` })),
            ]}
          />
        </FormField>
      ) : null}

      <FormField id="ob-mode" label="Action">
        <Select
          id="ob-mode"
          value={mode}
          onChange={(e) => setMode(e.target.value as 'link_existing' | 'create_product')}
          options={[
            { value: 'link_existing', label: 'Link to Existing Product' },
            { value: 'create_product', label: 'Create New Product' },
          ]}
        />
      </FormField>

      {mode === 'link_existing' ? (
        <>
          <FormField id="ob-search" label="Search SKU or Product Name">
            <Input
              id="ob-search"
              placeholder="Type SKU or product name..."
              value={productSearch}
              onChange={(e) => setProductSearch(e.target.value)}
            />
          </FormField>
          <FormField id="ob-prod" label="Matching Product" required>
            <Select
              id="ob-prod"
              value={selectedProductId}
              onChange={(e) => setSelectedProductId(e.target.value)}
              options={[
                { value: '', label: products.length > 0 ? 'Select product...' : 'No matching products' },
                ...products.map((p) => ({ value: p.id, label: `${p.skuCode} — ${p.name}` })),
              ]}
            />
          </FormField>
        </>
      ) : (
        <>
          <FormField id="ob-sku" label="SKU Code" required>
            <Input
              id="ob-sku"
              placeholder="e.g. BOAT-AIR-101"
              value={skuCode}
              onChange={(e) => setSkuCode(e.target.value.toUpperCase())}
            />
          </FormField>
          <FormField id="ob-name" label="Product Name" required>
            <Input
              id="ob-name"
              placeholder="e.g. boAt Airdopes 141"
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
          </FormField>
          <FormField id="ob-base-uom" label="Base UOM">
            <Select
              id="ob-base-uom"
              value={baseUom}
              onChange={(e) => setBaseUom(e.target.value as ProductBaseUom)}
              options={[
                { value: 'unit', label: 'unit' },
                { value: 'kg', label: 'kg' },
                { value: 'litre', label: 'litre' },
              ]}
            />
          </FormField>
        </>
      )}

      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 'var(--space-2)' }}>
        <FormField id="ob-uom" label="Barcode UOM">
          <Select
            id="ob-uom"
            value={uomCode}
            onChange={(e) => setUomCode(e.target.value as ProductUomCode)}
            options={[
              { value: 'unit', label: 'unit' },
              { value: 'inner_pack', label: 'inner_pack' },
              { value: 'carton', label: 'carton' },
              { value: 'pallet', label: 'pallet' },
              { value: 'kg', label: 'kg' },
              { value: 'litre', label: 'litre' },
            ]}
          />
        </FormField>
        <FormField id="ob-btype" label="Barcode Type">
          <Select
            id="ob-btype"
            value={barcodeType}
            onChange={(e) => setBarcodeType(e.target.value as BarcodeType)}
            options={[
              { value: 'EAN13', label: 'EAN13' },
              { value: 'UPC', label: 'UPC' },
              { value: 'GTIN14', label: 'GTIN14' },
              { value: 'CODE128', label: 'CODE128' },
              { value: 'INTERNAL', label: 'INTERNAL' },
            ]}
          />
        </FormField>
      </div>

      {isPkgUom ? (
        <FormField id="ob-conv" label={`Verified Qty per ${uomCode}`} required>
          <Input
            id="ob-conv"
            type="number"
            min={1}
            step="any"
            placeholder="e.g. 20"
            value={conversionQty}
            onChange={(e) => setConversionQty(e.target.value)}
          />
        </FormField>
      ) : null}

      <label style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: 'var(--text-xs)' }}>
        <input type="checkbox" checked={isPrimary} onChange={(e) => setIsPrimary(e.target.checked)} />
        <span>Set as primary barcode for {uomCode}</span>
      </label>

      <div style={{ display: 'flex', gap: 'var(--space-2)', marginTop: 'var(--space-2)' }}>
        <Button variant="secondary" className="scan-touch-btn" onClick={onCancel}>
          Cancel
        </Button>
        <Button variant="primary" className="scan-touch-btn" loading={busy} onClick={() => void handleSave()}>
          Save &amp; Continue
        </Button>
      </div>
    </div>
  );
}
