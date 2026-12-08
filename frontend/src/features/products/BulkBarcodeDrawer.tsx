import { useState, type ChangeEvent } from 'react';
import * as XLSX from 'xlsx';
import {
  PRODUCT_IMPORT_MAX_BYTES,
  type BulkBarcodeCommitResult,
  type BulkBarcodeImportMode,
  type BulkBarcodePreviewResult,
  type Client,
} from '@ops/contracts';
import { Alert, Button, Drawer, FormField, Select, StatusBadge, useToast } from '@ops/ui';
import { ApiClientError } from '../../services/apiClient.js';
import { commitBulkBarcodeImport, previewBulkBarcodeImport } from '../../services/wh03Client.js';

interface BulkBarcodeDrawerProps {
  open: boolean;
  clients: Client[];
  onClose: () => void;
  onImported: () => void;
}

export function BulkBarcodeDrawer({ open, clients, onClose, onImported }: BulkBarcodeDrawerProps) {
  const { pushToast } = useToast();
  const [selectedClientId, setSelectedClientId] = useState('');
  const [mode, setMode] = useState<BulkBarcodeImportMode>('add_only');
  const [fileName, setFileName] = useState<string | null>(null);
  const [csvContent, setCsvContent] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const [preview, setPreview] = useState<BulkBarcodePreviewResult | null>(null);
  const [commitResult, setCommitResult] = useState<BulkBarcodeCommitResult | null>(null);
  const [busy, setBusy] = useState(false);

  const handleClose = () => {
    setFileName(null);
    setCsvContent('');
    setErr(null);
    setPreview(null);
    setCommitResult(null);
    onClose();
  };

  const handleFile = async (e: ChangeEvent<HTMLInputElement>) => {
    setErr(null);
    setPreview(null);
    setCommitResult(null);
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > PRODUCT_IMPORT_MAX_BYTES) {
      setErr('File exceeds 2 MiB limit.');
      return;
    }
    const lower = file.name.toLowerCase();
    let text = '';
    if (lower.endsWith('.xlsx') || lower.endsWith('.xls')) {
      const wb = XLSX.read(await file.arrayBuffer(), { type: 'array' });
      const first = wb.SheetNames[0];
      if (!first) {
        setErr('Workbook has no sheets.');
        return;
      }
      text = XLSX.utils.sheet_to_csv(wb.Sheets[first]!);
    } else {
      text = await file.text();
    }
    setFileName(file.name);
    setCsvContent(text);
  };

  const handlePreview = async () => {
    if (!csvContent) return;
    setBusy(true);
    setErr(null);
    try {
      const res = await previewBulkBarcodeImport({
        ...(selectedClientId ? { clientId: selectedClientId } : {}),
        mode,
        csvContent,
      });
      setPreview(res);
    } catch (e) {
      setErr(e instanceof ApiClientError || e instanceof Error ? e.message : 'Preview failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleCommit = async () => {
    if (!preview?.eligibleForCommit) return;
    setBusy(true);
    setErr(null);
    try {
      const res = await commitBulkBarcodeImport({
        ...(selectedClientId ? { clientId: selectedClientId } : {}),
        mode,
        csvContent,
        previewHash: preview.previewHash,
      });
      setCommitResult(res);
      pushToast({
        tone: 'success',
        title: 'Barcodes imported',
        description: `Added ${res.barcodesCreated}, updated primaries ${res.primariesUpdated}, skipped ${res.skippedCount}.`,
      });
      onImported();
    } catch (e) {
      setErr(e instanceof ApiClientError || e instanceof Error ? e.message : 'Commit failed.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Drawer open={open} title="Bulk Barcode Mapping (CSV / Excel)" onClose={handleClose}>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-3)' }}>
        <p style={{ margin: 0, fontSize: 'var(--text-xs)', color: 'var(--color-text-secondary)' }}>
          Columns: <code>skuCode</code>, <code>barcodeValue</code>, optional <code>clientCode</code>, <code>uomCode</code>, <code>barcodeType</code>, <code>isPrimaryBarcode</code>.
        </p>

        <FormField id="bc-imp-mode" label="Mode">
          <Select
            id="bc-imp-mode"
            value={mode}
            onChange={(e) => {
              setMode(e.target.value as BulkBarcodeImportMode);
              setPreview(null);
            }}
            options={[
              { value: 'add_only', label: 'Add New Barcodes Only' },
              { value: 'upsert_primary', label: 'Add & Promote Primary per UOM' },
            ]}
          />
        </FormField>

        <FormField id="bc-imp-client" label="Target Client (Optional if CSV has clientCode)">
          <Select
            id="bc-imp-client"
            value={selectedClientId}
            onChange={(e) => {
              setSelectedClientId(e.target.value);
              setPreview(null);
            }}
            options={[
              { value: '', label: 'Use clientCode column in CSV' },
              ...clients.filter((c) => c.status !== 'offboarded').map((c) => ({ value: c.id, label: `${c.code} — ${c.displayName}` })),
            ]}
          />
        </FormField>

        <FormField id="bc-imp-file" label="CSV / Excel File" required>
          <input id="bc-imp-file" type="file" accept=".csv,.xlsx,.xls,text/csv" onChange={(e) => void handleFile(e)} />
        </FormField>

        {fileName ? <div style={{ fontSize: 'var(--text-xs)' }}>Selected: <strong>{fileName}</strong></div> : null}
        {err ? <Alert tone="danger" title="Barcode Import Error">{err}</Alert> : null}

        {preview ? (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-2)' }}>
            <div style={{ display: 'flex', gap: 'var(--space-2)', flexWrap: 'wrap' }}>
              <StatusBadge tone="neutral">{`Rows: ${preview.totalRows}`}</StatusBadge>
              <StatusBadge tone="success">{`Valid: ${preview.validRows}`}</StatusBadge>
              <StatusBadge tone={preview.invalidRows > 0 ? 'danger' : 'neutral'}>{`Invalid: ${preview.invalidRows}`}</StatusBadge>
            </div>
            {preview.errors.length > 0 ? (
              <Alert tone="danger" title={`Errors (${preview.errors.length})`}>
                <ul style={{ margin: '4px 0 0 16px', padding: 0, fontSize: 'var(--text-xs)' }}>
                  {preview.errors.slice(0, 12).map((e, i) => (
                    <li key={i}>Row {e.rowNumber}: {e.message}</li>
                  ))}
                </ul>
              </Alert>
            ) : null}
          </div>
        ) : null}

        {commitResult ? (
          <Alert tone="success" title="Barcodes Committed">
            Added <strong>{commitResult.barcodesCreated}</strong>, promoted <strong>{commitResult.primariesUpdated}</strong> primary, skipped <strong>{commitResult.skippedCount}</strong>.
          </Alert>
        ) : null}

        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 'var(--space-2)' }}>
          <Button variant="secondary" onClick={handleClose}>Close</Button>
          <Button variant="secondary" disabled={!csvContent || busy} onClick={() => void handlePreview()}>Preview</Button>
          <Button variant="primary" disabled={!preview?.eligibleForCommit || busy || Boolean(commitResult)} onClick={() => void handleCommit()}>Confirm &amp; Save</Button>
        </div>
      </div>
    </Drawer>
  );
}
