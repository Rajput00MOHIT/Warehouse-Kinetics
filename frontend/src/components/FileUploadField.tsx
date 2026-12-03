import { useRef, useState, type ChangeEvent } from 'react';
import { Button } from '@ops/ui';
import { Upload } from 'lucide-react';
import { uploadBinaryFile, type StoredFileRecord } from '../services/filesClient.js';

interface FileUploadFieldProps {
  entityType: 'product_media' | 'damage_evidence' | 'rma_evidence' | 'client_document' | 'receiving_photo' | 'operational_attachment';
  entityId?: string;
  clientId?: string;
  warehouseId?: string;
  accept?: string;
  label?: string;
  onUploaded: (record: StoredFileRecord) => void;
}

export function FileUploadField({
  entityType,
  entityId,
  clientId,
  warehouseId,
  accept = 'image/png,image/jpeg,image/webp,application/pdf',
  label = 'Upload File',
  onUploaded,
}: FileUploadFieldProps) {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [lastFile, setLastFile] = useState<StoredFileRecord | null>(null);

  async function handleFileChange(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      setUploading(true);
      setError(null);
      const record = await uploadBinaryFile({
        file,
        entityType,
        ...(entityId ? { entityId } : {}),
        ...(clientId ? { clientId } : {}),
        ...(warehouseId ? { warehouseId } : {}),
      });
      setLastFile(record);
      onUploaded(record);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'File upload failed');
    } finally {
      setUploading(false);
      if (inputRef.current) inputRef.current.value = '';
    }
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.35rem' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
        <input
          ref={inputRef}
          type="file"
          accept={accept}
          style={{ display: 'none' }}
          onChange={(e) => void handleFileChange(e)}
        />
        <Button
          type="button"
          size="sm"
          variant="secondary"
          leftIcon={<Upload size={14} />}
          loading={uploading}
          onClick={() => inputRef.current?.click()}
        >
          {uploading ? 'Uploading...' : label}
        </Button>
        {lastFile && (
          <span style={{ fontSize: 'var(--text-xs)', color: 'var(--color-text-muted)' }}>
            Uploaded: {lastFile.sanitizedFilename} ({Math.ceil(lastFile.sizeBytes / 1024)} KB)
          </span>
        )}
      </div>
      {error && (
        <span style={{ fontSize: 'var(--text-xs)', color: 'var(--color-danger, #dc2626)' }}>
          {error}
        </span>
      )}
    </div>
  );
}
