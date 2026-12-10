import { useEffect, useState, type ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowLeft, LogOut, ScanBarcode } from 'lucide-react';
import { Button, IconButton, StatusBadge } from '@ops/ui';
import { useAuth } from '../app/AuthContext.js';
import { ScanGuidanceTrigger } from '../components/ScanGuidanceTrigger.js';
import { apiFetch, ApiClientError } from '../services/apiClient.js';
import {
  flushOfflineMutations,
  listOfflineMutations,
  removeOfflineMutation,
  resetFailedOfflineMutation,
} from '../services/offlineQueue.js';

interface ScanShellProps {
  title: string;
  subtitle?: string;
  showBack?: boolean;
  backTo?: string;
  children: ReactNode;
  footer?: ReactNode;
}

export function ScanShell({
  title,
  subtitle,
  showBack = false,
  backTo = '/',
  children,
  footer,
}: ScanShellProps) {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const [online, setOnline] = useState(
    typeof navigator !== 'undefined' ? navigator.onLine : true,
  );
  const [pendingSync, setPendingSync] = useState(() => listOfflineMutations().length);

  const syncQueue = async () => {
    await flushOfflineMutations(async (item) => {
      try {
        await apiFetch(item.url, {
          method: item.method,
          body: item.body,
        });
        return { ok: true };
      } catch (err) {
        if (err instanceof ApiClientError) {
          return {
            ok: false,
            conflict: err.status >= 400 && err.status < 500 && err.status !== 408 && err.status !== 429,
            error: err.message,
          };
        }
        return {
          ok: false,
          error: err instanceof Error ? err.message : 'Sync failed',
        };
      }
    });
    setPendingSync(listOfflineMutations().length);
  };

  useEffect(() => {
    const onOnline = () => {
      setOnline(true);
      void syncQueue();
    };
    const onOffline = () => setOnline(false);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, []);

  async function handleSignOut() {
    await logout();
    navigate('/login', { replace: true });
  }

  return (
    <div className="scan-shell">
      <div className="scan-frame">
        <header className="scan-header">
          <div className="scan-header-left">
            {showBack ? (
              <IconButton
                label="Back to scan hub"
                size="md"
                onClick={() => navigate(backTo)}
                style={{ minWidth: 44, minHeight: 44 }}
              >
                <ArrowLeft size={20} />
              </IconButton>
            ) : (
              <ScanBarcode size={22} style={{ color: 'var(--color-primary)', flexShrink: 0 }} />
            )}
            <div style={{ minWidth: 0 }}>
              <div className="scan-header-title">{title}</div>
              {subtitle ? <div className="scan-header-sub">{subtitle}</div> : null}
            </div>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-2)' }}>
            {!online || pendingSync > 0 ? (
              <Button size="sm" variant="secondary" onClick={() => void syncQueue()}>
                {online ? `Sync (${pendingSync})` : `Offline (${pendingSync})`}
              </Button>
            ) : null}
            {user ? (
              <>
                <ScanGuidanceTrigger warehouseId={user.warehouseIds[0]} />
                <StatusBadge tone="info">
                  {user.hasGlobalWarehouseAccess
                    ? 'Global'
                    : `${user.warehouseIds.length} WH`}
                </StatusBadge>
              </>
            ) : null}
            <IconButton
              label="Sign out"
              size="md"
              onClick={() => void handleSignOut()}
              style={{ minWidth: 44, minHeight: 44 }}
            >
              <LogOut size={18} />
            </IconButton>
          </div>
        </header>

        <main className="scan-main">
          {listOfflineMutations().some((m) => m.status === 'failed' || m.status === 'conflict') && (
            <div className="mb-3 rounded border border-amber-300 bg-amber-50 p-2 text-xs text-amber-900">
              <div className="font-semibold">Offline Sync Recovery</div>
              {listOfflineMutations()
                .filter((m) => m.status === 'failed' || m.status === 'conflict')
                .map((m) => (
                  <div key={m.id} className="mt-1 flex items-center justify-between gap-2">
                    <span>
                      [{m.status}] {m.url}: {m.lastError ?? 'Pending retry'}
                    </span>
                    <div className="flex gap-1">
                      <Button
                        size="sm"
                        variant="secondary"
                        onClick={() => {
                          resetFailedOfflineMutation(m.id);
                          void syncQueue();
                        }}
                      >
                        Retry
                      </Button>
                      <Button
                        size="sm"
                        variant="danger"
                        onClick={() => {
                          removeOfflineMutation(m.id);
                          setPendingSync(listOfflineMutations().length);
                        }}
                      >
                        Discard
                      </Button>
                    </div>
                  </div>
                ))}
            </div>
          )}
          {children}
        </main>

        {footer ? <footer className="scan-sticky-footer">{footer}</footer> : null}
      </div>
    </div>
  );
}
