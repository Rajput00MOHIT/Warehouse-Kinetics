import type {
  AdjustmentDecisionInput,
  AdjustmentListQuery,
  CreateCycleCountSessionInput,
  CreateInventoryAdjustmentInput,
  CreateWh06ReconciliationInput,
  CycleCountLine,
  CycleCountListQuery,
  CycleCountSession,
  CycleCountSessionActionInput,
  CycleCountSessionDetail,
  InventoryAdjustment,
  InventoryBalance,
  InventoryBalanceListQuery,
  InventoryLedgerEntry,
  InventoryLedgerListQuery,
  PaginationMeta,
  ReconciliationListQuery,
  StateTransitionInput,
  StateTransitionResult,
  SubmitCycleCountLineInput,
  Wh06Reconciliation,
} from '@ops/contracts';
import { apiFetch } from './apiClient.js';

export async function listInventoryBalances(
  query: Partial<InventoryBalanceListQuery> = {},
): Promise<{ items: InventoryBalance[]; pagination: PaginationMeta }> {
  const qs = new URLSearchParams();
  qs.set('page', String(query.page ?? 1));
  qs.set('pageSize', String(query.pageSize ?? 25));
  if (query.warehouseId) qs.set('warehouseId', query.warehouseId);
  if (query.clientId) qs.set('clientId', query.clientId);
  if (query.productId) qs.set('productId', query.productId);
  if (query.locationId) qs.set('locationId', query.locationId);
  if (query.stockState) qs.set('stockState', query.stockState);
  if (query.batchNumber) qs.set('batchNumber', query.batchNumber);
  if (query.serialNumber) qs.set('serialNumber', query.serialNumber);
  if (query.positiveOnly !== undefined) qs.set('positiveOnly', String(query.positiveOnly));
  return apiFetch(`/api/v1/inventory/balances?${qs.toString()}`);
}

export async function listInventoryLedger(
  query: Partial<InventoryLedgerListQuery> = {},
): Promise<{ items: InventoryLedgerEntry[]; pagination: PaginationMeta }> {
  const qs = new URLSearchParams();
  qs.set('page', String(query.page ?? 1));
  qs.set('pageSize', String(query.pageSize ?? 25));
  if (query.warehouseId) qs.set('warehouseId', query.warehouseId);
  if (query.clientId) qs.set('clientId', query.clientId);
  if (query.productId) qs.set('productId', query.productId);
  if (query.locationId) qs.set('locationId', query.locationId);
  if (query.stockState) qs.set('stockState', query.stockState);
  if (query.movementType) qs.set('movementType', query.movementType);
  if (query.sourceEntityId) qs.set('sourceEntityId', query.sourceEntityId);
  return apiFetch(`/api/v1/inventory/ledger?${qs.toString()}`);
}

export async function transitionStockState(
  input: StateTransitionInput,
): Promise<StateTransitionResult> {
  return apiFetch('/api/v1/inventory/state-transitions', {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export async function listInventoryAdjustments(
  query: Partial<AdjustmentListQuery> = {},
): Promise<{ items: InventoryAdjustment[]; pagination: PaginationMeta }> {
  const qs = new URLSearchParams();
  qs.set('page', String(query.page ?? 1));
  qs.set('pageSize', String(query.pageSize ?? 25));
  if (query.warehouseId) qs.set('warehouseId', query.warehouseId);
  if (query.clientId) qs.set('clientId', query.clientId);
  if (query.status) qs.set('status', query.status);
  return apiFetch(`/api/v1/inventory/adjustments?${qs.toString()}`);
}

export async function getInventoryAdjustmentDetail(
  adjustmentId: string,
): Promise<InventoryAdjustment> {
  return apiFetch(`/api/v1/inventory/adjustments/${adjustmentId}`);
}

export async function requestInventoryAdjustment(
  input: CreateInventoryAdjustmentInput,
): Promise<InventoryAdjustment> {
  return apiFetch('/api/v1/inventory/adjustments', {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export async function approveInventoryAdjustment(
  adjustmentId: string,
  input: AdjustmentDecisionInput,
): Promise<InventoryAdjustment> {
  return apiFetch(`/api/v1/inventory/adjustments/${adjustmentId}/approve`, {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export async function rejectInventoryAdjustment(
  adjustmentId: string,
  input: AdjustmentDecisionInput,
): Promise<InventoryAdjustment> {
  return apiFetch(`/api/v1/inventory/adjustments/${adjustmentId}/reject`, {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export async function listCycleCountSessions(
  query: Partial<CycleCountListQuery> = {},
): Promise<{ items: CycleCountSession[]; pagination: PaginationMeta }> {
  const qs = new URLSearchParams();
  qs.set('page', String(query.page ?? 1));
  qs.set('pageSize', String(query.pageSize ?? 25));
  if (query.warehouseId) qs.set('warehouseId', query.warehouseId);
  if (query.status) qs.set('status', query.status);
  return apiFetch(`/api/v1/inventory/cycle-counts?${qs.toString()}`);
}

export async function getCycleCountSessionDetail(
  sessionId: string,
): Promise<CycleCountSessionDetail> {
  return apiFetch(`/api/v1/inventory/cycle-counts/${sessionId}`);
}

export async function createCycleCountSession(
  input: CreateCycleCountSessionInput,
): Promise<CycleCountSessionDetail> {
  return apiFetch('/api/v1/inventory/cycle-counts', {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export async function startCycleCountSession(
  sessionId: string,
  input: CycleCountSessionActionInput,
): Promise<CycleCountSession> {
  return apiFetch(`/api/v1/inventory/cycle-counts/${sessionId}/start`, {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export async function submitCycleCountLine(
  sessionId: string,
  lineId: string,
  input: SubmitCycleCountLineInput,
): Promise<CycleCountLine> {
  return apiFetch(`/api/v1/inventory/cycle-counts/${sessionId}/lines/${lineId}/count`, {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export async function requestCycleCountRecount(
  sessionId: string,
  lineId: string,
): Promise<CycleCountLine> {
  return apiFetch(`/api/v1/inventory/cycle-counts/${sessionId}/lines/${lineId}/request-recount`, {
    method: 'POST',
    body: JSON.stringify({}),
  });
}

export async function approveCycleCountLine(
  sessionId: string,
  lineId: string,
): Promise<CycleCountLine> {
  return apiFetch(`/api/v1/inventory/cycle-counts/${sessionId}/lines/${lineId}/approve`, {
    method: 'POST',
    body: JSON.stringify({}),
  });
}

export async function listWh06Reconciliations(
  query: Partial<ReconciliationListQuery> = {},
): Promise<{ items: Wh06Reconciliation[]; pagination: PaginationMeta }> {
  const qs = new URLSearchParams();
  qs.set('page', String(query.page ?? 1));
  qs.set('pageSize', String(query.pageSize ?? 25));
  if (query.warehouseId) qs.set('warehouseId', query.warehouseId);
  if (query.status) qs.set('status', query.status);
  return apiFetch(`/api/v1/inventory/reconciliations?${qs.toString()}`);
}

export async function createWh06Reconciliation(
  input: CreateWh06ReconciliationInput,
): Promise<Wh06Reconciliation> {
  return apiFetch('/api/v1/inventory/reconciliations', {
    method: 'POST',
    body: JSON.stringify(input),
  });
}
