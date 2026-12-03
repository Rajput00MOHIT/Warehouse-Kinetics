import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  WH15_MANAGE_ROLES,
  type IntegrationAuthMode,
  type IntegrationConnector,
  type IntegrationConnectorStatus,
  type IntegrationConnectorType,
  type IntegrationCredentialKind,
  type IntegrationInboundEvent,
  type IntegrationOutboxItem,
} from '@ops/contracts';
import { Button, ConfirmationDialog, Drawer, StatusBadge, useToast } from '@ops/ui';
import { Plus, RefreshCw, RotateCw } from 'lucide-react';
import { useAuth } from '../../app/AuthContext.js';
import { AppShell } from '../../layouts/AppShell.js';
import { WarehouseLookup } from '../../components/EntityLookups.js';
import {
  createConnector,
  listConnectors,
  listInboundEvents,
  listOutbox,
  processOutboxBatch,
  replayOutboxEvent,
  rotateCredential,
  updateConnector,
} from '../../services/wh15Client.js';

type ActiveTab = 'connectors' | 'monitoring' | 'dlq';

const STATUS_TONE: Record<IntegrationConnectorStatus, 'success' | 'warning' | 'danger' | 'neutral'> = {
  active: 'success',
  draft: 'neutral',
  paused: 'warning',
  disabled: 'danger',
  retired: 'neutral',
};

export function IntegrationsWorkspacePage() {
  const { hasAnyRole } = useAuth();
  const { pushToast } = useToast();
  const canManage = hasAnyRole(WH15_MANAGE_ROLES);

  const [activeTab, setActiveTab] = useState<ActiveTab>('connectors');
  const [warehouseId, setWarehouseId] = useState<string>('');
  const [loading, setLoading] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [connectors, setConnectors] = useState<IntegrationConnector[]>([]);
  const [inboundEvents, setInboundEvents] = useState<IntegrationInboundEvent[]>([]);
  const [outboxItems, setOutboxItems] = useState<IntegrationOutboxItem[]>([]);
  const [dlqItems, setDlqItems] = useState<IntegrationOutboxItem[]>([]);

  // Create Connector Drawer
  const [createOpen, setCreateOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [newWarehouseId, setNewWarehouseId] = useState('');
  const [newCode, setNewCode] = useState('');
  const [newName, setNewName] = useState('');
  const [newType, setNewType] = useState<IntegrationConnectorType>('bidirectional');
  const [newAuthMode, setNewAuthMode] = useState<IntegrationAuthMode>('hmac_sha256');
  const [newEndpointUrl, setNewEndpointUrl] = useState('');
  const [newSigningSecret, setNewSigningSecret] = useState('');
  const [newApiKey, setNewApiKey] = useState('');

  // Rotate Credential Drawer
  const [rotateTarget, setRotateTarget] = useState<IntegrationConnector | null>(null);
  const [rotateKind, setRotateKind] = useState<IntegrationCredentialKind>('signing_secret');
  const [rotateSecret, setRotateSecret] = useState('');
  const [rotateGrace, setRotateGrace] = useState(false);

  // DLQ Replay Confirmation
  const [replayTarget, setReplayTarget] = useState<IntegrationOutboxItem | null>(null);
  const [replayingId, setReplayingId] = useState<string | null>(null);

  const loadWorkspace = useCallback(async () => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const whFilter = warehouseId || undefined;
      const [connRes, inbRes, outRes, dlqRes] = await Promise.all([
        listConnectors({ warehouseId: whFilter, pageSize: 50 }),
        listInboundEvents({ warehouseId: whFilter, pageSize: 25 }),
        listOutbox({ warehouseId: whFilter, pageSize: 25 }),
        listOutbox({ warehouseId: whFilter, status: 'dead_letter', pageSize: 50 }),
      ]);
      setConnectors(connRes);
      setInboundEvents(inbRes);
      setOutboxItems(outRes);
      setDlqItems(dlqRes);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to load integrations workspace.');
    } finally {
      setLoading(false);
    }
  }, [warehouseId]);

  useEffect(() => {
    void loadWorkspace();
  }, [loadWorkspace]);

  const connectorNameById = useMemo(() => {
    const map = new Map<string, string>();
    for (const c of connectors) map.set(c.id, `${c.connectorCode} (${c.name})`);
    return map;
  }, [connectors]);

  async function handleCreateConnector() {
    setSubmitting(true);
    try {
      await createConnector({
        warehouseId: newWarehouseId,
        connectorCode: newCode.trim(),
        name: newName.trim(),
        connectorType: newType,
        authMode: newAuthMode,
        endpointUrl: newType === 'inbound_webhook' ? undefined : newEndpointUrl.trim(),
        subscribedEvents: [],
        configMetadata: {},
        signingSecret:
          newAuthMode === 'hmac_sha256' || newAuthMode === 'hmac_and_api_key'
            ? newSigningSecret
            : undefined,
        apiKey:
          newAuthMode === 'api_key' || newAuthMode === 'hmac_and_api_key' ? newApiKey : undefined,
      });
      // Clear secret fields immediately
      setNewSigningSecret('');
      setNewApiKey('');
      setNewCode('');
      setNewName('');
      setNewEndpointUrl('');
      setCreateOpen(false);
      pushToast({ title: 'Connector created', tone: 'success' });
      await loadWorkspace();
    } catch (err) {
      pushToast({
        title: 'Create connector failed',
        description: err instanceof Error ? err.message : 'Request failed.',
        tone: 'danger',
      });
    } finally {
      setSubmitting(false);
    }
  }

  async function handleStatusTransition(
    connector: IntegrationConnector,
    nextStatus: IntegrationConnectorStatus,
  ) {
    try {
      await updateConnector(connector.id, { version: connector.version, status: nextStatus });
      pushToast({ title: `Connector ${nextStatus}`, tone: 'success' });
      await loadWorkspace();
    } catch (err) {
      pushToast({
        title: 'Status update failed',
        description: err instanceof Error ? err.message : 'Request failed.',
        tone: 'danger',
      });
    }
  }

  async function handleRotateCredential() {
    if (!rotateTarget) return;
    setSubmitting(true);
    try {
      await rotateCredential(rotateTarget.id, {
        credentialKind: rotateKind,
        newSecret: rotateSecret,
        keepGraceWindow: rotateGrace,
      });
      setRotateSecret('');
      setRotateTarget(null);
      pushToast({ title: 'Credential rotated', tone: 'success' });
      await loadWorkspace();
    } catch (err) {
      pushToast({
        title: 'Rotation failed',
        description: err instanceof Error ? err.message : 'Request failed.',
        tone: 'danger',
      });
    } finally {
      setSubmitting(false);
    }
  }

  async function handleConfirmReplay() {
    if (!replayTarget) return;
    setReplayingId(replayTarget.id);
    try {
      await replayOutboxEvent(replayTarget.id);
      setReplayTarget(null);
      pushToast({ title: 'Dead-letter event queued for replay', tone: 'success' });
      await loadWorkspace();
    } catch (err) {
      pushToast({
        title: 'Replay failed',
        description: err instanceof Error ? err.message : 'Request failed.',
        tone: 'danger',
      });
    } finally {
      setReplayingId(null);
    }
  }

  async function handleRunOutboxBatch() {
    try {
      const res = await processOutboxBatch();
      pushToast({ title: `Processed ${res.processed} outbox item(s)`, tone: 'info' });
      await loadWorkspace();
    } catch (err) {
      pushToast({
        title: 'Outbox dispatch failed',
        description: err instanceof Error ? err.message : 'Request failed.',
        tone: 'danger',
      });
    }
  }

  return (
    <AppShell
      title="Integrations & Automation"
      subtitle="Webhook connectors, outbox delivery monitoring, and dead-letter queue replay"
      breadcrumbs={[{ label: 'Integrations & Automation' }]}
      workspaceContext="WH-15 Integrations"
      headerActions={
        <div className="flex flex-wrap items-center gap-2">
          {canManage && (
            <>
              <Button variant="secondary" size="sm" onClick={handleRunOutboxBatch}>
                <RotateCw className="mr-1.5 h-4 w-4" aria-hidden="true" />
                Send pending updates
              </Button>
              <Button variant="primary" size="sm" onClick={() => setCreateOpen(true)}>
                <Plus className="mr-1.5 h-4 w-4" aria-hidden="true" />
                New Connector
              </Button>
            </>
          )}
          <Button variant="secondary" size="sm" onClick={() => void loadWorkspace()} disabled={loading}>
            <RefreshCw className="mr-1.5 h-4 w-4" aria-hidden="true" />
            Refresh
          </Button>
        </div>
      }
    >
      {/* Warehouse Filter */}
      <section className="mb-4 flex flex-wrap items-start justify-between gap-3 rounded border border-[#E2E7EF] bg-white p-3">
        <div className="w-72 max-w-full">
          <label htmlFor="wh15-warehouse" className="mb-1 block text-xs font-medium text-[#596579]">
            Warehouse Scope
          </label>
          <WarehouseLookup
            id="wh15-warehouse"
            ariaLabel="Warehouse Scope"
            value={warehouseId}
            onChange={setWarehouseId}
            emptyOptionLabel="All Authorized Warehouses"
          />
        </div>

        <div className="self-center text-xs text-[#596579]">
          Connectors: <strong>{connectors.length}</strong> · Open DLQ: <strong>{dlqItems.length}</strong>
        </div>
      </section>

      {/* Tabs */}
      <nav aria-label="Integrations sections" className="mb-4 flex gap-1 border-b border-[#E2E7EF]">
        {(
          [
            ['connectors', `Connectors (${connectors.length})`],
            ['monitoring', `Delivery & Inbound Monitoring (${outboxItems.length + inboundEvents.length})`],
            ['dlq', `Dead-Letter Queue (${dlqItems.length})`],
          ] as const
        ).map(([key, label]) => (
          <button
            key={key}
            type="button"
            onClick={() => setActiveTab(key)}
            className={`border-b-2 px-3 py-2 text-sm font-medium focus:outline-none ${
              activeTab === key
                ? 'border-[#1B2CC1] text-[#1B2CC1]'
                : 'border-transparent text-[#596579] hover:text-[#111827]'
            }`}
          >
            {label}
          </button>
        ))}
      </nav>

      {errorMsg && (
        <div
          role="alert"
          className="mb-4 flex items-center justify-between rounded border border-red-300 bg-red-50 px-3 py-2 text-sm text-red-900"
        >
          <span>{errorMsg}</span>
          <Button variant="secondary" size="sm" onClick={() => void loadWorkspace()}>
            Retry
          </Button>
        </div>
      )}

      {loading && (
        <div className="rounded border border-[#E2E7EF] bg-white p-6 text-sm text-[#596579]">
          Loading integrations workspace...
        </div>
      )}

      {/* Connectors Tab */}
      {!loading && activeTab === 'connectors' && (
        <div className="rounded border border-[#E2E7EF] bg-white">
          {connectors.length === 0 ? (
            <div className="p-6 text-sm text-[#596579]">No integration connectors configured.</div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-left text-sm">
                <thead className="bg-[#F5F7FB] text-xs uppercase text-[#596579]">
                  <tr>
                    <th className="px-4 py-2">Code / Name</th>
                    <th className="px-4 py-2">Type</th>
                    <th className="px-4 py-2">Auth Mode</th>
                    <th className="px-4 py-2">Status</th>
                    <th className="px-4 py-2">Masked Credentials</th>
                    {canManage && <th className="px-4 py-2">Actions</th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E2E7EF]">
                  {connectors.map((c) => (
                    <tr key={c.id}>
                      <td className="px-4 py-2">
                        <div className="font-medium text-[#111827]">{c.connectorCode}</div>
                        <div className="text-xs text-[#596579]">{c.name}</div>
                      </td>
                      <td className="px-4 py-2">{c.connectorType}</td>
                      <td className="px-4 py-2">{c.authMode}</td>
                      <td className="px-4 py-2">
                        <StatusBadge tone={STATUS_TONE[c.status]}>{c.status}</StatusBadge>
                      </td>
                      <td className="px-4 py-2 text-xs text-[#596579]">
                        {c.credentialHints.length === 0
                          ? 'None'
                          : c.credentialHints.map((h) => `${h.credentialKind} v${h.keyVersion}: ${h.maskedHint}`).join(' · ')}
                      </td>
                      {canManage && (
                        <td className="px-4 py-2">
                          <div className="flex flex-wrap gap-1.5">
                            {c.status !== 'active' && c.status !== 'retired' && (
                              <Button
                                size="sm"
                                variant="secondary"
                                onClick={() => void handleStatusTransition(c, 'active')}
                              >
                                Activate
                              </Button>
                            )}
                            {c.status === 'active' && (
                              <Button
                                size="sm"
                                variant="secondary"
                                onClick={() => void handleStatusTransition(c, 'paused')}
                              >
                                Pause
                              </Button>
                            )}
                            <Button size="sm" variant="secondary" onClick={() => setRotateTarget(c)}>
                              Rotate Secret
                            </Button>
                          </div>
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* Monitoring Tab */}
      {!loading && activeTab === 'monitoring' && (
        <div className="space-y-4">
          <div className="rounded border border-[#E2E7EF] bg-white">
            <div className="border-b border-[#E2E7EF] px-4 py-2.5">
              <h2 className="text-sm font-semibold text-[#111827]">Outbound Outbox Deliveries</h2>
            </div>
            {outboxItems.length === 0 ? (
              <div className="p-4 text-sm text-[#596579]">No outbound outbox deliveries recorded.</div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full border-collapse text-left text-sm">
                  <thead className="bg-[#F5F7FB] text-xs uppercase text-[#596579]">
                    <tr>
                      <th className="px-4 py-2">Connector</th>
                      <th className="px-4 py-2">Event Type</th>
                      <th className="px-4 py-2">Status</th>
                      <th className="px-4 py-2">Attempts</th>
                      <th className="px-4 py-2">Next Retry</th>
                      <th className="px-4 py-2">Last Error</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E2E7EF]">
                    {outboxItems.map((item) => (
                      <tr key={item.id}>
                        <td className="px-4 py-2">{connectorNameById.get(item.connectorId) ?? item.connectorId}</td>
                        <td className="px-4 py-2">{item.eventType}</td>
                        <td className="px-4 py-2">{item.status}</td>
                        <td className="px-4 py-2">
                          {item.attemptCount} / {item.maxAttempts}
                        </td>
                        <td className="px-4 py-2 text-xs">{item.nextAttemptAt}</td>
                        <td className="px-4 py-2 text-xs text-[#596579]">{item.lastError ?? '—'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          <div className="rounded border border-[#E2E7EF] bg-white">
            <div className="border-b border-[#E2E7EF] px-4 py-2.5">
              <h2 className="text-sm font-semibold text-[#111827]">Inbound Webhook Events</h2>
            </div>
            {inboundEvents.length === 0 ? (
              <div className="p-4 text-sm text-[#596579]">No inbound webhook events recorded.</div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full border-collapse text-left text-sm">
                  <thead className="bg-[#F5F7FB] text-xs uppercase text-[#596579]">
                    <tr>
                      <th className="px-4 py-2">External Event ID</th>
                      <th className="px-4 py-2">Type</th>
                      <th className="px-4 py-2">Signature</th>
                      <th className="px-4 py-2">Status</th>
                      <th className="px-4 py-2">Target</th>
                      <th className="px-4 py-2">Received</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E2E7EF]">
                    {inboundEvents.map((ev) => (
                      <tr key={ev.id}>
                        <td className="px-4 py-2 font-mono text-xs">{ev.externalEventId}</td>
                        <td className="px-4 py-2">{ev.eventType}</td>
                        <td className="px-4 py-2">{ev.signatureStatus}</td>
                        <td className="px-4 py-2">{ev.processingStatus}</td>
                        <td className="px-4 py-2 text-xs">{ev.targetModule ?? '—'}</td>
                        <td className="px-4 py-2 text-xs">{ev.receivedAt}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Dead-Letter Queue Tab */}
      {!loading && activeTab === 'dlq' && (
        <div className="rounded border border-[#E2E7EF] bg-white">
          <div className="border-b border-[#E2E7EF] px-4 py-2.5">
            <h2 className="text-sm font-semibold text-[#111827]">Dead-Letter Queue (DLQ)</h2>
          </div>
          {dlqItems.length === 0 ? (
            <div className="p-6 text-sm text-[#596579]">No dead-lettered deliveries.</div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-left text-sm">
                <thead className="bg-[#F5F7FB] text-xs uppercase text-[#596579]">
                  <tr>
                    <th className="px-4 py-2">Connector</th>
                    <th className="px-4 py-2">Event Type</th>
                    <th className="px-4 py-2">Attempts</th>
                    <th className="px-4 py-2">HTTP / Error</th>
                    <th className="px-4 py-2">Correlation ID</th>
                    {canManage && <th className="px-4 py-2">Action</th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E2E7EF]">
                  {dlqItems.map((item) => (
                    <tr key={item.id}>
                      <td className="px-4 py-2">{connectorNameById.get(item.connectorId) ?? item.connectorId}</td>
                      <td className="px-4 py-2">{item.eventType}</td>
                      <td className="px-4 py-2">
                        {item.attemptCount} / {item.maxAttempts}
                      </td>
                      <td className="px-4 py-2 text-xs text-red-700">
                        {item.lastHttpStatus ? `HTTP ${item.lastHttpStatus}: ` : ''}
                        {item.lastError ?? 'Delivery failed'}
                      </td>
                      <td className="px-4 py-2 font-mono text-xs">{item.correlationId}</td>
                      {canManage && (
                        <td className="px-4 py-2">
                          <Button
                            size="sm"
                            variant="secondary"
                            disabled={replayingId === item.id}
                            onClick={() => setReplayTarget(item)}
                          >
                            Replay
                          </Button>
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* Create Connector Drawer */}
      <Drawer
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title="New Integration Connector"
      >
        <div className="space-y-3 text-sm">
          <div>
            <label htmlFor="new-conn-wh" className="mb-1 block text-xs font-medium text-[#596579]">
              Warehouse
            </label>
            <WarehouseLookup
              id="new-conn-wh"
              ariaLabel="Warehouse"
              value={newWarehouseId}
              onChange={setNewWarehouseId}
              required
            />
          </div>
          <div>
            <label htmlFor="new-conn-code" className="mb-1 block text-xs font-medium text-[#596579]">
              Connector Code
            </label>
            <input
              id="new-conn-code"
              value={newCode}
              onChange={(e) => setNewCode(e.target.value)}
              placeholder="ERP-PROD-01"
              className="h-9 w-full rounded border border-[#CBD3E0] px-2.5"
            />
          </div>
          <div>
            <label htmlFor="new-conn-name" className="mb-1 block text-xs font-medium text-[#596579]">
              Name
            </label>
            <input
              id="new-conn-name"
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              placeholder="ERP Webhook Connector"
              className="h-9 w-full rounded border border-[#CBD3E0] px-2.5"
            />
          </div>
          <div>
            <label htmlFor="new-conn-type" className="mb-1 block text-xs font-medium text-[#596579]">
              Type
            </label>
            <select
              id="new-conn-type"
              value={newType}
              onChange={(e) => setNewType(e.target.value as IntegrationConnectorType)}
              className="h-9 w-full rounded border border-[#CBD3E0] px-2.5"
            >
              <option value="inbound_webhook">inbound_webhook</option>
              <option value="outbound_webhook">outbound_webhook</option>
              <option value="bidirectional">bidirectional</option>
            </select>
          </div>
          <div>
            <label htmlFor="new-conn-auth" className="mb-1 block text-xs font-medium text-[#596579]">
              Auth Mode
            </label>
            <select
              id="new-conn-auth"
              value={newAuthMode}
              onChange={(e) => setNewAuthMode(e.target.value as IntegrationAuthMode)}
              className="h-9 w-full rounded border border-[#CBD3E0] px-2.5"
            >
              <option value="hmac_sha256">hmac_sha256</option>
              <option value="api_key">api_key</option>
              <option value="hmac_and_api_key">hmac_and_api_key</option>
            </select>
          </div>
          {newType !== 'inbound_webhook' && (
            <div>
              <label htmlFor="new-conn-url" className="mb-1 block text-xs font-medium text-[#596579]">
                Endpoint URL (HTTPS in production)
              </label>
              <input
                id="new-conn-url"
                value={newEndpointUrl}
                onChange={(e) => setNewEndpointUrl(e.target.value)}
                placeholder="https://erp.example.com/webhooks"
                className="h-9 w-full rounded border border-[#CBD3E0] px-2.5"
              />
            </div>
          )}
          {(newAuthMode === 'hmac_sha256' || newAuthMode === 'hmac_and_api_key') && (
            <div>
              <label htmlFor="new-conn-hmac" className="mb-1 block text-xs font-medium text-[#596579]">
                Signing Secret (min 16 chars; encrypted at rest, never shown again)
              </label>
              <input
                id="new-conn-hmac"
                type="password"
                value={newSigningSecret}
                onChange={(e) => setNewSigningSecret(e.target.value)}
                className="h-9 w-full rounded border border-[#CBD3E0] px-2.5"
              />
            </div>
          )}
          {(newAuthMode === 'api_key' || newAuthMode === 'hmac_and_api_key') && (
            <div>
              <label htmlFor="new-conn-key" className="mb-1 block text-xs font-medium text-[#596579]">
                API Key Token (min 16 chars; hashed at rest)
              </label>
              <input
                id="new-conn-key"
                type="password"
                value={newApiKey}
                onChange={(e) => setNewApiKey(e.target.value)}
                className="h-9 w-full rounded border border-[#CBD3E0] px-2.5"
              />
            </div>
          )}
          <div className="pt-2">
            <Button variant="primary" onClick={() => void handleCreateConnector()} disabled={submitting}>
              {submitting ? 'Creating...' : 'Create Connector'}
            </Button>
          </div>
        </div>
      </Drawer>

      {/* Rotate Credential Drawer */}
      <Drawer
        open={Boolean(rotateTarget)}
        onClose={() => {
          setRotateTarget(null);
          setRotateSecret('');
        }}
        title={`Rotate Credential — ${rotateTarget?.connectorCode ?? ''}`}
      >
        <div className="space-y-3 text-sm">
          <div>
            <label htmlFor="rot-kind" className="mb-1 block text-xs font-medium text-[#596579]">
              Credential Kind
            </label>
            <select
              id="rot-kind"
              value={rotateKind}
              onChange={(e) => setRotateKind(e.target.value as IntegrationCredentialKind)}
              className="h-9 w-full rounded border border-[#CBD3E0] px-2.5"
            >
              <option value="signing_secret">signing_secret</option>
              <option value="api_key">api_key</option>
            </select>
          </div>
          <div>
            <label htmlFor="rot-secret" className="mb-1 block text-xs font-medium text-[#596579]">
              New Secret (replaces active key; cannot be recovered once saved)
            </label>
            <input
              id="rot-secret"
              type="password"
              value={rotateSecret}
              onChange={(e) => setRotateSecret(e.target.value)}
              className="h-9 w-full rounded border border-[#CBD3E0] px-2.5"
            />
          </div>
          <label className="flex items-center gap-2 text-xs text-[#596579]">
            <input
              type="checkbox"
              checked={rotateGrace}
              onChange={(e) => setRotateGrace(e.target.checked)}
            />
            Keep previous key in rotating grace window
          </label>
          <Button variant="primary" onClick={() => void handleRotateCredential()} disabled={submitting}>
            {submitting ? 'Rotating...' : 'Confirm Rotation'}
          </Button>
        </div>
      </Drawer>

      {/* DLQ Replay Confirmation */}
      <ConfirmationDialog
        open={Boolean(replayTarget)}
        title="Retry failed message"
        description={`Re-queue "${replayTarget?.eventType ?? ''}" (${replayTarget?.id ?? ''}) for delivery? Existing idempotency_key is preserved.`}
        confirmLabel="Confirm Replay"
        onCancel={() => setReplayTarget(null)}
        onConfirm={() => void handleConfirmReplay()}
      />
    </AppShell>
  );
}
