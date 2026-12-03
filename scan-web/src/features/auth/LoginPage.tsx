import { useState, type FormEvent } from 'react';
import { Navigate, useLocation, useNavigate } from 'react-router-dom';
import { Eye, EyeOff } from 'lucide-react';
import { Alert, Button, FormField, Input } from '@ops/ui';
import { useAuth } from '../../app/AuthContext.js';

export function LoginPage() {
  const { status, login } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  if (status === 'authenticated') {
    const target = (location.state as { from?: { pathname?: string } } | null)?.from?.pathname ?? '/';
    return <Navigate to={target === '/login' ? '/' : target} replace />;
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      await login(email.trim(), password);
      navigate('/', { replace: true });
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Sign-in failed.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="scan-shell">
      <div className="scan-frame" style={{ justifyContent: 'center', padding: 'var(--space-5)' }}>
        <form
          onSubmit={(e) => void handleSubmit(e)}
          style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-4)' }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-3)' }}>
            <img
              src="/wk-logo.png"
              alt="Warehouse Kinetics"
              style={{ width: 34, height: 34, objectFit: 'contain' }}
            />
            <div>
              <h1 style={{ margin: 0, fontSize: 'var(--text-lg)' }}>Warehouse Kinetics Scan</h1>
              <div style={{ fontSize: 'var(--text-xs)', color: 'var(--color-text-secondary)' }}>
                Warehouse Floor Operator Sign-In
              </div>
            </div>
          </div>

          {status === 'expired' ? (
            <Alert tone="warning">Your session expired. Sign in again to resume.</Alert>
          ) : null}
          {error ? <Alert tone="danger">{error}</Alert> : null}

          <FormField id="scan-email" label="Operator Email" required>
            <Input
              id="scan-email"
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="operator@ops.local"
              autoComplete="email"
              style={{ minHeight: 48 }}
            />
          </FormField>

          <FormField id="scan-password" label="Password" required>
            <div style={{ position: 'relative', display: 'flex', alignItems: 'center' }}>
              <Input
                id="scan-password"
                type={showPassword ? 'text' : 'password'}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                autoComplete="current-password"
                style={{ minHeight: 48, paddingRight: '2.75rem' }}
              />
              <button
                type="button"
                onClick={() => setShowPassword((prev) => !prev)}
                aria-label={showPassword ? 'Hide password' : 'Show password'}
                title={showPassword ? 'Hide password' : 'Show password'}
                style={{
                  position: 'absolute',
                  right: '0.625rem',
                  background: 'transparent',
                  border: 'none',
                  padding: '0.35rem',
                  display: 'inline-flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  cursor: 'pointer',
                  color: 'var(--color-text-secondary)',
                }}
              >
                {showPassword ? <EyeOff size={18} aria-hidden="true" /> : <Eye size={18} aria-hidden="true" />}
              </button>
            </div>
          </FormField>

          <Button
            type="submit"
            variant="primary"
            className="scan-touch-btn"
            loading={submitting}
            disabled={!email.trim() || !password}
          >
            Sign In to Scan Floor
          </Button>
        </form>
      </div>
    </div>
  );
}
