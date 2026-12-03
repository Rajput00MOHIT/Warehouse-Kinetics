import type {
  CreateConnectorInput,
  IntegrationConnector,
  IntegrationInboundEvent,
  IntegrationOutboxItem,
  ListConnectorsQuery,
  ListInboundEventsQuery,
  ListOutboxQuery,
  RotateCredentialInput,
  UpdateConnectorInput,
} from '@ops/contracts';
import { apiFetch } from './apiClient.js';

function buildQuery(params: Record<string, string | number | undefined>): string {
  const qs = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    if (v !== undefined && v !== '') qs.set(k, String(v));
  }
  return qs.toString();
}

export async function listConnectors(
  query: Partial<ListConnectorsQuery> = {},
): Promise<IntegrationConnector[]> {
  const qs = buildQuery({
    page: query.page ?? 1,
    pageSize: query.pageSize ?? 25,
    warehouseId: query.warehouseId,
    status: query.status,
  });
  return apiFetch(`/api/v1/integrations/connectors?${qs}`);
}

export async function createConnector(input: CreateConnectorInput): Promise<IntegrationConnector> {
  return apiFetch('/api/v1/integrations/connectors', {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export async function updateConnector(
  connectorId: string,
  input: UpdateConnectorInput,
): Promise<IntegrationConnector> {
  return apiFetch(`/api/v1/integrations/connectors/${connectorId}`, {
    method: 'PATCH',
    body: JSON.stringify(input),
  });
}

export async function rotateCredential(
  connectorId: string,
  input: RotateCredentialInput,
): Promise<IntegrationConnector> {
  return apiFetch(`/api/v1/integrations/connectors/${connectorId}/rotate-credential`, {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export async function listInboundEvents(
  query: Partial<ListInboundEventsQuery> = {},
): Promise<IntegrationInboundEvent[]> {
  const qs = buildQuery({
    page: query.page ?? 1,
    pageSize: query.pageSize ?? 25,
    warehouseId: query.warehouseId,
    connectorId: query.connectorId,
    processingStatus: query.processingStatus,
  });
  return apiFetch(`/api/v1/integrations/inbound-events?${qs}`);
}

export async function listOutbox(
  query: Partial<ListOutboxQuery> = {},
): Promise<IntegrationOutboxItem[]> {
  const qs = buildQuery({
    page: query.page ?? 1,
    pageSize: query.pageSize ?? 25,
    warehouseId: query.warehouseId,
    connectorId: query.connectorId,
    status: query.status,
  });
  return apiFetch(`/api/v1/integrations/outbox?${qs}`);
}

export async function processOutboxBatch(): Promise<{ processed: number }> {
  return apiFetch('/api/v1/integrations/outbox/process', {
    method: 'POST',
  });
}

export async function replayOutboxEvent(outboxId: string): Promise<IntegrationOutboxItem> {
  return apiFetch(`/api/v1/integrations/outbox/${outboxId}/replay`, {
    method: 'POST',
  });
}
