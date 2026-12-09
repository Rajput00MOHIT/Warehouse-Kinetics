import type {
  ApproveBillingAdjustmentInput,
  BillableEvent,
  BillingActivityCatalogItem,
  BillingAdjustment,
  BillingRun,
  BillingRunVersionInput,
  BillingStatement,
  BillingStorageSnapshot,
  CaptureStorageSnapshotsInput,
  CreateBillingAdjustmentInput,
  CreateBillingRunInput,
  IngestBillableEventInput,
  ListBillableEventsQuery,
  ListBillingAdjustmentsQuery,
  ListBillingRunsQuery,
  ListBillingStatementsQuery,
  PaginationMeta,
  RejectBillingAdjustmentInput,
} from '@ops/contracts';
import { apiFetch } from './apiClient.js';

export async function listBillingActivityCatalog(): Promise<BillingActivityCatalogItem[]> {
  return apiFetch('/api/v1/billing/activity-catalog');
}

export async function captureStorageSnapshots(
  input: CaptureStorageSnapshotsInput,
): Promise<BillingStorageSnapshot[]> {
  return apiFetch('/api/v1/billing/storage-snapshots/capture', {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export async function listBillableEvents(
  query: Partial<ListBillableEventsQuery> = {},
): Promise<{ items: BillableEvent[]; pagination: PaginationMeta }> {
  const qs = new URLSearchParams();
  qs.set('page', String(query.page ?? 1));
  qs.set('pageSize', String(query.pageSize ?? 25));
  if (query.warehouseId) qs.set('warehouseId', query.warehouseId);
  if (query.clientId) qs.set('clientId', query.clientId);
  if (query.status) qs.set('status', query.status);
  if (query.activityType) qs.set('activityType', query.activityType);
  return apiFetch(`/api/v1/billing/events?${qs.toString()}`);
}

export async function ingestBillableEvent(input: IngestBillableEventInput): Promise<BillableEvent> {
  return apiFetch('/api/v1/billing/events/ingest', {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export async function rerateBillableEvent(eventId: string): Promise<BillableEvent> {
  return apiFetch(`/api/v1/billing/events/${eventId}/re-rate`, {
    method: 'POST',
  });
}

export async function listBillingRuns(
  query: Partial<ListBillingRunsQuery> = {},
): Promise<{ items: BillingRun[]; pagination: PaginationMeta }> {
  const qs = new URLSearchParams();
  qs.set('page', String(query.page ?? 1));
  qs.set('pageSize', String(query.pageSize ?? 25));
  if (query.warehouseId) qs.set('warehouseId', query.warehouseId);
  if (query.clientId) qs.set('clientId', query.clientId);
  if (query.status) qs.set('status', query.status);
  return apiFetch(`/api/v1/billing/runs?${qs.toString()}`);
}

export async function getBillingRun(runId: string): Promise<BillingRun> {
  return apiFetch(`/api/v1/billing/runs/${runId}`);
}

export async function createBillingRun(input: CreateBillingRunInput): Promise<BillingRun> {
  return apiFetch('/api/v1/billing/runs', {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export async function approveBillingRun(
  runId: string,
  input: BillingRunVersionInput,
): Promise<BillingRun> {
  return apiFetch(`/api/v1/billing/runs/${runId}/approve`, {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export async function finalizeBillingRun(
  runId: string,
  input: BillingRunVersionInput,
): Promise<BillingRun> {
  return apiFetch(`/api/v1/billing/runs/${runId}/finalize`, {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export async function cancelBillingRun(
  runId: string,
  input: BillingRunVersionInput,
): Promise<BillingRun> {
  return apiFetch(`/api/v1/billing/runs/${runId}/cancel`, {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export async function listBillingStatements(
  query: Partial<ListBillingStatementsQuery> = {},
): Promise<{ items: BillingStatement[]; pagination: PaginationMeta }> {
  const qs = new URLSearchParams();
  qs.set('page', String(query.page ?? 1));
  qs.set('pageSize', String(query.pageSize ?? 25));
  if (query.warehouseId) qs.set('warehouseId', query.warehouseId);
  if (query.clientId) qs.set('clientId', query.clientId);
  if (query.status) qs.set('status', query.status);
  return apiFetch(`/api/v1/billing/statements?${qs.toString()}`);
}

export async function getBillingStatement(statementId: string): Promise<BillingStatement> {
  return apiFetch(`/api/v1/billing/statements/${statementId}`);
}

export async function listBillingAdjustments(
  query: Partial<ListBillingAdjustmentsQuery> = {},
): Promise<{ items: BillingAdjustment[]; pagination: PaginationMeta }> {
  const qs = new URLSearchParams();
  qs.set('page', String(query.page ?? 1));
  qs.set('pageSize', String(query.pageSize ?? 25));
  if (query.warehouseId) qs.set('warehouseId', query.warehouseId);
  if (query.statementId) qs.set('statementId', query.statementId);
  if (query.status) qs.set('status', query.status);
  return apiFetch(`/api/v1/billing/adjustments?${qs.toString()}`);
}

export async function createBillingAdjustment(
  input: CreateBillingAdjustmentInput,
): Promise<BillingAdjustment> {
  return apiFetch('/api/v1/billing/adjustments', {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export async function approveBillingAdjustment(
  adjustmentId: string,
  input: ApproveBillingAdjustmentInput,
): Promise<BillingAdjustment> {
  return apiFetch(`/api/v1/billing/adjustments/${adjustmentId}/approve`, {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export async function rejectBillingAdjustment(
  adjustmentId: string,
  input: RejectBillingAdjustmentInput,
): Promise<BillingAdjustment> {
  return apiFetch(`/api/v1/billing/adjustments/${adjustmentId}/reject`, {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export async function sendStatementReminder(
  statementId: string,
): Promise<{ statement: BillingStatement; emailStatus: string; recipientEmail: string | null }> {
  return apiFetch(`/api/v1/billing/statements/${statementId}/remind`, {
    method: 'POST',
    body: JSON.stringify({}),
  });
}

export async function updateStatementPaymentStatus(
  statementId: string,
  paymentStatus: 'unpaid' | 'partially_paid' | 'paid',
): Promise<BillingStatement> {
  return apiFetch(`/api/v1/billing/statements/${statementId}/payment-status`, {
    method: 'POST',
    body: JSON.stringify({ paymentStatus }),
  });
}

export async function rerateAllHeldEvents(
  filter?: { clientId?: string; warehouseId?: string },
): Promise<{ scanned: number; reratedCount: number; stillHeldCount: number }> {
  return apiFetch('/api/v1/billing/events/rerate-held', {
    method: 'POST',
    body: JSON.stringify(filter ?? {}),
  });
}
