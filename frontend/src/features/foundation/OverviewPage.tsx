import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Alert, Button, Card, CardBody, CardHeader, StatusBadge } from '@ops/ui';
import type { HealthCheckResponse } from '@ops/contracts';
import { AppShell } from '../../layouts/AppShell.js';
import { fetchApiHealth } from '../../services/apiClient.js';

export function OverviewPage() {
  const [health, setHealth] = useState<HealthCheckResponse | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    fetchApiHealth()
      .then((res) => {
        if (active) setHealth(res);
      })
      .catch((err: unknown) => {
        if (active) {
          setError(err instanceof Error ? err.message : 'API unreachable');
        }
      });
    return () => {
      active = false;
    };
  }, []);

  return (
    <AppShell
      title="WMS Platform — Developer & Architecture Overview"
      subtitle="Full-stack 3PL Warehouse Management System (WH-01 through WH-15 + Extended Operational Modules)."
      breadcrumbs={[{ label: 'Platform' }, { label: 'Developer Overview' }]}
      headerActions={
        <Link to="/dev/design-system" style={{ textDecoration: 'none' }}>
          <Button variant="primary" size="md">
            Open Design System Showcase
          </Button>
        </Link>
      }
    >
      <Alert tone="success" title="Platform Status — Operational Modules & 16-Gap Remediation">
        Core WMS modules (WH-01..WH-15), Mobile Scan (@ops/scan-web), Client Portal, Work
        Orchestration, Employee Management (/users), Persistent File Storage (/api/v1/files),
        and Notification/Printer abstractions are implemented. External IdP (OIDC), physical
        printer hardware, live SMTP/Twilio/FCM, and live Shiprocket credentials remain
        environment-configurable.
      </Alert>

      <div className="grid-2">
        <Card>
          <CardHeader
            title="Monorepo Workspaces"
            description="5-workspace architecture sharing contracts and UI tokens."
          />
          <CardBody>
            <ul style={{ margin: 0, paddingLeft: '1.25rem', color: 'var(--color-text-secondary)' }}>
              <li>
                <code>frontend/</code> — React + Vite Web Admin, Operations & Client Portal (@ops/web)
              </li>
              <li>
                <code>scan-web/</code> — Mobile Floor Scan App with ZXing/BarcodeDetector & Offline Queue (@ops/scan-web)
              </li>
              <li>
                <code>backend/</code> — Fastify Modular Monolith + PostgreSQL (0001–0046 migrations) (@ops/api)
              </li>
              <li>
                <code>packages/contracts/</code> — Shared Zod schemas, RBAC roles & API envelopes (@ops/contracts)
              </li>
              <li>
                <code>packages/ui/</code> — Semantic design tokens & reusable enterprise components (@ops/ui)
              </li>
            </ul>
          </CardBody>
        </Card>

        <Card>
          <CardHeader
            title="Backend Connectivity"
            description="Live verification against /api/v1/health."
            actions={
              health ? (
                <StatusBadge tone="success">Connected</StatusBadge>
              ) : error ? (
                <StatusBadge tone="warning">Offline</StatusBadge>
              ) : (
                <StatusBadge tone="neutral">Checking</StatusBadge>
              )
            }
          />
          <CardBody>
            {health ? (
              <div style={{ fontSize: 'var(--text-sm)', color: 'var(--color-text-secondary)' }}>
                <div>
                  <strong>Service:</strong> {health.data.service} ({health.data.version})
                </div>
                <div>
                  <strong>Environment:</strong> {health.data.environment}
                </div>
                <div>
                  <strong>Database Status:</strong> {health.data.dependencies.database} (PostgreSQL 16+, migrations 0001–0046)
                </div>
              </div>
            ) : error ? (
              <div style={{ fontSize: 'var(--text-sm)', color: 'var(--color-text-secondary)' }}>
                API server is not running locally ({error}). Run <code>npm run dev:api</code> to
                verify live connectivity.
              </div>
            ) : (
              <div style={{ fontSize: 'var(--text-sm)', color: 'var(--color-text-secondary)' }}>
                Checking API server status...
              </div>
            )}
          </CardBody>
        </Card>
      </div>
    </AppShell>
  );
}
