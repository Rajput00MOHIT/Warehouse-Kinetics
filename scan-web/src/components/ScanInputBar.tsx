import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Camera, ScanBarcode, X } from 'lucide-react';
import { Alert, Button } from '@ops/ui';
import { triggerScanFeedback } from '../utils/scanFeedback.js';
import { CameraScanner } from './CameraScanner.js';

export interface ScanFeedback {
  tone: 'success' | 'danger' | 'info';
  message: string;
}

export interface ScanInputBarProps {
  id: string;
  label: string;
  placeholder: string;
  busy?: boolean;
  autoFocus?: boolean;
  feedback?: ScanFeedback | null;
  submitLabel?: string;
  allowCamera?: boolean;
  onScan: (value: string) => Promise<void> | void;
}

export function ScanInputBar({
  id,
  label,
  placeholder,
  busy = false,
  autoFocus = true,
  feedback = null,
  submitLabel = 'Scan',
  allowCamera = true,
  onScan,
}: ScanInputBarProps) {
  const [value, setValue] = useState('');
  const [cameraOpen, setCameraOpen] = useState(false);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const lastSubmitRef = useRef<{ value: string; at: number } | null>(null);

  useEffect(() => {
    if (autoFocus && !busy && !cameraOpen) {
      inputRef.current?.focus();
    }
  }, [autoFocus, busy, cameraOpen]);

  useEffect(() => {
    if (feedback) {
      triggerScanFeedback(feedback.tone);
    }
  }, [feedback]);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    const trimmed = value.trim();
    if (!trimmed || busy) return;
    const now = Date.now();
    if (
      lastSubmitRef.current &&
      lastSubmitRef.current.value === trimmed &&
      now - lastSubmitRef.current.at < 250
    ) {
      setValue('');
      return;
    }
    lastSubmitRef.current = { value: trimmed, at: now };
    await onScan(trimmed);
    setValue('');
    inputRef.current?.focus();
  }

  async function handleCameraScan(scannedValue: string) {
    setCameraOpen(false);
    await onScan(scannedValue);
    setValue('');
    inputRef.current?.focus();
  }

  return (
    <div className="scan-input-wrapper">
      {allowCamera && cameraOpen ? (
        <CameraScanner
          onScan={(val) => void handleCameraScan(val)}
          onClose={() => setCameraOpen(false)}
        />
      ) : null}

      <form className="scan-input-bar" onSubmit={(e) => void handleSubmit(e)}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <label
            htmlFor={id}
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 'var(--space-2)',
              fontSize: 'var(--text-sm)',
              fontWeight: 700,
              color: 'var(--color-text-primary)',
            }}
          >
            <ScanBarcode size={18} aria-hidden="true" />
            <span>{label}</span>
          </label>

          {allowCamera ? (
            <Button
              type="button"
              variant={cameraOpen ? 'primary' : 'secondary'}
              size="sm"
              onClick={() => setCameraOpen((prev) => !prev)}
              aria-label={cameraOpen ? 'Close camera scanner' : 'Scan with camera'}
              style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-1)' }}
            >
              <Camera size={16} aria-hidden="true" />
              <span>{cameraOpen ? 'Close Camera' : 'Camera'}</span>
            </Button>
          ) : null}
        </div>

        <div className="scan-input-row">
          <input
            ref={inputRef}
            id={id}
            type="text"
            className="scan-input-field"
            value={value}
            onChange={(e) => setValue(e.target.value)}
            placeholder={placeholder}
            autoComplete="off"
            autoCapitalize="characters"
            enterKeyHint="go"
            disabled={busy}
          />
          {value ? (
            <Button
              type="button"
              variant="ghost"
              onClick={() => {
                setValue('');
                inputRef.current?.focus();
              }}
              aria-label="Clear scan input"
              style={{ minHeight: 48, minWidth: 48 }}
            >
              <X size={18} />
            </Button>
          ) : null}
          <Button
            type="submit"
            variant="primary"
            loading={busy}
            disabled={!value.trim()}
            style={{ minHeight: 48, paddingLeft: 'var(--space-4)', paddingRight: 'var(--space-4)' }}
          >
            {submitLabel}
          </Button>
        </div>

        {feedback ? <Alert tone={feedback.tone}>{feedback.message}</Alert> : null}
      </form>
    </div>
  );
}
