import { useState, type ChangeEvent } from 'react';
import * as XLSX from 'xlsx';
import {
  PRODUCT_IMPORT_MAX_BYTES,
  type Client,
  type ProductImportCommitResult,
  type ProductImportMode,
  type ProductImportPreviewResult,
} from '@ops/contracts';
import { Alert, Button, Drawer, FormField, Select, StatusBadge, useToast } from '@ops/ui';
import { ApiClientError } from '../../services/apiClient.js';
import { commitProductImport, previewProductImport } from '../../services/wh03Client.js';

interface ProductImportDrawerProps {
  open: boolean;
  clients: Client[];
  onClose: () => void;
  onImported: () => void;
}

export function ProductImportDrawer({
  open,
  clients,
  onClose,
  onImported,
}: ProductImportDrawerProps) {
  const { pushToast } = useToast();
  const [selectedClientId, setSelectedClientId] = useState('');
  const [importMode, setImportMode] = useState<ProductImportMode>('create_only');
  const [fileName, setFileName] = useState<string | null>(null);
  const [csvContent, setCsvContent] = useState('');
  const [sourceHeaders, setSourceHeaders] = useState<string[]>([]);
  const [columnMapping, setColumnMapping] = useState<Record<string, string>>({});
  const [fileError, setFileError] = useState<string | null>(null);
  const [preview, setPreview] = useState<ProductImportPreviewResult | null>(null);
  const [commitResult, setCommitResult] = useState<ProductImportCommitResult | null>(null);
  const [loadingPreview, setLoadingPreview] = useState(false);
  const [committing, setCommitting] = useState(false);

  const resetState = () => {
    setFileName(null);
    setCsvContent('');
    setSourceHeaders([]);
    setColumnMapping({});
    setFileError(null);
    setPreview(null);
    setCommitResult(null);
  };

  const TARGET_FIELD_OPTIONS: Array<{ value: string; label: string }> = [
    { value: '__IGNORE__', label: '— Ignore Column —' },
    { value: 'clientCode', label: 'Client Code (clientCode)' },
    { value: 'skuCode', label: 'SKU Code (skuCode)' },
    { value: 'name', label: 'Product Name (name)' },
    { value: 'clientSku', label: 'Client ERP SKU (clientSku)' },
    { value: 'category', label: 'Category (category)' },
    { value: 'description', label: 'Description (description)' },
    { value: 'baseUom', label: 'Base UOM (baseUom)' },
    { value: 'status', label: 'Status (status)' },
    { value: 'environmentType', label: 'Environment Type (environmentType)' },
    { value: 'hazardClass', label: 'Hazard Class (hazardClass)' },
    { value: 'pickingRule', label: 'Picking Rule (pickingRule)' },
    { value: 'trackBatch', label: 'Track Batch (trackBatch)' },
    { value: 'trackSerial', label: 'Track Serial (trackSerial)' },
    { value: 'trackExpiry', label: 'Track Expiry (trackExpiry)' },
    { value: 'shelfLifeDays', label: 'Shelf Life Days (shelfLifeDays)' },
    { value: 'minRemainingShelfLifeDays', label: 'Min Remaining Shelf Life (minRemainingShelfLifeDays)' },
    { value: 'weightKg', label: 'Unit Weight kg (weightKg)' },
    { value: 'lengthCm', label: 'Unit Length cm (lengthCm)' },
    { value: 'widthCm', label: 'Unit Width cm (widthCm)' },
    { value: 'heightCm', label: 'Unit Height cm (heightCm)' },
    { value: 'uomCode', label: 'Packaging / Barcode UOM (uomCode)' },
    { value: 'uomMultiplier', label: 'Quantity per Package (uomMultiplier)' },
    { value: 'uomWeightKg', label: 'Package Weight kg (uomWeightKg)' },
    { value: 'uomLengthCm', label: 'Package Length cm (uomLengthCm)' },
    { value: 'uomWidthCm', label: 'Package Width cm (uomWidthCm)' },
    { value: 'uomHeightCm', label: 'Package Height cm (uomHeightCm)' },
    { value: 'barcodeValue', label: 'Barcode Value (barcodeValue)' },
    { value: 'barcodeType', label: 'Barcode Type (barcodeType)' },
    { value: 'isPrimaryBarcode', label: 'Primary Barcode (isPrimaryBarcode)' },
  ];

  const autoMapHeader = (rawHeader: string): string => {
    const clean = rawHeader.trim();
    const exactMatch = TARGET_FIELD_OPTIONS.find((opt) => opt.value === clean);
    if (exactMatch) return exactMatch.value;
    const norm = clean.toLowerCase().replace(/[^a-z0-9]/g, '');
    const aliasMap: Record<string, string> = {
      clientcode: 'clientCode',
      client: 'clientCode',
      skucode: 'skuCode',
      sku: 'skuCode',
      productname: 'name',
      title: 'name',
      name: 'name',
      clienterpsku: 'clientSku',
      clientsku: 'clientSku',
      erpsku: 'clientSku',
      category: 'category',
      description: 'description',
      baseuom: 'baseUom',
      status: 'status',
      environmenttype: 'environmentType',
      environment: 'environmentType',
      hazardclass: 'hazardClass',
      pickingrule: 'pickingRule',
      trackbatch: 'trackBatch',
      trackserial: 'trackSerial',
      trackexpiry: 'trackExpiry',
      shelflifedays: 'shelfLifeDays',
      minremainingshelflifedays: 'minRemainingShelfLifeDays',
      weightkg: 'weightKg',
      weight: 'weightKg',
      lengthcm: 'lengthCm',
      widthcm: 'widthCm',
      heightcm: 'heightCm',
      packaginguom: 'uomCode',
      barcodeuom: 'uomCode',
      uomcode: 'uomCode',
      uom: 'uomCode',
      quantityperpackage: 'uomMultiplier',
      qtyperpackage: 'uomMultiplier',
      uommultiplier: 'uomMultiplier',
      multiplier: 'uomMultiplier',
      packageweight: 'uomWeightKg',
      uomweightkg: 'uomWeightKg',
      packagelength: 'uomLengthCm',
      uomlengthcm: 'uomLengthCm',
      packagewidth: 'uomWidthCm',
      uomwidthcm: 'uomWidthCm',
      packageheight: 'uomHeightCm',
      uomheightcm: 'uomHeightCm',
      barcodevalue: 'barcodeValue',
      barcode: 'barcodeValue',
      barcodetype: 'barcodeType',
      symbology: 'barcodeType',
      primarybarcode: 'isPrimaryBarcode',
      isprimarybarcode: 'isPrimaryBarcode',
      isprimary: 'isPrimaryBarcode',
    };
    return aliasMap[norm] ?? '__IGNORE__';
  };

  const extractFirstLineHeaders = (csvText: string): string[] => {
    const firstLine = csvText.replace(/^\uFEFF/, '').split(/\r?\n/)[0] ?? '';
    const headers: string[] = [];
    let cur = '';
    let inQ = false;
    for (let i = 0; i < firstLine.length; i += 1) {
      const ch = firstLine[i]!;
      if (inQ) {
        if (ch === '"' && firstLine[i + 1] === '"') {
          cur += '"';
          i += 1;
        } else if (ch === '"') {
          inQ = false;
        } else {
          cur += ch;
        }
      } else if (ch === '"') {
        inQ = true;
      } else if (ch === ',') {
        headers.push(cur.trim());
        cur = '';
      } else {
        cur += ch;
      }
    }
    headers.push(cur.trim());
    return headers.filter(Boolean);
  };

  const handleClose = () => {
    resetState();
    onClose();
  };

  const handleFileChange = async (e: ChangeEvent<HTMLInputElement>) => {
    setFileError(null);
    setPreview(null);
    setCommitResult(null);

    const file = e.target.files?.[0];
    if (!file) {
      setFileName(null);
      setCsvContent('');
      return;
    }

    const lowerName = file.name.toLowerCase();
    const isCsv =
      lowerName.endsWith('.csv') ||
      file.type === 'text/csv' ||
      file.type === 'application/vnd.ms-excel';
    const isExcel = lowerName.endsWith('.xlsx') || lowerName.endsWith('.xls');
    if (!isCsv && !isExcel) {
      setFileError('Select a valid .csv, .xlsx, or .xls file.');
      setFileName(null);
      setCsvContent('');
      setSourceHeaders([]);
      setColumnMapping({});
      return;
    }
    if (file.size > PRODUCT_IMPORT_MAX_BYTES) {
      setFileError(`File size exceeds maximum limit of 2 MiB (${PRODUCT_IMPORT_MAX_BYTES} bytes).`);
      setFileName(null);
      setCsvContent('');
      setSourceHeaders([]);
      setColumnMapping({});
      return;
    }

    let text = '';
    if (isExcel) {
      const buf = await file.arrayBuffer();
      const workbook = XLSX.read(buf, { type: 'array' });
      const firstSheetName = workbook.SheetNames[0];
      if (!firstSheetName) {
        setFileError('Selected Excel workbook has no sheets.');
        return;
      }
      text = XLSX.utils.sheet_to_csv(workbook.Sheets[firstSheetName]!);
    } else {
      text = await file.text();
    }

    if (!text.trim()) {
      setFileError('Selected file is empty.');
      setFileName(null);
      setCsvContent('');
      setSourceHeaders([]);
      setColumnMapping({});
      return;
    }

    const detectedHeaders = extractFirstLineHeaders(text);
    const initialMapping: Record<string, string> = {};
    for (const h of detectedHeaders) {
      initialMapping[h] = autoMapHeader(h);
    }

    setFileName(file.name);
    setCsvContent(text);
    setSourceHeaders(detectedHeaders);
    setColumnMapping(initialMapping);
  };

  const handlePreview = async () => {
    if (!csvContent) {
      setFileError('Select a CSV file before running preview.');
      return;
    }
    setLoadingPreview(true);
    setFileError(null);
    setCommitResult(null);
    try {
      const result = await previewProductImport({
        ...(selectedClientId ? { clientId: selectedClientId } : {}),
        mode: importMode,
        ...(sourceHeaders.length > 0 ? { columnMapping } : {}),
        csvContent,
      });
      setPreview(result);
    } catch (err: unknown) {
      setPreview(null);
      setFileError(
        err instanceof ApiClientError || err instanceof Error
          ? err.message
          : 'Failed to preview CSV import.',
      );
    } finally {
      setLoadingPreview(false);
    }
  };

  const handleCommit = async () => {
    if (!preview || !preview.eligibleForCommit) return;
    setCommitting(true);
    setFileError(null);
    try {
      const result = await commitProductImport({
        ...(selectedClientId ? { clientId: selectedClientId } : {}),
        mode: importMode,
        ...(sourceHeaders.length > 0 ? { columnMapping } : {}),
        csvContent,
        previewHash: preview.previewHash,
      });
      setCommitResult(result);
      pushToast({
        tone: 'success',
        title: 'Product import committed',
        description: `Created ${result.productsCreated}, updated ${result.productsUpdated ?? 0}, unchanged ${result.productsUnchanged ?? 0}, UOMs +${result.uomsCreated}, barcodes +${result.barcodesCreated}.`,
      });
      onImported();
    } catch (err: unknown) {
      setFileError(
        err instanceof ApiClientError || err instanceof Error
          ? err.message
          : 'Failed to commit CSV import.',
      );
    } finally {
      setCommitting(false);
    }
  };

  return (
    <Drawer open={open} title="Import Products (CSV)" onClose={handleClose}>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-3)' }}>
        <p style={{ margin: 0, fontSize: 'var(--text-xs)', color: 'var(--color-text-secondary)' }}>
          Upload a UTF-8 CSV (max 2 MiB, 1,000 rows). Required columns: <code>skuCode</code>,{' '}
          <code>name</code> (plus <code>clientCode</code> if no client is selected below).
        </p>

        <FormField
          id="import-mode"
          label="Import Mode"
          helperText={
            importMode === 'create_only'
              ? 'Mode A (Create Only): creates new SKUs and rejects/skips existing SKUs without overwriting.'
              : 'Mode B (Create & Update): creates new SKUs and updates existing SKUs matched by client + skuCode (empty cells are preserved).'
          }
        >
          <Select
            id="import-mode"
            value={importMode}
            onChange={(e) => {
              setImportMode(e.target.value as ProductImportMode);
              setPreview(null);
              setCommitResult(null);
            }}
            options={[
              { value: 'create_only', label: 'Mode A — Create Only' },
              { value: 'create_and_update', label: 'Mode B — Create & Update (Upsert)' },
            ]}
          />
        </FormField>

        <FormField
          id="import-client"
          label="Target Client (Optional if CSV has clientCode)"
          helperText="If selected, all CSV rows are scoped to this client."
        >
          <Select
            id="import-client"
            value={selectedClientId}
            onChange={(e) => {
              setSelectedClientId(e.target.value);
              setPreview(null);
              setCommitResult(null);
            }}
            options={[
              { value: '', label: 'Use clientCode column in CSV' },
              ...clients
                .filter((c) => c.status !== 'offboarded')
                .map((c) => ({ value: c.id, label: `${c.code} — ${c.displayName}` })),
            ]}
          />
        </FormField>

        <FormField id="import-csv-file" label="CSV or Excel File (.csv, .xlsx, .xls)" required>
          <input
            id="import-csv-file"
            type="file"
            accept=".csv,.xlsx,.xls,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-excel"
            onChange={(e) => void handleFileChange(e)}
            style={{ fontSize: 'var(--text-sm)' }}
          />
        </FormField>

        {sourceHeaders.length > 0 ? (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-1)', padding: 'var(--space-2)', border: '1px solid var(--color-border)', borderRadius: 'var(--radius-md)' }}>
            <div style={{ fontSize: 'var(--text-xs)', fontWeight: 600 }}>
              Map Columns ({sourceHeaders.length} detected)
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 'var(--space-2)', maxHeight: '200px', overflowY: 'auto' }}>
              {sourceHeaders.map((hdr) => (
                <div key={hdr} style={{ display: 'flex', flexDirection: 'column', gap: '2px' }}>
                  <span style={{ fontSize: 'var(--text-xs)', fontFamily: 'var(--font-mono)', color: 'var(--color-text-secondary)' }}>
                    {hdr}
                  </span>
                  <Select
                    aria-label={`Map column ${hdr}`}
                    value={columnMapping[hdr] ?? '__IGNORE__'}
                    onChange={(e) => {
                      const val = e.target.value;
                      setColumnMapping((prev) => ({ ...prev, [hdr]: val }));
                      setPreview(null);
                      setCommitResult(null);
                    }}
                    options={TARGET_FIELD_OPTIONS}
                  />
                </div>
              ))}
            </div>
          </div>
        ) : null}

        {fileName ? (
          <div style={{ fontSize: 'var(--text-xs)', color: 'var(--color-text-secondary)' }}>
            Selected: <strong>{fileName}</strong>
          </div>
        ) : null}

        {fileError ? (
          <Alert tone="danger" title="Import error">
            {fileError}
          </Alert>
        ) : null}

        {preview ? (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-2)' }}>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 'var(--space-2)' }}>
              <StatusBadge tone="neutral" withDot={false}>
                {`Total Rows: ${preview.totalRows}`}
              </StatusBadge>
              <StatusBadge tone="success" withDot={false}>
                {`Valid: ${preview.validRows}`}
              </StatusBadge>
              <StatusBadge tone={preview.invalidRows > 0 ? 'danger' : 'neutral'} withDot={false}>
                {`Invalid: ${preview.invalidRows}`}
              </StatusBadge>
              <StatusBadge tone={preview.warningCount > 0 ? 'warning' : 'neutral'} withDot={false}>
                {`Warnings: ${preview.warningCount}`}
              </StatusBadge>
              <StatusBadge tone="info" withDot={false}>
                {`SKUs: ${preview.productCount}`}
              </StatusBadge>
            </div>

            {preview.clientSummaries && preview.clientSummaries.length > 0 ? (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-1)', padding: 'var(--space-2)', border: '1px solid var(--color-border)', borderRadius: 'var(--radius-md)' }}>
                <div style={{ fontSize: 'var(--text-xs)', fontWeight: 600, color: 'var(--color-text-primary)' }}>
                  Client-Wise Breakdown ({preview.clientSummaries.length})
                </div>
                {preview.clientSummaries.map((cs) => (
                  <div
                    key={`${cs.clientCode}-${cs.clientId ?? 'none'}`}
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      fontSize: 'var(--text-xs)',
                      padding: '4px 0',
                      borderTop: '1px solid var(--color-border-subtle, #f1f5f9)',
                    }}
                  >
                    <div>
                      <strong>{cs.clientName}</strong>{' '}
                      <span style={{ color: 'var(--color-text-secondary)' }}>({cs.clientCode})</span>
                    </div>
                    <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
                      <span>Total: {cs.totalProducts}</span>
                      <span>New: {cs.newProducts}</span>
                      <span>Existing: {cs.existingProducts}</span>
                      {importMode === 'create_and_update' ? (
                        <>
                          <span>Updated: {cs.updatedProducts}</span>
                          <span>Unchanged: {cs.unchangedProducts}</span>
                        </>
                      ) : null}
                      {cs.errorCount > 0 ? (
                        <span style={{ color: 'var(--color-danger-text, #b91c1c)' }}>
                          Errors: {cs.errorCount}
                        </span>
                      ) : null}
                    </div>
                  </div>
                ))}
              </div>
            ) : null}

            {importMode === 'create_and_update' &&
            preview.rows.some((r) => r.action === 'update' && (r.fieldChanges?.length ?? 0) > 0) ? (
              <Alert tone="info" title="Planned Product Updates">
                <ul style={{ margin: '4px 0 0 16px', padding: 0, fontSize: 'var(--text-xs)' }}>
                  {preview.rows
                    .filter((r) => r.action === 'update' && (r.fieldChanges?.length ?? 0) > 0)
                    .slice(0, 15)
                    .map((r) => (
                      <li key={`upd-${r.rowNumber}-${r.skuCode}`}>
                        <strong>{r.clientCode} / {r.skuCode}</strong>:{' '}
                        {r.fieldChanges!
                          .map((fc) => `${fc.field}: ${fc.from ?? '—'} → ${fc.to ?? '—'}`)
                          .join(', ')}
                      </li>
                    ))}
                </ul>
              </Alert>
            ) : null}

            {preview.errors.length > 0 ? (
              <Alert tone="danger" title={`Validation Errors (${preview.errors.length})`}>
                <ul style={{ margin: '4px 0 0 16px', padding: 0, fontSize: 'var(--text-xs)' }}>
                  {preview.errors.slice(0, 15).map((err, idx) => (
                    <li key={`${err.rowNumber}-${err.code}-${idx}`}>
                      Row {err.rowNumber}
                      {err.skuCode ? ` (${err.skuCode})` : ''}
                      {err.field ? ` [${err.field}]` : ''}: {err.message}
                    </li>
                  ))}
                  {preview.errors.length > 15 ? (
                    <li>…and {preview.errors.length - 15} more error(s).</li>
                  ) : null}
                </ul>
              </Alert>
            ) : null}

            {preview.warnings.length > 0 ? (
              <Alert tone="warning" title={`Cross-Client & Catalog Warnings (${preview.warnings.length})`}>
                <ul style={{ margin: '4px 0 0 16px', padding: 0, fontSize: 'var(--text-xs)' }}>
                  {preview.warnings.slice(0, 10).map((warn, idx) => (
                    <li key={`${warn.rowNumber}-${warn.code}-${idx}`}>
                      Row {warn.rowNumber}
                      {warn.skuCode ? ` (${warn.skuCode})` : ''}: {warn.message}
                    </li>
                  ))}
                </ul>
              </Alert>
            ) : null}
          </div>
        ) : null}

        {commitResult ? (
          <Alert tone="success" title="Import Committed">
            <div>
              Created <strong>{commitResult.productsCreated}</strong>, updated{' '}
              <strong>{commitResult.productsUpdated ?? 0}</strong>, unchanged{' '}
              <strong>{commitResult.productsUnchanged ?? 0}</strong> product(s),{' '}
              <strong>{commitResult.uomsCreated}</strong> UOM(s), and{' '}
              <strong>{commitResult.barcodesCreated}</strong> barcode(s).
            </div>
            <div style={{ marginTop: '6px' }}>
              <Button
                size="sm"
                variant="secondary"
                onClick={() => {
                  const report = {
                    importRef: commitResult.importRef,
                    mode: commitResult.mode,
                    committedAt: new Date().toISOString(),
                    summary: commitResult,
                    clientSummaries: preview?.clientSummaries ?? [],
                    rows: preview?.rows ?? [],
                  };
                  const blob = new Blob([JSON.stringify(report, null, 2)], { type: 'application/json' });
                  const url = URL.createObjectURL(blob);
                  const a = document.createElement('a');
                  a.href = url;
                  a.download = `wh03-import-report-${commitResult.importRef.slice(0, 8)}.json`;
                  a.click();
                  URL.revokeObjectURL(url);
                }}
              >
                Download Import Report
              </Button>
            </div>
          </Alert>
        ) : null}

        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 'var(--space-2)' }}>
          <Button variant="secondary" onClick={handleClose}>
            Close
          </Button>
          <Button
            variant="secondary"
            disabled={!csvContent || loadingPreview || committing}
            loading={loadingPreview}
            onClick={() => void handlePreview()}
          >
            Preview Import
          </Button>
          <Button
            variant="primary"
            disabled={!preview?.eligibleForCommit || committing || Boolean(commitResult)}
            loading={committing}
            onClick={() => void handleCommit()}
          >
            Confirm &amp; Commit Import
          </Button>
        </div>
      </div>
    </Drawer>
  );
}
