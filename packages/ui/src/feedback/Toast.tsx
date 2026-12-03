import { createContext, useCallback, useContext, useState, type ReactNode } from 'react';
import { AlertCircle, CheckCircle2, Info, TriangleAlert, X } from 'lucide-react';
import { cn } from '../utils/cn.js';
import { IconButton } from '../primitives/Button.js';
import type { AlertTone } from './Feedback.js';

export interface ToastInput {
  title: string;
  description?: string;
  tone?: AlertTone;
  durationMs?: number;
}

interface ToastRecord extends ToastInput {
  id: string;
  tone: AlertTone;
}

interface ToastContextValue {
  pushToast: (toast: ToastInput) => void;
  dismissToast: (id: string) => void;
}

const ToastContext = createContext<ToastContextValue | null>(null);

const toneIcons: Record<AlertTone, ReactNode> = {
  info: <Info size={16} />,
  success: <CheckCircle2 size={16} />,
  warning: <TriangleAlert size={16} />,
  danger: <AlertCircle size={16} />,
};

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<ToastRecord[]>([]);

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const pushToast = useCallback(
    ({ title, description, tone = 'info', durationMs = 4000 }: ToastInput) => {
      const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      setToasts((prev) => [...prev, { id, title, tone, ...(description ? { description } : {}) }]);
      if (durationMs > 0) {
        setTimeout(() => {
          dismissToast(id);
        }, durationMs);
      }
    },
    [dismissToast],
  );

  return (
    <ToastContext.Provider value={{ pushToast, dismissToast }}>
      {children}
      <div className="ops-toast-stack" aria-live="polite" aria-label="Notifications">
        {toasts.map((toast) => (
          <div key={toast.id} role="status" className={cn('ops-toast', `ops-toast--${toast.tone}`)}>
            <span className="ops-toast-icon" aria-hidden="true">
              {toneIcons[toast.tone]}
            </span>
            <div className="ops-toast-body">
              <div className="ops-toast-title">{toast.title}</div>
              {toast.description ? (
                <div className="ops-toast-desc">{toast.description}</div>
              ) : null}
            </div>
            <IconButton
              label="Dismiss notification"
              size="sm"
              onClick={() => dismissToast(toast.id)}
            >
              <X size={14} />
            </IconButton>
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  );
}

export function useToast(): ToastContextValue {
  const ctx = useContext(ToastContext);
  if (!ctx) {
    throw new Error('useToast must be used within a ToastProvider.');
  }
  return ctx;
}
