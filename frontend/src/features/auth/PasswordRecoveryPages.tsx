import { useState, type FormEvent } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { Alert, Button, Card, CardBody, CardHeader, FormField, Input } from '@ops/ui';
import { useAuth } from '../../app/AuthContext.js';
import {
  disableMfa,
  enrollMfa,
  verifyMfaEnrollment,
} from '../../services/authClient.js';
import {
  acceptInvite,
  changePassword,
  forgotPassword,
  resetPassword,
} from '../../services/usersClient.js';

function AuthCardShell({ title, subtitle, children }: { title: string; subtitle: string; children: React.ReactNode }) {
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
            style={{ width: 30, height: 30, objectFit: 'contain' }}
          />
          <span style={{ fontSize: 'var(--text-lg)', fontWeight: 700, color: 'var(--color-text-primary)' }}>
            Warehouse Kinetics
          </span>
        </div>
        <Card>
          <CardHeader title={title} description={subtitle} />
          <CardBody>{children}</CardBody>
        </Card>
      </div>
    </div>
  );
}

export function ForgotPasswordPage() {
  const [email, setEmail] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [done, setDone] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    try {
      setSubmitting(true);
      setError(null);
      await forgotPassword({ email: email.trim() });
      setDone(true);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Unable to submit reset request.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <AuthCardShell title="Forgot Password" subtitle="Request a single-use password reset token">
      <form onSubmit={(e) => void handleSubmit(e)} style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-4)' }}>
        {error && <Alert tone="danger">{error}</Alert>}
        {done && (
          <Alert tone="success">
            If an active account exists for that email, a password reset token has been generated.
          </Alert>
        )}
        <FormField id="fp-email" label="Email Address" required>
          <Input id="fp-email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} required />
        </FormField>
        <Button type="submit" variant="primary" loading={submitting}>Request Reset Link</Button>
        <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 'var(--text-xs)' }}>
          <Link to="/login">Back to Sign In</Link>
          <Link to="/reset-password">Already have a token?</Link>
        </div>
      </form>
    </AuthCardShell>
  );
}

export function ResetPasswordPage() {
  const [searchParams] = useSearchParams();
  const urlToken = searchParams.get('token')?.trim() ?? '';
  const [token, setToken] = useState(urlToken);
  const [newPassword, setNewPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [done, setDone] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    try {
      setSubmitting(true);
      setError(null);
      await resetPassword({ token: token.trim(), newPassword });
      setDone(true);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Password reset failed.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <AuthCardShell
      title="Reset Password"
      subtitle={urlToken ? 'Choose a new password for your account' : 'Enter your reset code and choose a new password'}
    >
      <form onSubmit={(e) => void handleSubmit(e)} style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-4)' }}>
        {error && <Alert tone="danger">{error}</Alert>}
        {done && (
          <Alert tone="success">
            Password updated. You can now sign in with your new password.
          </Alert>
        )}
        {!urlToken && (
          <FormField id="rp-token" label="Reset Token" required>
            <Input id="rp-token" autoComplete="off" value={token} onChange={(e) => setToken(e.target.value)} required />
          </FormField>
        )}
        <FormField id="rp-pwd" label="New Password (min 8 chars)" required>
          <Input id="rp-pwd" type="password" autoComplete="new-password" value={newPassword} onChange={(e) => setNewPassword(e.target.value)} minLength={8} required />
        </FormField>
        <Button type="submit" variant="primary" loading={submitting}>Reset Password</Button>
        <Link to="/login" style={{ fontSize: 'var(--text-xs)' }}>Back to Sign In</Link>
      </form>
    </AuthCardShell>
  );
}

export function AcceptInvitePage() {
  const [searchParams] = useSearchParams();
  const urlToken = searchParams.get('token')?.trim() ?? '';
  const [token, setToken] = useState(urlToken);
  const [fullName, setFullName] = useState('');
  const [password, setPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [doneEmail, setDoneEmail] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    try {
      setSubmitting(true);
      setError(null);
      const trimmedName = fullName.trim();
      const isEmailLike = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedName);
      const res = await acceptInvite({
        token: token.trim(),
        password,
        fullName: trimmedName && !isEmailLike ? trimmedName : undefined,
      });
      setDoneEmail(res.email);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to accept invitation.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <AuthCardShell title="Accept Employee Invitation" subtitle="Activate your WMS account and set your password">
      <form onSubmit={(e) => void handleSubmit(e)} style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-4)' }}>
        {error && <Alert tone="danger">{error}</Alert>}
        {doneEmail && (
          <Alert tone="success">
            Account activated for {doneEmail}. Please sign in with your new password.
          </Alert>
        )}
        {!urlToken && (
          <FormField
            id="ai-token"
            label="Invitation Code"
            required
            helperText="Paste the invitation code or open the invite link sent to your email."
          >
            <Input
              id="ai-token"
              autoComplete="off"
              value={token}
              onChange={(e) => setToken(e.target.value)}
              placeholder="Paste invitation code..."
              required
            />
          </FormField>
        )}
        <FormField id="ai-name" label="Full Name (Optional)">
          <Input id="ai-name" autoComplete="off" value={fullName} onChange={(e) => setFullName(e.target.value)} />
        </FormField>
        <FormField id="ai-pwd" label="Create Password (min 8 chars)" required>
          <Input id="ai-pwd" type="password" autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} minLength={8} required />
        </FormField>
        <Button type="submit" variant="primary" loading={submitting}>Activate Account</Button>
        <Link to="/login" style={{ fontSize: 'var(--text-xs)' }}>Go to Sign In</Link>
      </form>
    </AuthCardShell>
  );
}

export function ChangePasswordPage() {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [mfaSetup, setMfaSetup] = useState<{ secret: string; otpauthUri: string } | null>(null);
  const [mfaCode, setMfaCode] = useState('');
  const [mfaMessage, setMfaMessage] = useState<string | null>(null);
  const [mfaBusy, setMfaBusy] = useState(false);

  async function handleStartMfaEnroll() {
    try {
      setMfaBusy(true);
      setError(null);
      setMfaMessage(null);
      const data = await enrollMfa();
      setMfaSetup(data);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Unable to start MFA enrollment.');
    } finally {
      setMfaBusy(false);
    }
  }

  async function handleVerifyMfa() {
    try {
      setMfaBusy(true);
      setError(null);
      await verifyMfaEnrollment(mfaCode.trim());
      setMfaSetup(null);
      setMfaCode('');
      setMfaMessage('Two-factor authentication (TOTP) is now enabled on your account.');
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Invalid TOTP verification code.');
    } finally {
      setMfaBusy(false);
    }
  }

  async function handleDisableMfa() {
    try {
      setMfaBusy(true);
      setError(null);
      await disableMfa(mfaCode.trim());
      setMfaCode('');
      setMfaMessage('Two-factor authentication has been disabled.');
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Unable to disable MFA.');
    } finally {
      setMfaBusy(false);
    }
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    try {
      setSubmitting(true);
      setError(null);
      await changePassword({ currentPassword, newPassword });
      await logout();
      navigate('/login', { replace: true });
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Unable to change password.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <AuthCardShell
      title="Change Password"
      subtitle={user?.mustChangePassword ? 'Temporary password detected — you must set a new password to continue.' : 'Update your account password'}
    >
      <form onSubmit={(e) => void handleSubmit(e)} style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-4)' }}>
        {error && <Alert tone="danger">{error}</Alert>}
        <FormField id="cp-curr" label="Current / Temporary Password" required>
          <Input id="cp-curr" type="password" value={currentPassword} onChange={(e) => setCurrentPassword(e.target.value)} required />
        </FormField>
        <FormField id="cp-new" label="New Password (min 8 chars)" required>
          <Input id="cp-new" type="password" value={newPassword} onChange={(e) => setNewPassword(e.target.value)} minLength={8} required />
        </FormField>
        <Button type="submit" variant="primary" loading={submitting}>Update Password</Button>
      </form>

      <div
        style={{
          marginTop: 'var(--space-5)',
          paddingTop: 'var(--space-4)',
          borderTop: '1px solid var(--color-border)',
          display: 'flex',
          flexDirection: 'column',
          gap: 'var(--space-3)',
        }}
      >
        <div style={{ fontWeight: 700, fontSize: 'var(--text-sm)' }}>
          Two-Factor Authentication (TOTP MFA)
        </div>
        {mfaMessage ? <Alert tone="success">{mfaMessage}</Alert> : null}
        {!mfaSetup ? (
          <div style={{ display: 'flex', gap: 'var(--space-2)', flexWrap: 'wrap' }}>
            <Button type="button" variant="secondary" loading={mfaBusy} onClick={() => void handleStartMfaEnroll()}>
              Setup / Rotate TOTP MFA
            </Button>
          </div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-2)' }}>
            <div style={{ fontSize: 'var(--text-xs)', color: 'var(--color-text-secondary)' }}>
              Add this secret to your authenticator app: <code>{mfaSetup.secret}</code>
            </div>
            <FormField id="mfa-verify-code" label="6-digit Authenticator Code">
              <Input
                id="mfa-verify-code"
                inputMode="numeric"
                maxLength={8}
                placeholder="123456"
                value={mfaCode}
                onChange={(e) => setMfaCode(e.target.value)}
              />
            </FormField>
            <div style={{ display: 'flex', gap: 'var(--space-2)' }}>
              <Button type="button" variant="primary" loading={mfaBusy} onClick={() => void handleVerifyMfa()}>
                Verify & Enable MFA
              </Button>
              <Button type="button" variant="ghost" disabled={mfaBusy} onClick={() => setMfaSetup(null)}>
                Cancel
              </Button>
            </div>
          </div>
        )}
        {!mfaSetup ? (
          <div style={{ display: 'flex', gap: 'var(--space-2)', alignItems: 'flex-end' }}>
            <FormField id="mfa-disable-code" label="Disable MFA (enter current TOTP code)">
              <Input
                id="mfa-disable-code"
                inputMode="numeric"
                maxLength={8}
                placeholder="123456"
                value={mfaCode}
                onChange={(e) => setMfaCode(e.target.value)}
              />
            </FormField>
            <Button type="button" variant="danger" loading={mfaBusy} onClick={() => void handleDisableMfa()}>
              Disable
            </Button>
          </div>
        ) : null}
      </div>
    </AuthCardShell>
  );
}
