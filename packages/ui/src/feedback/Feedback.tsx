import type { ReactNode } from 'react';
import { AlertCircle, CheckCircle2, Info, Inbox, Loader2, TriangleAlert } from 'lucide-react';
import { cn } from '../utils/cn.js';
import { Button } from '../primitives/Button.js';

export type AlertTone = 'info' | 'success' | 'warning' | 'danger';

const alertIcons: Record<AlertTone, ReactNode> = {
  info: <Info size={16} />,
  success: <CheckCircle2 size={16} />,
  warning: <TriangleAlert size={16} />,
  danger: <AlertCircle size={16} />,
};

export interface AlertProps {
  tone?: AlertTone;
  title?: string;
  children: ReactNode;
  className?: string;
}

export function Alert({ tone = 'info', title, children, className }: AlertProps) {
  return (
    <div role="status" className={cn('ops-alert', `ops-alert--${tone}`, className)}>
      <span aria-hidden="true" style={{ flexShrink: 0, marginTop: 2 }}>
        {alertIcons[tone]}
      </span>
      <div>
        {title ? <div className="ops-alert-title">{title}</div> : null}
        <div>{children}</div>
      </div>
    </div>
  );
}

export interface StateBoxProps {
  title: string;
  description: string;
  icon?: ReactNode;
  actionLabel?: string;
  onAction?: () => void;
}

export function EmptyState({ title, description, icon, actionLabel, onAction }: StateBoxProps) {
  return (
    <div className="ops-state-box">
      <div className="ops-state-icon" aria-hidden="true">
        {icon ?? <Inbox size={28} />}
      </div>
      <h3 className="ops-state-title">{title}</h3>
      <p className="ops-state-desc">{description}</p>
      {actionLabel && onAction ? (
        <Button variant="secondary" size="sm" onClick={onAction}>
          {actionLabel}
        </Button>
      ) : null}
    </div>
  );
}

export function LoadingState({ message = 'Loading data...' }: { message?: string }) {
  return (
    <div className="ops-state-box" role="status" aria-live="polite">
      <Loader2 size={24} className="ops-spin ops-state-icon" aria-hidden="true" />
      <p className="ops-state-desc">{message}</p>
    </div>
  );
}

export function ErrorState({
  title = 'Unable to load view',
  description,
  actionLabel = 'Retry',
  onAction,
}: Omit<StateBoxProps, 'title'> & { title?: string }) {
  return (
    <div className="ops-state-box" role="alert">
      <AlertCircle size={28} style={{ color: 'var(--color-danger)' }} aria-hidden="true" />
      <h3 className="ops-state-title">{title}</h3>
      <p className="ops-state-desc">{description}</p>
      {onAction ? (
        <Button variant="secondary" size="sm" onClick={onAction}>
          {actionLabel}
        </Button>
      ) : null}
    </div>
  );
}
