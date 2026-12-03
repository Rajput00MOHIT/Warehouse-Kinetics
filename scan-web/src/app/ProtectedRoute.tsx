import type { ReactNode } from 'react';
import { Navigate, useLocation } from 'react-router-dom';
import type { Role } from '@ops/contracts';
import { Button, ErrorState, LoadingState } from '@ops/ui';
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
