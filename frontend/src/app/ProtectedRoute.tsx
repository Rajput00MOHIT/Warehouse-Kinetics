import type { ReactNode } from 'react';
import { Navigate, useLocation } from 'react-router-dom';
import type { Role } from '@ops/contracts';
import { ErrorState, LoadingState } from '@ops/ui';
import { useAuth } from './AuthContext.js';

interface ProtectedRouteProps {
  children: ReactNode;
  allowedRoles?: readonly Role[];
}

export function ProtectedRoute({ children, allowedRoles }: ProtectedRouteProps) {
  const { status, user, errorMessage, refreshSession, hasAnyRole } = useAuth();
  const location = useLocation();

  if (status === 'loading') {
    return (
      <div
        style={{
          minHeight: '100vh',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          backgroundColor: 'var(--color-background)',
        }}
      >
        <LoadingState message="Verifying session..." />
      </div>
    );
  }

  if (status === 'error') {
    return (
      <div
        style={{
          minHeight: '100vh',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          padding: 'var(--space-6)',
          backgroundColor: 'var(--color-background)',
        }}
      >
        <ErrorState
          title="Unable to verify session"
          description={errorMessage ?? 'Authentication service is temporarily unavailable.'}
          actionLabel="Retry"
          onAction={() => void refreshSession()}
        />
      </div>
    );
  }

  if (status === 'unauthenticated' || status === 'expired' || !user) {
    return <Navigate to="/login" state={{ from: location }} replace />;
  }

  if (user.mustChangePassword && location.pathname !== '/change-password') {
    return <Navigate to="/change-password" replace />;
  }

  if (allowedRoles && allowedRoles.length > 0 && !hasAnyRole(allowedRoles)) {
    return (
      <div
        style={{
          minHeight: '100vh',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          padding: 'var(--space-6)',
          backgroundColor: 'var(--color-background)',
        }}
      >
        <ErrorState
          title="Access denied"
          description="Your current role assignments do not permit access to this workspace."
        />
      </div>
    );
  }

  return <>{children}</>;
}
