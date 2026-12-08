import { useCallback, useEffect, useState } from 'react';
import type {
  PackagingLevelType,
  ProductIntelligenceBundle,
  ProductPackagingLevel,
  ProductQualityIssue,
  ProductType,
} from '@ops/contracts';
import {
  Alert,
  Button,
  Card,
  CardHeader,
  DataTable,
  Drawer,
  FormField,
  Input,
  LoadingState,
  Select,
  StatusBadge,
  useToast,
  type ColumnDef,
} from '@ops/ui';
import {
  addPackagingLevel,
  deletePackagingLevel,
  getProductIntelligence,
  updateProductIntelligence,
} from '../../services/wh03Client.js';

interface Props {
  productId: string;
  canWrite: boolean;
  activeTab: 'packaging-hierarchy' | 'intelligence' | 'quality';
}

const SEVERITY_TONE: Record<
  ProductQualityIssue['severity'],
  'danger' | 'warning' | 'info'
> = {
  blocking: 'danger',
  warning: 'warning',
  informational: 'info',
};

export function ProductIntelligenceTabs({ productId, canWrite, activeTab }: Props) {
  const { pushToast } = useToast();
  const [bundle, setBundle] = useState<ProductIntelligenceBundle | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  // Add packaging drawer state
  const [pkgOpen, setPkgOpen] = useState(false);
  const [pkgLevel, setPkgLevel] = useState<PackagingLevelType>('case');
  const [pkgParentId, setPkgParentId] = useState('');
  const [pkgChildQty, setPkgChildQty] = useState('12');
  const [pkgTi, setPkgTi] = useState('');
  const [pkgHi, setPkgHi] = useState('');
  const [pkgMaterial, setPkgMaterial] = useState('');
  const [pkgBarcode, setPkgBarcode] = useState('');

  // Intelligence edit fields
  const [brand, setBrand] = useState('');
  const [productType, setProductType] = useState<ProductType>('standard');
  const [keepUpright, setKeepUpright] = useState(false);
  const [doNotStack, setDoNotStack] = useState(false);
  const [isLiquid, setIsLiquid] = useState(false);
  const [isHeavy, setIsHeavy] = useState(false);
  const [isTemperatureSensitive, setIsTemperatureSensitive] = useState(false);
  const [isFoodGrade, setIsFoodGrade] = useState(false);
  const [requiresSecureStorage, setRequiresSecureStorage] = useState(false);
  const [tempMin, setTempMin] = useState('');
  const [tempMax, setTempMax] = useState('');
  const [segregationGroup, setSegregationGroup] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await getProductIntelligence(productId);
      setBundle(data);
      setBrand(data.attributes.brand ?? '');
      setProductType(data.attributes.productType);
      setKeepUpright(data.attributes.keepUpright);
      setDoNotStack(data.attributes.doNotStack);
      setIsLiquid(data.attributes.isLiquid);
      setIsHeavy(data.attributes.isHeavy);
      setIsTemperatureSensitive(data.attributes.isTemperatureSensitive);
      setIsFoodGrade(data.attributes.isFoodGrade);
      setRequiresSecureStorage(data.attributes.requiresSecureStorage);
      setTempMin(
        data.attributes.storageTempMinC !== null ? String(data.attributes.storageTempMinC) : '',
      );
      setTempMax(
        data.attributes.storageTempMaxC !== null ? String(data.attributes.storageTempMaxC) : '',
      );
      setSegregationGroup(data.attributes.segregationGroup ?? '');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load product intelligence.');
    } finally {
      setLoading(false);
    }
  }, [productId]);

  useEffect(() => {
    void load();
  }, [load]);

  const handleSaveIntelligence = async () => {
    setSaving(true);
    try {
      await updateProductIntelligence(productId, {
        brand: brand.trim() || null,
        productType,
        keepUpright,
        doNotStack,
        isLiquid,
        isHeavy,
        isTemperatureSensitive,
        isFoodGrade,
        requiresSecureStorage,
        storageTempMinC: tempMin.trim() ? Number(tempMin) : null,
        storageTempMaxC: tempMax.trim() ? Number(tempMax) : null,
        segregationGroup: segregationGroup.trim() || null,
      });
      pushToast({ title: 'Product intelligence updated', tone: 'success' });
      await load();
    } catch (err) {
      pushToast({
        title: err instanceof Error ? err.message : 'Update failed',
        tone: 'danger',
      });
    } finally {
      setSaving(false);
    }
  };

  const linkedUomCodeForLevel =
    pkgLevel === 'inner_pack'
      ? 'inner_pack'
      : pkgLevel === 'case' || pkgLevel === 'master_carton'
        ? 'carton'
        : pkgLevel === 'pallet'
          ? 'pallet'
          : null;
  const matchingUom = linkedUomCodeForLevel
    ? bundle?.uoms?.find((u) => u.uomCode === linkedUomCodeForLevel) ?? null
    : null;
  const parentTotalBase = pkgParentId
    ? bundle?.packagingLevels.find((l) => l.id === pkgParentId)?.totalBaseQty ?? 1
    : 1;
  const derivedChildQty = matchingUom
    ? Number((matchingUom.baseQuantityMultiplier / parentTotalBase).toFixed(4))
    : null;

  const handleAddPackaging = async () => {
    setSaving(true);
    try {
      await addPackagingLevel(productId, {
        packagingLevel: pkgLevel,
        parentPackagingId: pkgParentId || null,
        ...(matchingUom ? { linkedUomCode: matchingUom.uomCode } : {}),
        childQty: derivedChildQty ?? Number(pkgChildQty),
        tiPerLayer: pkgTi.trim() ? Number(pkgTi) : null,
        hiLayers: pkgHi.trim() ? Number(pkgHi) : null,
        packagingMaterial: pkgMaterial.trim() || null,
        barcodeValue: pkgBarcode.trim() || null,
        isStackable: true,
        keepUpright: false,
      });
      pushToast({ title: 'Packaging level added', tone: 'success' });
      setPkgOpen(false);
      await load();
    } catch (err) {
      pushToast({
        title: err instanceof Error ? err.message : 'Failed to add packaging level',
        tone: 'danger',
      });
    } finally {
      setSaving(false);
    }
  };

  const handleDeletePackaging = async (levelId: string) => {
    try {
      await deletePackagingLevel(productId, levelId);
      pushToast({ title: 'Packaging level removed', tone: 'info' });
      await load();
    } catch (err) {
      pushToast({
        title: err instanceof Error ? err.message : 'Unable to delete packaging level',
        tone: 'danger',
      });
    }
  };

  if (loading) return <LoadingState message="Loading product intelligence..." />;
  if (error || !bundle) {
    return (
      <Alert tone="danger" title="Product Intelligence Error">
        {error ?? 'Unable to load product intelligence.'}
      </Alert>
    );
  }

  const pkgColumns: ColumnDef<ProductPackagingLevel>[] = [
    {
      key: 'level',
      header: 'Level',
      render: (r) => <span className="font-mono text-xs font-semibold uppercase">{r.packagingLevel}</span>,
    },
    {
      key: 'qty',
      header: 'Child Qty / Total Base Qty',
      render: (r) => (
        <span className="font-mono text-xs">
          {r.childQty} child · {r.totalBaseQty} base
        </span>
      ),
    },
    {
      key: 'tihi',
      header: 'TI × HI',
      render: (r) => (
        <span className="text-xs">
          {r.tiPerLayer && r.hiLayers ? `${r.tiPerLayer} × ${r.hiLayers}` : '—'}
        </span>
      ),
    },
    {
      key: 'barcode',
      header: 'Barcode / Material',
      render: (r) => (
        <span className="text-xs">
          {r.barcodeValue ?? '—'} {r.packagingMaterial ? `(${r.packagingMaterial})` : ''}
        </span>
      ),
    },
    {
      key: 'actions',
      header: 'Actions',
      render: (r) =>
        canWrite ? (
          <Button size="sm" variant="secondary" onClick={() => void handleDeletePackaging(r.id)}>
            Remove
          </Button>
        ) : null,
    },
  ];

  const qualityColumns: ColumnDef<ProductQualityIssue>[] = [
    {
      key: 'severity',
      header: 'Severity',
      render: (r) => <StatusBadge tone={SEVERITY_TONE[r.severity]}>{r.severity}</StatusBadge>,
    },
    {
      key: 'field',
      header: 'Field',
      render: (r) => <span className="font-mono text-xs">{r.field}</span>,
    },
    {
      key: 'message',
      header: 'Issue & Expected Correction',
      render: (r) => (
        <div className="text-xs">
          <div className="font-medium">{r.message}</div>
          <div className="text-slate-500">{r.expectedCorrection}</div>
        </div>
      ),
    },
  ];

  if (activeTab === 'packaging-hierarchy') {
    return (
      <div className="mt-4 space-y-4">
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-semibold">Multi-Tier Packaging Hierarchy</h3>
          {canWrite ? (
            <Button size="sm" onClick={() => setPkgOpen(true)}>
              Add Packaging Level
            </Button>
          ) : null}
        </div>
        <DataTable
          columns={pkgColumns}
          rows={bundle.packagingLevels}
          getRowKey={(r) => r.id}
          emptyTitle="No packaging hierarchy configured"
          emptyDescription="Add Each, Inner Pack, Case, Master Carton, or Pallet tiers with parent links and TI-HI."
        />

        <Drawer
          open={pkgOpen}
          title="Add Packaging Level"
          onClose={() => setPkgOpen(false)}
        >
          <div className="space-y-3">
            <FormField id="pkg-level" label="Packaging Level">
              <Select
                id="pkg-level"
                value={pkgLevel}
                onChange={(e) => setPkgLevel(e.target.value as PackagingLevelType)}
                options={[
                  { value: 'each', label: 'Each' },
                  { value: 'inner_pack', label: 'Inner Pack' },
                  { value: 'bundle', label: 'Bundle' },
                  { value: 'case', label: 'Case / Carton' },
                  { value: 'master_carton', label: 'Master Carton' },
                  { value: 'pallet', label: 'Pallet' },
                  { value: 'container', label: 'Container' },
                ]}
              />
            </FormField>
            <FormField id="pkg-parent" label="Parent Packaging Level (Optional)">
              <Select
                id="pkg-parent"
                value={pkgParentId}
                onChange={(e) => setPkgParentId(e.target.value)}
                options={[
                  { value: '', label: 'None (Root / Base)' },
                  ...bundle.packagingLevels.map((l) => ({
                    value: l.id,
                    label: `${l.packagingLevel} (${l.totalBaseQty} base)`,
                  })),
                ]}
              />
            </FormField>
            <FormField
              id="pkg-qty"
              label={
                matchingUom
                  ? `Quantity of Child Units (Derived from ${matchingUom.uomCode} UOM: ${matchingUom.baseQuantityMultiplier} base)`
                  : 'Quantity of Child Units'
              }
            >
              <Input
                id="pkg-qty"
                type="number"
                min="1"
                disabled={derivedChildQty !== null}
                value={derivedChildQty !== null ? String(derivedChildQty) : pkgChildQty}
                onChange={(e) => setPkgChildQty(e.target.value)}
              />
            </FormField>
            <div className="grid grid-cols-2 gap-3">
              <FormField id="pkg-ti" label="TI (Cases/Layer)">
                <Input id="pkg-ti" type="number" value={pkgTi} onChange={(e) => setPkgTi(e.target.value)} />
              </FormField>
              <FormField id="pkg-hi" label="HI (Layers/Pallet)">
                <Input id="pkg-hi" type="number" value={pkgHi} onChange={(e) => setPkgHi(e.target.value)} />
              </FormField>
            </div>
            <FormField id="pkg-mat" label="Material (Optional)">
              <Input id="pkg-mat" value={pkgMaterial} onChange={(e) => setPkgMaterial(e.target.value)} />
            </FormField>
            <FormField id="pkg-bar" label="Packaging Barcode (Optional)">
              <Input id="pkg-bar" value={pkgBarcode} onChange={(e) => setPkgBarcode(e.target.value)} />
            </FormField>
            <div className="flex justify-end gap-2 pt-2">
              <Button variant="secondary" onClick={() => setPkgOpen(false)}>
                Cancel
              </Button>
              <Button disabled={saving} onClick={() => void handleAddPackaging()}>
                {saving ? 'Saving...' : 'Save Level'}
              </Button>
            </div>
          </div>
        </Drawer>
      </div>
    );
  }

  if (activeTab === 'intelligence') {
    return (
      <div className="mt-4 space-y-4">
        <Card>
          <CardHeader title="Handling & Storage Intelligence" />
          <div className="grid grid-cols-1 gap-4 p-4 md:grid-cols-3">
            <FormField id="intel-brand" label="Brand / Manufacturer">
              <Input id="intel-brand" value={brand} onChange={(e) => setBrand(e.target.value)} disabled={!canWrite} />
            </FormField>
            <FormField id="intel-type" label="Product Type">
              <Select
                id="intel-type"
                value={productType}
                disabled={!canWrite}
                onChange={(e) => setProductType(e.target.value as ProductType)}
                options={[
                  { value: 'standard', label: 'Standard' },
                  { value: 'variant', label: 'Variant' },
                  { value: 'kit', label: 'Kit' },
                  { value: 'catch_weight', label: 'Catch-Weight' },
                ]}
              />
            </FormField>
            <FormField id="intel-seg" label="Segregation Group">
              <Input
                id="intel-seg"
                value={segregationGroup}
                disabled={!canWrite}
                onChange={(e) => setSegregationGroup(e.target.value)}
              />
            </FormField>
            <FormField id="intel-tmin" label="Storage Temp Min (°C)">
              <Input
                id="intel-tmin"
                type="number"
                value={tempMin}
                disabled={!canWrite}
                onChange={(e) => setTempMin(e.target.value)}
              />
            </FormField>
            <FormField id="intel-tmax" label="Storage Temp Max (°C)">
              <Input
                id="intel-tmax"
                type="number"
                value={tempMax}
                disabled={!canWrite}
                onChange={(e) => setTempMax(e.target.value)}
              />
            </FormField>
          </div>
          <div className="grid grid-cols-2 gap-3 px-4 pb-4 md:grid-cols-4 text-sm">
            {[
              ['Keep Upright', keepUpright, setKeepUpright],
              ['Do Not Stack', doNotStack, setDoNotStack],
              ['Liquid', isLiquid, setIsLiquid],
              ['Heavy', isHeavy, setIsHeavy],
              ['Temp Sensitive', isTemperatureSensitive, setIsTemperatureSensitive],
              ['Food Grade', isFoodGrade, setIsFoodGrade],
              ['Secure Storage', requiresSecureStorage, setRequiresSecureStorage],
            ].map(([label, val, setter]) => (
              <label key={String(label)} className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={Boolean(val)}
                  disabled={!canWrite}
                  onChange={(e) => (setter as (v: boolean) => void)(e.target.checked)}
                />
                <span>{String(label)}</span>
              </label>
            ))}
          </div>
          {canWrite ? (
            <div className="flex justify-end px-4 pb-4">
              <Button disabled={saving} onClick={() => void handleSaveIntelligence()}>
                {saving ? 'Saving...' : 'Save Handling & Storage'}
              </Button>
            </div>
          ) : null}
        </Card>
      </div>
    );
  }

  return (
    <div className="mt-4 space-y-4">
      <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
        <Card>
          <div className="p-4">
            <div className="text-xs text-slate-500">Completeness Score</div>
            <div className="mt-1 text-2xl font-semibold">{bundle.qualityReport.completenessScore}%</div>
          </div>
        </Card>
        <Card>
          <div className="p-4">
            <div className="text-xs text-slate-500">Blocking Issues</div>
            <div className="mt-1 text-2xl font-semibold text-rose-700">{bundle.qualityReport.blockingCount}</div>
          </div>
        </Card>
        <Card>
          <div className="p-4">
            <div className="text-xs text-slate-500">Warnings</div>
            <div className="mt-1 text-2xl font-semibold text-amber-700">{bundle.qualityReport.warningCount}</div>
          </div>
        </Card>
        <Card>
          <div className="p-4">
            <div className="text-xs text-slate-500">3D Cartonization Ready</div>
            <div className="mt-1 text-lg font-semibold">
              {bundle.qualityReport.canCartonize3D ? 'Ready' : 'Missing Dims/Weight'}
            </div>
          </div>
        </Card>
      </div>

      {bundle.qualityReport.workflowReadiness ? (
        <Card>
          <div className="p-4">
            <div className="mb-2 text-xs font-medium uppercase tracking-wide text-slate-500">
              Workflow Readiness
            </div>
            <div className="flex flex-wrap gap-2">
              {(
                [
                  ['Master Data', bundle.qualityReport.workflowReadiness.master],
                  ['Receiving', bundle.qualityReport.workflowReadiness.receiving],
                  ['Scanning', bundle.qualityReport.workflowReadiness.scanning],
                  ['Putaway', bundle.qualityReport.workflowReadiness.putaway],
                  ['Tracking', bundle.qualityReport.workflowReadiness.tracking],
                  ['Picking', bundle.qualityReport.workflowReadiness.picking],
                  ['3D Cartonization', bundle.qualityReport.workflowReadiness.cartonization3D],
                  ['Dispatch', bundle.qualityReport.workflowReadiness.dispatch],
                ] as const
              ).map(([label, ready]) => (
                <StatusBadge key={label} tone={ready ? 'success' : 'warning'} withDot={false}>
                  {`${label}: ${ready ? 'Ready' : 'Blocked / Needs Info'}`}
                </StatusBadge>
              ))}
            </div>
          </div>
        </Card>
      ) : null}

      <DataTable
        columns={qualityColumns}
        rows={bundle.qualityReport.issues}
        getRowKey={(r) => `${r.code}-${r.field}`}
        emptyTitle="100% Data Quality"
        emptyDescription="No blocking, warning, or informational data quality issues detected."
      />
    </div>
  );
}
