import { useState } from 'react';
import type { BarcodeLookupResult, ProductIntelligenceBundle } from '@ops/contracts';
import { Alert, StatusBadge } from '@ops/ui';
import { ScanInputBar } from '../../components/ScanInputBar.js';
import { UnknownBarcodeOnboardCard } from '../../components/UnknownBarcodeOnboardCard.js';
import { ScanShell } from '../../layouts/ScanShell.js';
import { getProductIntelligence, lookupProductBarcode } from '../../services/scanApi.js';

export function ScanProductLookupPage() {
  const [barcode, setBarcode] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [lookup, setLookup] = useState<BarcodeLookupResult | null>(null);
  const [intel, setIntel] = useState<ProductIntelligenceBundle | null>(null);

  const runLookup = async (rawCode: string) => {
    const trimmed = rawCode.trim();
    if (!trimmed) return;
    setBarcode(trimmed);
    setLoading(true);
    setError(null);
    setLookup(null);
    setIntel(null);
    try {
      const res = await lookupProductBarcode({ barcode: trimmed });
      setLookup(res);
      if (res.matches.length > 0) {
        const bundle = await getProductIntelligence(res.matches[0]!.productId);
        setIntel(bundle);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Barcode lookup failed.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <ScanShell title="Product & Packaging Lookup" showBack backTo="/">
      <ScanInputBar
        id="scan-prod-barcode"
        label="Scan Product / Packaging Barcode"
        placeholder="Scan EAN / UPC / GTIN / SSCC / SKU..."
        busy={loading}
        onScan={(code) => void runLookup(code)}
      />

      {error ? (
        <Alert tone="danger" title="Lookup Error">
          {error}
        </Alert>
      ) : null}

      {lookup && lookup.matches.length === 0 ? (
        <div className="mt-4 space-y-3">
          <Alert tone="warning" title="No Match Found">
            No product or packaging barcode matched &quot;{barcode}&quot;.
          </Alert>
          <UnknownBarcodeOnboardCard
            scannedBarcode={barcode}
            onCancel={() => setLookup(null)}
            onOnboarded={() => void runLookup(barcode)}
          />
        </div>
      ) : null}

      {lookup && lookup.matches.length > 0 ? (
        <div className="mt-4 rounded-lg border border-slate-200 bg-white p-4 text-xs">
          <div className="font-semibold text-slate-700 mb-1">Matched Barcode Details</div>
          {lookup.matches.map((m) => (
            <div key={m.barcodeId} className="flex flex-wrap gap-2 items-center">
              <StatusBadge tone="neutral">{m.clientCode}</StatusBadge>
              <StatusBadge tone="info">{m.barcodeType}</StatusBadge>
              <StatusBadge tone="success">{m.uomCode}</StatusBadge>
              <span>1 {m.uomCode} = {m.baseQuantityMultiplier} {m.baseUom}</span>
            </div>
          ))}
        </div>
      ) : null}

      {intel ? (
        <div className="mt-4 space-y-4">
          <div className="rounded-lg border border-slate-200 bg-white p-4">
            <div className="flex items-center justify-between">
              <div>
                <div className="font-mono text-sm font-bold">{intel.skuCode}</div>
                <div className="text-sm text-slate-700">{intel.name}</div>
              </div>
              <StatusBadge tone="info">{intel.attributes.productType}</StatusBadge>
            </div>
            <div className="mt-2 flex flex-wrap gap-2 text-xs">
              {intel.attributes.keepUpright ? <StatusBadge tone="warning">Keep Upright</StatusBadge> : null}
              {intel.attributes.doNotStack ? <StatusBadge tone="danger">Do Not Stack</StatusBadge> : null}
              {intel.attributes.isLiquid ? <StatusBadge tone="info">Liquid</StatusBadge> : null}
              {intel.attributes.isFoodGrade ? <StatusBadge tone="success">Food Grade</StatusBadge> : null}
              {intel.attributes.requiresSecureStorage ? <StatusBadge tone="danger">Secure Storage</StatusBadge> : null}
            </div>
          </div>

          {intel.packagingLevels.length > 0 ? (
            <div className="rounded-lg border border-slate-200 bg-white p-4">
              <div className="mb-2 text-xs font-semibold uppercase text-slate-500">
                Packaging Conversions
              </div>
              <ul className="space-y-1 text-xs">
                {intel.packagingLevels.map((lvl) => (
                  <li key={lvl.id} className="flex justify-between">
                    <span className="font-mono uppercase">{lvl.packagingLevel}</span>
                    <span>
                      {lvl.totalBaseQty} base
                      {lvl.tiPerLayer && lvl.hiLayers ? ` (TI ${lvl.tiPerLayer} × HI ${lvl.hiLayers})` : ''}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}

          {intel.qualityReport.issues.length > 0 ? (
            <Alert
              tone={intel.qualityReport.blockingCount > 0 ? 'danger' : 'warning'}
              title={`Data Quality: ${intel.qualityReport.completenessScore}%`}
            >
              <ul className="list-disc pl-4 text-xs">
                {intel.qualityReport.issues.slice(0, 4).map((iss) => (
                  <li key={iss.code}>{iss.message}</li>
                ))}
              </ul>
            </Alert>
          ) : null}
        </div>
      ) : null}
    </ScanShell>
  );
}
