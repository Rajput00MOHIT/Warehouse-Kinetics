import { cn } from '../utils/cn.js';

export type StatusTone = 'neutral' | 'success' | 'warning' | 'danger' | 'info';

export interface StatusBadgeProps {
  tone?: StatusTone;
  withDot?: boolean;
  children: string;
  className?: string;
}

export function StatusBadge({
  tone = 'neutral',
  withDot = true,
  children,
  className,
}: StatusBadgeProps) {
  return (
    <span className={cn('ops-badge', `ops-badge--${tone}`, className)}>
      {withDot ? <span className="ops-badge-dot" aria-hidden="true" /> : null}
      <span>{children}</span>
    </span>
  );
}

export function Divider({ className }: { className?: string }) {
  return <hr className={cn('ops-divider', className)} />;
}

export function Skeleton({
  width = '100%',
  height = 16,
  className,
}: {
  width?: string | number;
  height?: string | number;
  className?: string;
}) {
  return <span className={cn('ops-skeleton', className)} style={{ width, height }} />;
}

export function Avatar({ initials, label }: { initials: string; label: string }) {
  return (
    <span className="ops-avatar" aria-label={label} title={label}>
      {initials}
    </span>
  );
}
