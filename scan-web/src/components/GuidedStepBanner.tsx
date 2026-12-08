export type GuidedScanInputType =
  | 'location'
  | 'sku'
  | 'lpn'
  | 'serial'
  | 'quantity'
  | 'confirm';

export interface GuidedScanStep {
  stepNumber: number;
  totalSteps: number;
  title: string;
  instruction: string;
  expectedInput: GuidedScanInputType;
}

const INPUT_BADGE_LABELS: Record<GuidedScanInputType, string> = {
  location: 'Scan Bin / Location',
  sku: 'Scan SKU / Barcode',
  lpn: 'Scan LPN / Carton',
  serial: 'Scan Serial',
  quantity: 'Enter Quantity',
  confirm: 'Confirm Step',
};

export function resolveWorkCategoryRoute(workCategory?: string | null): string {
  const cat = (workCategory ?? '').toLowerCase();
  if (cat.includes('pick')) return '/picking';
  if (cat.includes('pack')) return '/packing';
  if (cat.includes('putaway')) return '/putaway';
  if (cat.includes('receiv') || cat.includes('inbound')) return '/receiving';
  if (cat.includes('cycle') || cat.includes('count')) return '/cycle-counts';
  if (cat.includes('return') || cat.includes('rma')) return '/returns';
  if (cat.includes('dispatch') || cat.includes('ship')) return '/dispatch';
  if (cat.includes('move') || cat.includes('replenish')) return '/movements';
  return '/receiving';
}

export function GuidedStepBanner({ step }: { step: GuidedScanStep }) {
  return (
    <div
      role="status"
      aria-live="polite"
      style={{
        padding: 'var(--space-3)',
        borderRadius: 'var(--radius-md)',
        border: '1px solid var(--color-border)',
        backgroundColor: 'var(--color-surface-subtle, var(--color-surface))',
        display: 'flex',
        flexDirection: 'column',
        gap: 'var(--space-1)',
      }}
    >
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 'var(--space-2)',
        }}
      >
        <span style={{ fontSize: 'var(--text-xs)', fontWeight: 700, color: 'var(--color-primary)' }}>
          Step {step.stepNumber} of {step.totalSteps} · {step.title}
        </span>
        <span
          style={{
            fontSize: 'var(--text-xs)',
            fontWeight: 600,
            padding: '2px 8px',
            borderRadius: 'var(--radius-sm)',
            backgroundColor: 'var(--color-primary)',
            color: '#fff',
          }}
        >
          {INPUT_BADGE_LABELS[step.expectedInput]}
        </span>
      </div>
      <div style={{ fontSize: 'var(--text-xs)', color: 'var(--color-text-secondary)' }}>
        {step.instruction}
      </div>
    </div>
  );
}
