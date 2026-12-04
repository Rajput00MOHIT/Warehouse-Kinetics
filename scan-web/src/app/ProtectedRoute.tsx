import { useState, type FormEvent, type ReactNode } from 'react';
import { Navigate, useLocation } from 'react-router-dom';
import type { Role } from '@ops/contracts';
import { Button, ErrorState, Input, LoadingState } from '@ops/ui';
import { changePassword } from '../services/scanApi.js';
import { SCAN_OPERATOR_ROLES, useAuth } from './AuthContext.js';

interface ProtectedRouteProps {
  children: ReactNode;
  allowedRoles?: readonly Role[];
}

export function ProtectedRoute({
  children,
  allowedRoles = SCAN_OPERATOR_ROLES,
}: ProtectedRouteProps) {
  const { status, user, errorMessage, refreshSession, hasAnyRole, logout } = useAuth();
  const location = useLocation();
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [pwdError, setPwdError] = useState<string | null>(null);
  const [pwdBusy, setPwdBusy] = useState(false);

  const handleForcedPasswordChange = async (e: FormEvent) => {
    e.preventDefault();
    setPwdError(null);
    setPwdBusy(true);
    try {
      await changePassword({ currentPassword, newPassword });
      setCurrentPassword('');
      setNewPassword('');
      await refreshSession();
    } catch (err) {
      setPwdError(err instanceof Error ? err.message : 'Unable to update password.');
    } finally {
      setPwdBusy(false);
    }
  };

  if (status === 'loading') {
    return (
      <div className="scan-shell">
        <div className="scan-frame" style={{ justifyContent: 'center', padding: 'var(--space-6)' }}>
          <LoadingState message="Verifying operator session..." />
        </div>
      </div>
    );
  }

  if (status === 'error') {
    return (
      <div className="scan-shell">
        <div className="scan-frame" style={{ justifyContent: 'center', padding: 'var(--space-6)' }}>
          <ErrorState
            title="Unable to verify session"
            description={errorMessage ?? 'Authentication service is temporarily unavailable.'}
            actionLabel="Retry"
            onAction={() => void refreshSession()}
          />
        </div>
      </div>
    );
  }

  if (status === 'unauthenticated' || status === 'expired' || !user) {
    return <Navigate to="/login" state={{ from: location }} replace />;
  }

  if (user.mustChangePassword) {
    return (
      <div className="scan-shell">
        <div
          className="scan-frame"
          style={{ justifyContent: 'center', padding: 'var(--space-6)', gap: 'var(--space-4)' }}
        >
          <ErrorState
            title="Password Change Required"
            description="Your temporary password must be changed before accessing warehouse scan workflows."
          />
          <form onSubmit={(e) => void handleForcedPasswordChange(e)} style={{ display: 'grid', gap: 'var(--space-3)' }}>
            <label style={{ display: 'grid', gap: 'var(--space-1)' }}>
              <span style={{ fontSize: 'var(--text-sm)', fontWeight: 500 }}>Current Temporary Password</span>
              <Input
                type="password"
                value={currentPassword}
                onChange={(e) => setCurrentPassword(e.target.value)}
                required
              />
            </label>
            <label style={{ display: 'grid', gap: 'var(--space-1)' }}>
              <span style={{ fontSize: 'var(--text-sm)', fontWeight: 500 }}>New Password</span>
              <Input
                type="password"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                required
              />
            </label>
            {pwdError && (
              <div style={{ color: 'var(--color-danger)', fontSize: 'var(--text-sm)' }}>{pwdError}</div>
            )}
            <Button type="submit" className="scan-touch-btn" disabled={pwdBusy}>
              {pwdBusy ? 'Updating...' : 'Update Password'}
            </Button>
            <Button type="button" variant="secondary" className="scan-touch-btn" onClick={() => void logout()}>
              Sign Out
            </Button>
          </form>
        </div>
      </div>
    );
  }

  if (allowedRoles.length > 0 && !hasAnyRole(allowedRoles)) {
    return (
      <div className="scan-shell">
        <div
          className="scan-frame"
          style={{ justifyContent: 'center', padding: 'var(--space-6)', gap: 'var(--space-4)' }}
        >
          <ErrorState
            title="Operator Access Denied"
            description="Your role is not permitted to execute this warehouse scan workflow."
          />
          <Button variant="secondary" className="scan-touch-btn" onClick={() => void logout()}>
            Sign Out
          </Button>
        </div>
      </div>
    );
  }

  return <>{children}</>;
}
