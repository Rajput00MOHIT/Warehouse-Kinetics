import { useState, type FormEvent } from 'react';
import { Link, Navigate, useLocation } from 'react-router-dom';
import { Eye, EyeOff } from 'lucide-react';
import { resolveDefaultLandingPath } from '@ops/contracts';
import { Alert, Button, Card, CardBody, CardHeader, FormField, Input } from '@ops/ui';
import { useAuth } from '../../app/AuthContext.js';
import { ApiClientError } from '../../services/apiClient.js';

interface LocationState {
  from?: {
    pathname?: string;
    search?: string;
  };
}

export function LoginPage() {
  const { status, errorMessage, login, hasAnyRole } = useAuth();
  const location = useLocation();
  const state = (location.state ?? null) as LocationState | null;

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [totpCode, setTotpCode] = useState('');
  const [showTotpField, setShowTotpField] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  if (status === 'authenticated') {
    const defaultTarget = resolveDefaultLandingPath(hasAnyRole);
    const intendedPath = state?.from?.pathname
      ? `${state.from.pathname}${state.from.search ?? ''}`
      : defaultTarget;
    return <Navigate to={intendedPath} replace />;
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const trimmedEmail = email.trim();
    if (!trimmedEmail || !password) {
      setFormError('Enter both your email address and password.');
      return;
    }

    setSubmitting(true);
    setFormError(null);
    try {
      await login(trimmedEmail, password, totpCode.trim() || undefined);
    } catch (err: unknown) {
      const msg =
        err instanceof ApiClientError
          ? err.message
          : err instanceof Error
            ? err.message
            : 'Unable to sign in. Please try again.';
      if (/mfa|totp/i.test(msg)) {
        setShowTotpField(true);
      }
      setFormError(msg);
    } finally {
      setSubmitting(false);
    }
  }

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
      <div style={{ width: '100%', maxWidth: 420 }}>
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            gap: 'var(--space-2)',
            marginBottom: 'var(--space-5)',
          }}
        >
          <img
            src="/wk-logo.png"
            alt="Warehouse Kinetics"
            style={{ width: 32, height: 32, objectFit: 'contain' }}
          />
          <span
            style={{
              fontSize: 'var(--text-lg)',
              fontWeight: 700,
              color: 'var(--color-text-primary)',
            }}
          >
            Warehouse Kinetics
          </span>
        </div>

        <Card>
          <CardHeader
            title="Sign in to Warehouse Kinetics"
            description="Intelligent movement of goods, people and shipments."
          />
          <CardBody>
            <form onSubmit={(e) => void handleSubmit(e)} noValidate>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-4)' }}>
                {status === 'expired' && !formError ? (
                  <Alert tone="warning" title="Session expired">
                    Your session is no longer active. Sign in again to continue.
                  </Alert>
                ) : null}

                {status === 'error' && errorMessage && !formError ? (
                  <Alert tone="danger" title="Authentication service error">
                    {errorMessage}
                  </Alert>
                ) : null}

                {formError ? (
                  <Alert tone="danger" title="Sign-in failed">
                    {formError}
                  </Alert>
                ) : null}

                <FormField id="login-email" label="Email address" required>
                  <Input
                    id="login-email"
                    name="email"
                    type="email"
                    autoComplete="email"
                    placeholder="name@company.com"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    disabled={submitting}
                    required
                  />
                </FormField>

                <FormField id="login-password" label="Password" required>
                  <div style={{ position: 'relative', display: 'flex', alignItems: 'center' }}>
                    <Input
                      id="login-password"
                      name="password"
                      type={showPassword ? 'text' : 'password'}
                      autoComplete="current-password"
                      placeholder="Enter password"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      disabled={submitting}
                      style={{ paddingRight: '2.5rem' }}
                      required
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((prev) => !prev)}
                      aria-label={showPassword ? 'Hide password' : 'Show password'}
                      title={showPassword ? 'Hide password' : 'Show password'}
                      style={{
                        position: 'absolute',
                        right: '0.5rem',
                        background: 'transparent',
                        border: 'none',
                        padding: '0.25rem',
                        display: 'inline-flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        cursor: 'pointer',
                        color: 'var(--color-text-secondary)',
                      }}
                    >
                      {showPassword ? <EyeOff size={16} aria-hidden="true" /> : <Eye size={16} aria-hidden="true" />}
                    </button>
                  </div>
                </FormField>

                {showTotpField ? (
                  <FormField id="login-totp" label="Authenticator Code (6-digit TOTP)" required>
                    <Input
                      id="login-totp"
                      name="totpCode"
                      type="text"
                      inputMode="numeric"
                      autoComplete="one-time-code"
                      placeholder="123456"
                      maxLength={8}
                      value={totpCode}
                      onChange={(e) => setTotpCode(e.target.value)}
                      disabled={submitting}
                    />
                  </FormField>
                ) : null}

                <Button
                  type="submit"
                  variant="primary"
                  disabled={submitting}
                  style={{ width: '100%' }}
                >
                  {submitting ? 'Signing in...' : 'Sign in'}
                </Button>

                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 'var(--text-xs)' }}>
                  <Link to="/forgot-password">Forgot password?</Link>
                  <Link to="/accept-invite">Accept invitation</Link>
                </div>
              </div>
            </form>
          </CardBody>
        </Card>
      </div>
    </div>
  );
}
