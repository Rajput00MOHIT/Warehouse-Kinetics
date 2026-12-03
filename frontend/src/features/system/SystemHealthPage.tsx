import { useCallback, useEffect, useState } from 'react';
import { Button, Card, CardBody, CardHeader, ErrorState, LoadingState, StatusBadge } from '@ops/ui';
import type { HealthCheckResponse } from '@ops/contracts';
import { AppShell } from '../../layouts/AppShell.js';
import { fetchApiHealth } from '../../services/apiClient.js';

export function SystemHealthPage() {
  const [data, setData] = useState<HealthCheckResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadHealth = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const response = await fetchApiHealth();
      setData(response);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to fetch health status');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadHealth();
  }, [loadHealth]);

  return (
    <AppShell
      title="API Health & Shared Contract Verification"
      subtitle="Validates end-to-end communication between @ops/web, @ops/api, and @ops/contracts."
      breadcrumbs={[
        { label: 'Platform', href: '/' },
        { label: 'API Health' },
      ]}
      headerActions={
        <Button variant="secondary" size="sm" onClick={() => void loadHealth()} loading={loading}>
          Refresh
        </Button>
      }
    >
      {loading && !data ? <LoadingState message="Querying /api/v1/health..." /> : null}
      {error ? <ErrorState description={error} onAction={() => void loadHealth()} /> : null}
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
