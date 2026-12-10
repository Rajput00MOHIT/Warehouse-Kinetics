import { useCallback, useEffect, useState } from 'react';
import { Button, Card, CardBody, CardHeader, ErrorState, LoadingState, StatusBadge, useToast } from '@ops/ui';
import type { HealthCheckResponse } from '@ops/contracts';
import { useAuth } from '../../app/AuthContext.js';
import { AppShell } from '../../layouts/AppShell.js';
import { apiFetch, fetchApiHealth } from '../../services/apiClient.js';

interface ScheduledJobItem {
  jobKey: string;
  description: string;
  intervalMs: number;
  enabled: boolean;
  nextRunAt: string;
  lastRunAt: string | null;
  lastStatus: 'succeeded' | 'failed' | null;
  lastError: string | null;
  lastDurationMs: number | null;
  lastResult: Record<string, unknown> | null;
  runCount: number;
}

interface EmailStatusInfo {
  configured: boolean;
  provider: string;
  fromEmail: string;
  details: string;
}

interface OutboxEmailRow {
  id: string;
  event_type: string;
  recipient_address: string | null;
  subject: string | null;
  body: string;
  status: string;
  last_error: string | null;
  created_at: string;
}

function formatInterval(ms: number): string {
  if (ms >= 86400000) return `${Math.round(ms / 86400000)}d`;
  if (ms >= 3600000) return `${Math.round(ms / 3600000)}h`;
  if (ms >= 60000) return `${Math.round(ms / 60000)}m`;
  return `${Math.round(ms / 1000)}s`;
}

export function SystemHealthPage() {
  const { hasAnyRole } = useAuth();
  const { pushToast } = useToast();
  const isAdmin = hasAnyRole(['warehouse_admin']);

  const [data, setData] = useState<HealthCheckResponse | null>(null);
  const [jobs, setJobs] = useState<ScheduledJobItem[]>([]);
  const [emailStatus, setEmailStatus] = useState<EmailStatusInfo | null>(null);
  const [outbox, setOutbox] = useState<OutboxEmailRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busyKey, setBusyKey] = useState<string | null>(null);

  const loadAll = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const response = await fetchApiHealth();
      setData(response);
      if (isAdmin) {
        const [jobList, emailInfo, outboxRes] = await Promise.all([
          apiFetch<ScheduledJobItem[]>('/api/v1/scheduler/jobs').catch(() => []),
          apiFetch<EmailStatusInfo>('/api/v1/notifications/email-status').catch(() => null),
          apiFetch<{ items: OutboxEmailRow[] }>('/api/v1/notifications/outbox').catch(() => ({ items: [] })),
        ]);
        setJobs(jobList);
        setEmailStatus(emailInfo);
        setOutbox(outboxRes.items);
      }
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to fetch health status');
    } finally {
      setLoading(false);
    }
  }, [isAdmin]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  async function handleRunJob(jobKey: string) {
    try {
      setBusyKey(jobKey);
      const updated = await apiFetch<ScheduledJobItem>(`/api/v1/scheduler/jobs/${encodeURIComponent(jobKey)}/run`, {
        method: 'POST',
        body: JSON.stringify({}),
      });
      setJobs((prev) => prev.map((j) => (j.jobKey === jobKey ? updated : j)));
      pushToast({
        tone: updated.lastStatus === 'failed' ? 'danger' : 'success',
        title: `Job ${jobKey}`,
        description: updated.lastError ?? JSON.stringify(updated.lastResult ?? { status: 'done' }),
      });
    } catch (err) {
      pushToast({
        tone: 'danger',
        title: 'Run Failed',
        description: err instanceof Error ? err.message : 'Unable to execute job',
      });
    } finally {
      setBusyKey(null);
    }
  }

  async function handleToggleJob(job: ScheduledJobItem) {
    try {
      setBusyKey(job.jobKey);
      const updated = await apiFetch<ScheduledJobItem>(`/api/v1/scheduler/jobs/${encodeURIComponent(job.jobKey)}`, {
        method: 'PATCH',
        body: JSON.stringify({ enabled: !job.enabled }),
      });
      setJobs((prev) => prev.map((j) => (j.jobKey === job.jobKey ? updated : j)));
      pushToast({
        tone: 'info',
        title: `${job.jobKey} ${updated.enabled ? 'Enabled' : 'Paused'}`,
      });
    } catch (err) {
      pushToast({
        tone: 'danger',
        title: 'Update Failed',
        description: err instanceof Error ? err.message : 'Unable to update job',
      });
    } finally {
      setBusyKey(null);
    }
  }

  async function handleSendTestEmail() {
    try {
      setBusyKey('test-email');
      const res = await apiFetch<{ targetEmail: string; statuses: Record<string, string> }>(
        '/api/v1/notifications/test-email',
        { method: 'POST', body: JSON.stringify({}) },
      );
      pushToast({
        tone: 'success',
        title: 'Test Email Processed',
        description: `To ${res.targetEmail}: ${res.statuses.email ?? 'queued'}`,
      });
    } catch (err) {
      pushToast({
        tone: 'danger',
        title: 'Test Email Failed',
        description: err instanceof Error ? err.message : 'Unable to send test email',
      });
    } finally {
      setBusyKey(null);
    }
  }

  return (
    <AppShell
      title="System Health & Automation Control Center"
      subtitle="Monitor API health, free email transport, and autonomous background warehouse jobs."
      breadcrumbs={[
        { label: 'Platform', href: '/' },
        { label: 'System Health & Automation' },
      ]}
      headerActions={
        <Button variant="secondary" size="sm" onClick={() => void loadAll()} loading={loading}>
          Refresh
        </Button>
      }
    >
      {loading && !data ? <LoadingState message="Querying /api/v1/health..." /> : null}
      {error ? <ErrorState description={error} onAction={() => void loadAll()} /> : null}

      {isAdmin && emailStatus ? (
        <Card>
          <CardHeader
            title="Email Notification Transport"
            description={emailStatus.details}
            actions={
              <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-2)' }}>
                <StatusBadge tone={emailStatus.configured ? 'success' : 'warning'}>
                  {emailStatus.provider}
                </StatusBadge>
                <Button
                  size="sm"
                  variant="secondary"
                  loading={busyKey === 'test-email'}
                  onClick={() => void handleSendTestEmail()}
                >
                  Send Test Email
                </Button>
              </div>
            }
          />
          <CardBody>
            <div style={{ fontSize: 'var(--text-sm)', color: 'var(--color-text-secondary)' }}>
              Sender: <code>{emailStatus.fromEmail}</code> · Supports free{' '}
              <code>SMTP_HOST / SMTP_USER / SMTP_PASS</code> (Gmail App Password), <code>BREVO_API_KEY</code>,{' '}
              <code>RESEND_API_KEY</code>, <code>EMAIL_RELAY_URL</code>, or local <code>EMAIL_DEV_OUTBOX=true</code>.
            </div>
            {outbox.length > 0 ? (
              <div style={{ marginTop: 'var(--space-3)', display: 'flex', flexDirection: 'column', gap: 'var(--space-2)' }}>
                <strong style={{ fontSize: 'var(--text-xs)' }}>Recent Email Outbox ({outbox.length})</strong>
                {outbox.slice(0, 8).map((em) => (
                  <div
                    key={em.id}
                    style={{
                      padding: 'var(--space-2)',
                      borderRadius: 'var(--radius-sm)',
                      border: '1px solid var(--color-border)',
                      fontSize: 'var(--text-xs)',
                    }}
                  >
                    <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}>
                      <strong>{em.subject ?? em.event_type}</strong>
                      <StatusBadge tone={em.status === 'sent' ? 'success' : 'warning'}>{em.status}</StatusBadge>
                    </div>
                    <div style={{ color: 'var(--color-text-secondary)' }}>
                      To: {em.recipient_address ?? '—'} · {new Date(em.created_at).toLocaleString()}
                    </div>
                    <pre style={{ margin: '4px 0 0', whiteSpace: 'pre-wrap', fontFamily: 'var(--font-mono)', fontSize: '11px' }}>
                      {em.body}
                    </pre>
                  </div>
                ))}
              </div>
            ) : null}
          </CardBody>
        </Card>
      ) : null}

      {isAdmin && jobs.length > 0 ? (
        <Card>
          <CardHeader
            title="Automation Control Center"
            description="Autonomous background jobs for billing, reminders, order promise, wave release, replenishment, slotting, and alerts."
            actions={<StatusBadge tone="info">{`${jobs.filter((j) => j.enabled).length} Active`}</StatusBadge>}
          />
          <CardBody>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-3)' }}>
              {jobs.map((job) => (
                <div
                  key={job.jobKey}
                  style={{
                    display: 'flex',
                    flexWrap: 'wrap',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: 'var(--space-3)',
                    padding: 'var(--space-3)',
                    borderRadius: 'var(--radius-md)',
                    border: '1px solid var(--color-border)',
                  }}
                >
                  <div style={{ minWidth: 260, flex: 1 }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-2)' }}>
                      <strong style={{ fontFamily: 'var(--font-mono)', fontSize: 'var(--text-sm)' }}>
                        {job.jobKey}
                      </strong>
                      <StatusBadge tone={job.enabled ? 'success' : 'neutral'}>
                        {job.enabled ? `Every ${formatInterval(job.intervalMs)}` : 'Paused'}
                      </StatusBadge>
                      {job.lastStatus ? (
                        <StatusBadge tone={job.lastStatus === 'succeeded' ? 'info' : 'danger'}>
                          {job.lastStatus}
                        </StatusBadge>
                      ) : null}
                    </div>
                    <div style={{ fontSize: 'var(--text-xs)', color: 'var(--color-text-secondary)', marginTop: 4 }}>
                      {job.description}
                    </div>
                    {job.lastResult ? (
                      <div style={{ fontSize: 'var(--text-xs)', fontFamily: 'var(--font-mono)', marginTop: 4, color: 'var(--color-text-muted)' }}>
                        Runs: {job.runCount} · Last: {JSON.stringify(job.lastResult)}
                      </div>
                    ) : null}
                  </div>
                  <div style={{ display: 'flex', gap: 'var(--space-2)' }}>
                    <Button
                      size="sm"
                      variant="secondary"
                      disabled={busyKey !== null}
                      onClick={() => void handleToggleJob(job)}
                    >
                      {job.enabled ? 'Pause' : 'Enable'}
                    </Button>
                    <Button
                      size="sm"
                      variant="primary"
                      loading={busyKey === job.jobKey}
                      disabled={busyKey !== null && busyKey !== job.jobKey}
                      onClick={() => void handleRunJob(job.jobKey)}
                    >
                      Run Now
                    </Button>
                  </div>
                </div>
              ))}
            </div>
          </CardBody>
        </Card>
      ) : null}

      {data ? (
        <Card>
          <CardHeader
            title="GET /api/v1/health"
            description="Validated against HealthCheckResponseSchema from @ops/contracts."
            actions={<StatusBadge tone="success">{data.data.status.toUpperCase()}</StatusBadge>}
          />
          <CardBody>
            <pre
              style={{
                margin: 0,
                padding: 'var(--space-4)',
                backgroundColor: 'var(--color-surface-muted)',
                borderRadius: 'var(--radius-md)',
                fontFamily: 'var(--font-mono)',
                fontSize: 'var(--text-xs)',
                overflowX: 'auto',
              }}
            >
              {JSON.stringify(data, null, 2)}
            </pre>
          </CardBody>
        </Card>
      ) : null}
    </AppShell>
  );
}
