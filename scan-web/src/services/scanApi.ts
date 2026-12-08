import type {
  AddPalletItemInput,
  AuthSessionData,
  BarcodeLookupQuery,
  BarcodeLookupResult,
  Client,
  CompatibilityCheckRequest,
  CompatibilityCheckResult,
  ConfirmPickInput,
  ConfirmWaveBatchPickInput,
  CreateInboundPalletInput,
  CreatePackPackageInput,
  CycleCountLine,
  CycleCountSession,
  CycleCountSessionDetail,
  ExecuteMovementTaskInput,
  ExecuteReplenishmentRequest,
  InboundOrderDetail,
  InboundPallet,
  InternalMovementExecution,
  InternalMovementTask,
  Location,
  LocationUtilization,
  LoginRequest,
  PackItemInput,
  PackPackage,
  PackPackageItem,
  PackTask,
  PackTaskVersionInput,
  PickExecution,
  PickTask,
  PickTaskVersionInput,
  PickTaskZoneSegment,
  PickWave,
  Product,
  ProductIntelligenceBundle,
  PutawayPlacement,
  PutawayTask,
  PutawayTaskDetail,
  ReceiveRmaLineInput,
  ReplenishmentRecommendation,
  ReturnReceipt,
  ScanOnboardBarcodeRequest,
  ScanOnboardBarcodeResult,
  RmaRequest,
  Receipt,
  ReceiptDetail,
  ReceiptLine,
  RecordPutawayPlacementInput,
  RecordReceiptLineInput,
  SealPackPackageInput,
  SubmitCycleCountLineInput,
  TaskVersionInput,
  Warehouse,
} from '@ops/contracts';
import { apiFetch, setBearerToken, setCsrfToken } from './apiClient.js';
import {
  clearOfflineMutations,
  enqueueOfflineMutation,
  setOfflineQueueUser,
} from './offlineQueue.js';

export class OfflineQueuedError extends Error {
  constructor(message = 'Device is offline. Scan mutation queued for automatic sync.') {
    super(message);
    this.name = 'OfflineQueuedError';
  }
}

async function offlineAwarePost<T>(
  url: string,
  payload: Record<string, unknown>,
  meta: { entityType: string; entityId: string; idempotencyKey?: string | undefined },
): Promise<T> {
  const body = JSON.stringify(payload);
  const queueIt = () => {
    enqueueOfflineMutation({
      url,
      method: 'POST',
      body,
      ...(meta.idempotencyKey ? { idempotencyKey: meta.idempotencyKey } : {}),
      entityType: meta.entityType,
      entityId: meta.entityId,
      safetyClass: 'offline_safe',
    });
    throw new OfflineQueuedError();
  };

  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    queueIt();
  }

  try {
    return await apiFetch<T>(url, { method: 'POST', body });
  } catch (err) {
    // Only queue on network/transport failure (TypeError from fetch), never on 4xx/5xx server rejections
    if (err instanceof TypeError) {
      queueIt();
    }
    throw err;
  }
}

// Module 00 Auth
export async function loginWithCredentials(input: LoginRequest): Promise<AuthSessionData> {
  const data = await apiFetch<AuthSessionData & { bearerToken?: string }>('/api/v1/auth/login', {
    method: 'POST',
    body: JSON.stringify(input),
  });
  setCsrfToken(data.csrfToken);
  if (data.bearerToken) {
    setBearerToken(data.bearerToken);
  }
  setOfflineQueueUser(data.user?.id ?? null);
  return data;
}

export async function fetchCurrentSession(): Promise<AuthSessionData> {
  const data = await apiFetch<AuthSessionData>('/api/v1/auth/me');
  setCsrfToken(data.csrfToken);
  setOfflineQueueUser(data.user?.id ?? null);
  return data;
}

export async function logoutSession(): Promise<void> {
  try {
    await apiFetch('/api/v1/auth/logout', { method: 'POST' });
  } finally {
    setBearerToken(null);
    setCsrfToken(null);
    clearOfflineMutations();
    setOfflineQueueUser(null);
  }
}

export async function changePassword(input: {
  currentPassword: string;
  newPassword: string;
}): Promise<{ changed: true }> {
  return apiFetch<{ changed: true }>('/api/v1/auth/change-password', {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

// WH-01 Warehouse & Location Lookup
export async function listWarehouses(search?: string): Promise<{ items: Warehouse[] }> {
  const qs = new URLSearchParams({ page: '1', pageSize: '50' });
  if (search) qs.set('search', search);
  return apiFetch(`/api/v1/warehouses?${qs.toString()}`);
}

export async function listWarehouseLocations(
  warehouseId: string,
  search: string,
): Promise<{ items: Location[] }> {
  const qs = new URLSearchParams({ page: '1', pageSize: '25', search });
  return apiFetch(`/api/v1/warehouses/${warehouseId}/locations?${qs.toString()}`);
}

// WH-03 Barcode Lookup
export async function lookupProductBarcode(
  query: BarcodeLookupQuery,
): Promise<BarcodeLookupResult> {
  const qs = new URLSearchParams({ barcode: query.barcode });
  if (query.clientId) qs.set('clientId', query.clientId);
  return apiFetch(`/api/v1/products/lookup/barcode?${qs.toString()}`);
}

export async function getProductIntelligence(
  productId: string,
): Promise<ProductIntelligenceBundle> {
  return apiFetch(`/api/v1/products/${productId}/intelligence`);
}

export async function listClientsScan(): Promise<{ items: Client[] }> {
  return apiFetch('/api/v1/clients?page=1&pageSize=100&allocatedToMyWarehouses=true');
}

export async function searchProductsScan(
  clientId: string,
  search: string,
): Promise<{ items: Product[] }> {
  const qs = new URLSearchParams({
    page: '1',
    pageSize: '20',
    clientId,
    ...(search.trim() ? { search: search.trim() } : {}),
  });
  return apiFetch(`/api/v1/products?${qs.toString()}`);
}

export async function scanOnboardBarcode(
  input: ScanOnboardBarcodeRequest,
): Promise<ScanOnboardBarcodeResult> {
  return apiFetch('/api/v1/products/scan-onboard', {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export async function listCapacityLocations(
  warehouseId: string,
): Promise<LocationUtilization[]> {
  return apiFetch(`/api/v1/capacity/locations?warehouseId=${encodeURIComponent(warehouseId)}`);
}

export async function checkLocationCompatibility(
  input: CompatibilityCheckRequest,
): Promise<CompatibilityCheckResult> {
  return apiFetch('/api/v1/capacity/compatibility-check', {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export async function listInboundPalletsScan(
  warehouseId: string,
): Promise<InboundPallet[]> {
  return apiFetch(`/api/v1/inbound-ops/pallets?warehouseId=${encodeURIComponent(warehouseId)}`);
}

export async function createInboundPalletScan(
  input: CreateInboundPalletInput,
): Promise<InboundPallet> {
  return apiFetch('/api/v1/inbound-ops/pallets', {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export async function addInboundPalletItemScan(
  palletId: string,
  input: AddPalletItemInput,
): Promise<InboundPallet> {
  return apiFetch(`/api/v1/inbound-ops/pallets/${palletId}/items`, {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export async function closeInboundPalletScan(
  palletId: string,
  expectedVersion?: number,
): Promise<InboundPallet> {
  return apiFetch(`/api/v1/inbound-ops/pallets/${palletId}/close`, {
    method: 'POST',
    body: JSON.stringify({ expectedVersion }),
  });
}

// WH-04 Receiving
export async function listActiveReceipts(): Promise<{ items: Receipt[] }> {
  return apiFetch('/api/v1/receipts?page=1&pageSize=25&status=in_progress');
}

export async function getReceiptDetail(receiptId: string): Promise<ReceiptDetail> {
  return apiFetch(`/api/v1/receipts/${receiptId}`);
}

export async function getInboundOrderDetail(inboundId: string): Promise<InboundOrderDetail> {
  return apiFetch(`/api/v1/inbound/${inboundId}`);
}

export async function recordReceiptLine(
  receiptId: string,
  input: RecordReceiptLineInput,
): Promise<ReceiptLine> {
  return apiFetch(`/api/v1/receipts/${receiptId}/lines`, {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

// WH-05 Putaway
export async function listPutawayTasks(): Promise<{ items: PutawayTask[] }> {
  const [inProg, assigned, pending] = await Promise.all([
    apiFetch<{ items: PutawayTask[] }>('/api/v1/putaway/tasks?page=1&pageSize=25&status=in_progress'),
    apiFetch<{ items: PutawayTask[] }>('/api/v1/putaway/tasks?page=1&pageSize=25&status=assigned'),
    apiFetch<{ items: PutawayTask[] }>('/api/v1/putaway/tasks?page=1&pageSize=25&status=pending'),
  ]);
  return { items: [...inProg.items, ...assigned.items, ...pending.items] };
}

export async function getPutawayTaskDetail(taskId: string): Promise<PutawayTaskDetail> {
  return apiFetch(`/api/v1/putaway/tasks/${taskId}`);
}

export async function claimPutawayTask(taskId: string, version: number): Promise<PutawayTask> {
  return apiFetch(`/api/v1/putaway/tasks/${taskId}/claim`, {
    method: 'POST',
    body: JSON.stringify({ version }),
  });
}

export async function startPutawayTask(taskId: string, version: number): Promise<PutawayTask> {
  return apiFetch(`/api/v1/putaway/tasks/${taskId}/start`, {
    method: 'POST',
    body: JSON.stringify({ version }),
  });
}

export async function recordPutawayPlacement(
  taskId: string,
  input: RecordPutawayPlacementInput,
): Promise<PutawayPlacement> {
  return offlineAwarePost<PutawayPlacement>(
    `/api/v1/putaway/tasks/${taskId}/placements`,
    input as unknown as Record<string, unknown>,
    {
      entityType: 'putaway_task',
      entityId: taskId,
      idempotencyKey: (input as { idempotencyKey?: string }).idempotencyKey,
    },
  );
}

// WH-09 Picking
export async function listPickTasks(): Promise<{ items: PickTask[] }> {
  const [inProg, assigned, pending] = await Promise.all([
    apiFetch<{ items: PickTask[] }>('/api/v1/picking/tasks?page=1&pageSize=25&status=in_progress'),
    apiFetch<{ items: PickTask[] }>('/api/v1/picking/tasks?page=1&pageSize=25&status=assigned'),
    apiFetch<{ items: PickTask[] }>('/api/v1/picking/tasks?page=1&pageSize=25&status=pending'),
  ]);
  return { items: [...inProg.items, ...assigned.items, ...pending.items] };
}

export async function getPickTask(taskId: string): Promise<PickTask> {
  return apiFetch(`/api/v1/picking/tasks/${taskId}`);
}

export async function claimPickTask(
  taskId: string,
  input: PickTaskVersionInput,
): Promise<PickTask> {
  return apiFetch(`/api/v1/picking/tasks/${taskId}/claim`, {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export async function startPickTask(
  taskId: string,
  input: PickTaskVersionInput,
): Promise<PickTask> {
  return apiFetch(`/api/v1/picking/tasks/${taskId}/start`, {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export async function confirmPick(
  taskId: string,
  input: ConfirmPickInput,
): Promise<{ execution: PickExecution; task: PickTask }> {
  return offlineAwarePost<{ execution: PickExecution; task: PickTask }>(
    `/api/v1/picking/tasks/${taskId}/confirm-pick`,
    input as unknown as Record<string, unknown>,
    {
      entityType: 'pick_task',
      entityId: taskId,
      idempotencyKey: (input as { idempotencyKey?: string }).idempotencyKey,
    },
  );
}

// WH-10 Packing
export async function listPackTasks(): Promise<{ items: PackTask[] }> {
  const [inProg, assigned, pending] = await Promise.all([
    apiFetch<{ items: PackTask[] }>('/api/v1/packing/tasks?page=1&pageSize=25&status=in_progress'),
    apiFetch<{ items: PackTask[] }>('/api/v1/packing/tasks?page=1&pageSize=25&status=assigned'),
    apiFetch<{ items: PackTask[] }>('/api/v1/packing/tasks?page=1&pageSize=25&status=pending'),
  ]);
  return { items: [...inProg.items, ...assigned.items, ...pending.items] };
}

export async function getPackTask(taskId: string): Promise<PackTask> {
  return apiFetch(`/api/v1/packing/tasks/${taskId}`);
}

export async function claimPackTask(
  taskId: string,
  input: PackTaskVersionInput,
): Promise<PackTask> {
  return apiFetch(`/api/v1/packing/tasks/${taskId}/claim`, {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export async function startPackTask(
  taskId: string,
  input: PackTaskVersionInput,
): Promise<PackTask> {
  return apiFetch(`/api/v1/packing/tasks/${taskId}/start`, {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export async function createPackPackage(
  taskId: string,
  input: CreatePackPackageInput,
): Promise<PackPackage> {
  return apiFetch(`/api/v1/packing/tasks/${taskId}/packages`, {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export async function packItem(
  taskId: string,
  input: PackItemInput,
): Promise<PackPackageItem> {
  return apiFetch(`/api/v1/packing/tasks/${taskId}/pack-item`, {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export async function sealPackPackage(
  packageId: string,
  input: SealPackPackageInput,
): Promise<PackPackage> {
  return apiFetch(`/api/v1/packing/packages/${packageId}/seal`, {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

// WH-07 Movements
export async function listMovementTasks(warehouseId?: string): Promise<{ items: InternalMovementTask[] }> {
  const qs = new URLSearchParams({ page: '1', pageSize: '25' });
  if (warehouseId) qs.set('warehouseId', warehouseId);

  const [inProg, assigned, pending] = await Promise.all([
    apiFetch<{ items: InternalMovementTask[] }>(`/api/v1/movements/tasks?${qs.toString()}&status=in_progress`),
    apiFetch<{ items: InternalMovementTask[] }>(`/api/v1/movements/tasks?${qs.toString()}&status=assigned`),
    apiFetch<{ items: InternalMovementTask[] }>(`/api/v1/movements/tasks?${qs.toString()}&status=pending`),
  ]);
  return { items: [...inProg.items, ...assigned.items, ...pending.items] };
}

export async function getMovementTaskDetail(taskId: string): Promise<InternalMovementTask> {
  return apiFetch(`/api/v1/movements/tasks/${taskId}`);
}

export async function claimMovementTask(taskId: string, version: number): Promise<InternalMovementTask> {
  return apiFetch(`/api/v1/movements/tasks/${taskId}/claim`, {
    method: 'POST',
    body: JSON.stringify({ version } satisfies TaskVersionInput),
  });
}

export async function startMovementTask(taskId: string, version: number): Promise<InternalMovementTask> {
  return apiFetch(`/api/v1/movements/tasks/${taskId}/start`, {
    method: 'POST',
    body: JSON.stringify({ version } satisfies TaskVersionInput),
  });
}

export async function executeMovementTask(
  taskId: string,
  input: ExecuteMovementTaskInput,
): Promise<{ task: InternalMovementTask; execution: InternalMovementExecution }> {
  return apiFetch(`/api/v1/movements/tasks/${taskId}/execute`, {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

// WH-06 Blind Cycle Counting
export async function listCycleCountSessions(warehouseId?: string): Promise<{ items: CycleCountSession[] }> {
  const qs = new URLSearchParams({ page: '1', pageSize: '25' });
  if (warehouseId) qs.set('warehouseId', warehouseId);

  const [inProg, draft] = await Promise.all([
    apiFetch<{ items: CycleCountSession[] }>(`/api/v1/inventory/cycle-counts?${qs.toString()}&status=in_progress`),
    apiFetch<{ items: CycleCountSession[] }>(`/api/v1/inventory/cycle-counts?${qs.toString()}&status=draft`),
  ]);
  return { items: [...inProg.items, ...draft.items] };
}

export async function getCycleCountSessionDetail(sessionId: string): Promise<CycleCountSessionDetail> {
  return apiFetch(`/api/v1/inventory/cycle-counts/${sessionId}`);
}

export async function startCycleCountSession(sessionId: string, version: number): Promise<CycleCountSession> {
  return apiFetch(`/api/v1/inventory/cycle-counts/${sessionId}/start`, {
    method: 'POST',
    body: JSON.stringify({ version }),
  });
}

export async function submitCycleCountLine(
  sessionId: string,
  lineId: string,
  input: SubmitCycleCountLineInput,
): Promise<CycleCountLine> {
  return offlineAwarePost<CycleCountLine>(
    `/api/v1/inventory/cycle-counts/${sessionId}/lines/${lineId}/count`,
    input as unknown as Record<string, unknown>,
    {
      entityType: 'cycle_count_line',
      entityId: lineId,
      idempotencyKey: (input as { idempotencyKey?: string }).idempotencyKey,
    },
  );
}

// WMS-REPLENISH01 Intelligent Replenishment
export async function listReplenishmentTasks(
  warehouseId?: string,
): Promise<ReplenishmentRecommendation[]> {
  const qs = warehouseId ? `?warehouseId=${encodeURIComponent(warehouseId)}` : '';
  const all = await apiFetch<ReplenishmentRecommendation[]>(
    `/api/v1/replenishment/recommendations${qs}`,
  );
  return all.filter((r) =>
    ['planned', 'assigned', 'in_progress', 'partially_completed'].includes(r.status),
  );
}

export async function startReplenishmentTask(
  id: string,
): Promise<ReplenishmentRecommendation> {
  return apiFetch(`/api/v1/replenishment/recommendations/${id}/start`, {
    method: 'POST',
    body: JSON.stringify({}),
  });
}

export async function executeReplenishmentTask(
  id: string,
  input: ExecuteReplenishmentRequest,
): Promise<ReplenishmentRecommendation> {
  return apiFetch(`/api/v1/replenishment/recommendations/${id}/execute`, {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

// WH-12 Mobile RMA Intake
export async function listRmas(
  warehouseId?: string,
  search?: string,
): Promise<{ items: RmaRequest[] }> {
  const qs = new URLSearchParams({ page: '1', pageSize: '25' });
  if (warehouseId) qs.set('warehouseId', warehouseId);
  if (search) qs.set('search', search);
  return apiFetch<{ items: RmaRequest[] }>(`/api/v1/returns/rmas?${qs.toString()}`);
}

export async function getRmaDetail(rmaId: string): Promise<RmaRequest> {
  return apiFetch(`/api/v1/returns/rmas/${rmaId}`);
}

export async function receiveRmaLine(
  rmaId: string,
  input: ReceiveRmaLineInput,
): Promise<{ rma: RmaRequest; receipt: ReturnReceipt }> {
  return apiFetch(`/api/v1/returns/rmas/${rmaId}/receive`, {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

// Task #49 (B10): Wave Batch/Cluster, Zone Handoff & Mobile Short-Pick Exception
export async function listPickWaves(): Promise<{ items: PickWave[] }> {
  return apiFetch('/api/v1/picking/waves?page=1&pageSize=25');
}

export async function getWaveDetail(waveId: string): Promise<PickWave> {
  return apiFetch(`/api/v1/picking/waves/${waveId}`);
}

export async function confirmWaveBatchPick(
  waveId: string,
  input: ConfirmWaveBatchPickInput,
): Promise<PickWave> {
  return apiFetch(`/api/v1/picking/waves/${waveId}/confirm-batch-pick`, {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export async function listZoneSegments(taskId: string): Promise<PickTaskZoneSegment[]> {
  return apiFetch(`/api/v1/picking/tasks/${taskId}/zones`);
}

export async function handoffZoneSegment(
  taskId: string,
  segmentId: string,
  input: { toteCode: string; version: number },
): Promise<{ completedSegment: PickTaskZoneSegment; unlockedSegment: PickTaskZoneSegment | null }> {
  return apiFetch(`/api/v1/picking/tasks/${taskId}/zones/${segmentId}/handoff`, {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export async function reportMobilePickException(
  taskId: string,
  input: {
    taskLineId?: string;
    exceptionType: 'short_pick' | 'damaged_stock' | 'wrong_sku' | 'bin_empty' | 'other';
    affectedQtyBase: number;
    reason: string;
    version: number;
    fireCountTrigger?: boolean;
  },
) {
  return apiFetch(`/api/v1/picking/tasks/${taskId}/mobile-exception`, {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

// Task #51 (DEV-SCAN-DISP): WH-11 Mobile Dispatch Loading Verification
export interface ScanShipmentPackageSummary {
  id: string;
  packageId: string;
  lpnCode: string;
  loadingStatus: string;
}

export interface ScanShipmentSummary {
  id: string;
  shipmentNumber: string;
  status: string;
  carrierName?: string | null;
  trackingNumber?: string | null;
  version: number;
  packages?: ScanShipmentPackageSummary[];
}

export async function listShipments(): Promise<{ items: ScanShipmentSummary[] }> {
  return apiFetch('/api/v1/dispatch/shipments?page=1&pageSize=25');
}

export async function getShipmentDetail(shipmentId: string): Promise<ScanShipmentSummary> {
  return apiFetch(`/api/v1/dispatch/shipments/${shipmentId}`);
}

export async function startLoadingShipment(
  shipmentId: string,
  input: { version: number },
): Promise<ScanShipmentSummary> {
  return apiFetch(`/api/v1/dispatch/shipments/${shipmentId}/start-loading`, {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export async function verifyShipmentLpn(
  shipmentId: string,
  input: { packageId: string; lpnCode: string; version: number },
): Promise<ScanShipmentSummary> {
  return apiFetch(`/api/v1/dispatch/shipments/${shipmentId}/verify-lpn`, {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export async function confirmDispatch(
  shipmentId: string,
  input: { version: number; idempotencyKey: string },
): Promise<ScanShipmentSummary> {
  return offlineAwarePost<ScanShipmentSummary>(
    `/api/v1/dispatch/shipments/${shipmentId}/confirm`,
    input,
    {
      entityType: 'shipment',
      entityId: shipmentId,
      idempotencyKey: input.idempotencyKey,
    },
  );
}
