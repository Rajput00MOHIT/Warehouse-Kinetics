import { useRef, useState, type ChangeEvent } from 'react';
import { ImagePlus, Trash2, UploadCloud } from 'lucide-react';

export function DamageEmptyIllustration({ size = 84 }: { size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 96 96"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
    >
      <circle cx="48" cy="48" r="44" fill="#EEF2FF" />
      <rect x="22" y="34" width="42" height="34" rx="6" fill="#FFFFFF" stroke="#6366F1" strokeWidth="2.5" />
      <path d="M22 44H64" stroke="#C7D2FE" strokeWidth="2" />
      <path d="M38 34V44" stroke="#6366F1" strokeWidth="2" />
      <path d="M48 34V44" stroke="#6366F1" strokeWidth="2" />
      <circle cx="65" cy="60" r="15" fill="#ECFDF5" stroke="#10B981" strokeWidth="2.5" />
      <path
        d="M59 60L63 64L71 56"
        stroke="#059669"
        strokeWidth="2.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export function WarehouseEmptyIllustration({ size = 84 }: { size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 96 96"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
    >
      <circle cx="48" cy="48" r="44" fill="#F1F5F9" />
      <path d="M18 42L48 22L78 42V72H18V42Z" fill="#FFFFFF" stroke="#3B82F6" strokeWidth="2.5" strokeLinejoin="round" />
      <rect x="33" y="48" width="30" height="24" rx="2" fill="#EFF6FF" stroke="#93C5FD" strokeWidth="2" />
      <path d="M33 56H63M33 64H63" stroke="#93C5FD" strokeWidth="2" />
    </svg>
  );
}

export function InventoryEmptyIllustration({ size = 84 }: { size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 96 96"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
    >
      <circle cx="48" cy="48" r="44" fill="#FEF3C7" />
      <rect x="24" y="28" width="22" height="20" rx="4" fill="#FFFFFF" stroke="#D97706" strokeWidth="2.5" />
      <rect x="50" y="28" width="22" height="20" rx="4" fill="#FFFFFF" stroke="#D97706" strokeWidth="2.5" />
      <rect x="24" y="52" width="48" height="18" rx="4" fill="#FFFFFF" stroke="#B45309" strokeWidth="2.5" />
      <path d="M32 61H52" stroke="#F59E0B" strokeWidth="2.5" strokeLinecap="round" />
    </svg>
  );
}

export interface LocalAssetItem {
  id: string;
  name: string;
  sizeBytes: number;
  previewUrl: string;
  file: File;
}

export interface MediaAssetPickerProps {
  label?: string;
  accept?: string;
  maxFiles?: number;
  assets: LocalAssetItem[];
  onChange: (next: LocalAssetItem[]) => void;
}

export function MediaAssetPicker({
  label = 'Add Images / Visual Assets',
  accept = 'image/png,image/jpeg,image/webp,image/gif',
  maxFiles = 6,
  assets,
  onChange,
}: MediaAssetPickerProps) {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [error, setError] = useState<string | null>(null);

  function handleFiles(e: ChangeEvent<HTMLInputElement>) {
    const files = Array.from(e.target.files ?? []);
    if (files.length === 0) return;
    setError(null);
    const remaining = maxFiles - assets.length;
    if (files.length > remaining) {
      setError(`Maximum ${maxFiles} images allowed.`);
    }
    const accepted = files.slice(0, Math.max(0, remaining)).map((file) => ({
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      name: file.name,
      sizeBytes: file.size,
      previewUrl: URL.createObjectURL(file),
      file,
    }));
    onChange([...assets, ...accepted]);
    e.target.value = '';
  }

  function handleRemove(id: string) {
    const target = assets.find((a) => a.id === id);
    if (target) URL.revokeObjectURL(target.previewUrl);
    onChange(assets.filter((a) => a.id !== id));
  }

  return (
    <div>
      <div
        role="button"
        tabIndex={0}
        className="wk-asset-dropzone"
        onClick={() => inputRef.current?.click()}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            inputRef.current?.click();
          }
        }}
      >
        <input
          ref={inputRef}
          type="file"
          accept={accept}
          multiple
          style={{ display: 'none' }}
          onChange={handleFiles}
        />
        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 6 }}>
          <UploadCloud size={22} style={{ color: 'var(--color-primary)' }} aria-hidden="true" />
          <div style={{ fontSize: 13, fontWeight: 600, color: '#0f172a' }}>{label}</div>
          <div style={{ fontSize: 11.5, color: '#64748b', display: 'flex', alignItems: 'center', gap: 4 }}>
            <ImagePlus size={13} aria-hidden="true" />
            <span>PNG, JPG, WebP up to {maxFiles} assets</span>
          </div>
        </div>
      </div>

      {error ? (
        <div style={{ marginTop: 6, fontSize: 12, color: 'var(--color-danger)' }}>{error}</div>
      ) : null}

      {assets.length > 0 ? (
        <div className="wk-asset-grid">
          {assets.map((asset) => (
            <div key={asset.id} className="wk-asset-thumb">
              <img src={asset.previewUrl} alt={asset.name} />
              <button
                type="button"
                className="wk-asset-thumb__remove"
                onClick={() => handleRemove(asset.id)}
                aria-label={`Remove ${asset.name}`}
              >
                <Trash2 size={12} />
              </button>
              <div className="wk-asset-thumb__meta" title={asset.name}>
                {asset.name}
              </div>
            </div>
          ))}
        </div>
      ) : null}
    </div>
  );
}
