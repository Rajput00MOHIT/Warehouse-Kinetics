import { useState, type ChangeEvent } from 'react';
import {
  PRODUCT_IMPORT_MAX_BYTES,
  type Client,
  type ProductImportCommitResult,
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
  const [fileName, setFileName] = useState<string | null>(null);
  const [csvContent, setCsvContent] = useState('');
  const [fileError, setFileError] = useState<string | null>(null);
  const [preview, setPreview] = useState<ProductImportPreviewResult | null>(null);
  const [commitResult, setCommitResult] = useState<ProductImportCommitResult | null>(null);
  const [loadingPreview, setLoadingPreview] = useState(false);
  const [committing, setCommitting] = useState(false);

  const resetState = () => {
    setFileName(null);
    setCsvContent('');
    setFileError(null);
    setPreview(null);
    setCommitResult(null);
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

    const isCsv =
      file.name.toLowerCase().endsWith('.csv') ||
      file.type === 'text/csv' ||
      file.type === 'application/vnd.ms-excel';
    if (!isCsv) {
      setFileError('Select a valid .csv file.');
      setFileName(null);
      setCsvContent('');
      return;
    }
    if (file.size > PRODUCT_IMPORT_MAX_BYTES) {
      setFileError(`File size exceeds maximum limit of 2 MiB (${PRODUCT_IMPORT_MAX_BYTES} bytes).`);
      setFileName(null);
      setCsvContent('');
      return;
    }

    const text = await file.text();
    if (!text.trim()) {
      setFileError('Selected CSV file is empty.');
      setFileName(null);
      setCsvContent('');
      return;
    }

    setFileName(file.name);
    setCsvContent(text);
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
        csvContent,
        previewHash: preview.previewHash,
      });
      setCommitResult(result);
      pushToast({
        tone: 'success',
        title: 'Product import committed',
        description: `Created ${result.productsCreated} products, ${result.uomsCreated} UOMs, and ${result.barcodesCreated} barcodes.`,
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

        <FormField id="import-csv-file" label="CSV File" required>
          <input
            id="import-csv-file"
            type="file"
            accept=".csv,text/csv"
            onChange={(e) => void handleFileChange(e)}
            style={{ fontSize: 'var(--text-sm)' }}
          />
        </FormField>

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
            Created <strong>{commitResult.productsCreated}</strong> product(s),{' '}
            <strong>{commitResult.uomsCreated}</strong> UOM(s), and{' '}
            <strong>{commitResult.barcodesCreated}</strong> barcode(s).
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
            Commit Import
          </Button>
        </div>
      </div>
    </Drawer>
  );
}
