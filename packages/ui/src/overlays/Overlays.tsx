import type { ReactNode } from 'react';
import { X } from 'lucide-react';
import { Button, IconButton } from '../primitives/Button.js';

export interface ConfirmationDialogProps {
  open: boolean;
  title: string;
  description: string;
  confirmLabel?: string;
  cancelLabel?: string;
  destructive?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}

export function ConfirmationDialog({
  open,
  title,
  description,
  confirmLabel = 'Confirm',
  cancelLabel = 'Cancel',
  destructive = false,
  onConfirm,
  onCancel,
}: ConfirmationDialogProps) {
  if (!open) return null;

  return (
    <div className="ops-backdrop" role="dialog" aria-modal="true" aria-labelledby="ops-dialog-title">
      <div className="ops-dialog">
        <div className="ops-dialog-header">
          <h3 id="ops-dialog-title" className="ops-dialog-title">
            {title}
          </h3>
          <IconButton label="Close dialog" size="sm" onClick={onCancel}>
            <X size={16} />
          </IconButton>
        </div>
        <div className="ops-dialog-body">{description}</div>
        <div className="ops-dialog-footer">
          <Button variant="secondary" size="sm" onClick={onCancel}>
            {cancelLabel}
          </Button>
          <Button variant={destructive ? 'danger' : 'primary'} size="sm" onClick={onConfirm}>
            {confirmLabel}
          </Button>
        </div>
      </div>
    </div>
  );
}

export interface DrawerProps {
  open: boolean;
  title: string;
  onClose: () => void;
  children: ReactNode;
}

export function Drawer({ open, title, onClose, children }: DrawerProps) {
  if (!open) return null;

  return (
    <div
      className="ops-drawer-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="ops-drawer-title"
    >
      <aside className="ops-drawer">
        <div className="ops-dialog-header">
          <h3 id="ops-drawer-title" className="ops-dialog-title">
            {title}
          </h3>
          <IconButton label="Close drawer" size="sm" onClick={onClose}>
            <X size={16} />
          </IconButton>
        </div>
        <div className="ops-drawer-body">{children}</div>
      </aside>
    </div>
  );
}
