import type {
  BillingStatement,
  CreatePortalMembershipInput,
  InboundOrderDetail,
  IntegrationConnector,
  IntegrationOutboxItem,
  PortalAccount,
  PortalAddRmaEvidenceInput,
  PortalBillingStatement,
  PortalContractSummary,
  PortalCreateAsnInput,
  PortalCreateIntegrationInput,
  PortalCreateOrderInput,
  PortalCreateReturnInput,
  PortalDamageItem,
  PortalDashboardSummary,
  PortalDocumentItem,
  PortalInventoryItem,
  PortalMembership,
  PortalMovementItem,
  PortalNotification,
  PortalOrderSummary,
  PortalProductItem,
  PortalReceivingItem,
  PortalReportSummary,
  PortalReturnItem,
  PortalRmaEvidence,
  PortalRotateIntegrationInput,
  PortalShipmentItem,
  PortalUpdateIntegrationInput,
  RmaRequest,
  UpdatePortalMembershipInput,
} from '@ops/contracts';
import { apiFetch } from './apiClient.js';
import type { OutboundOrderDetail } from './wh08Client.js';

export interface PortalBillingDetail {
  statement: BillingStatement;
  client: {
    code: string;
    legalName: string;
    billingEmail: string;
    billingAddress: string;
    taxIdentifier?: string | null;
  };
  warehouse: {
    code: string;
    name: string;
    addressLine1?: string | null;
    city?: string | null;
    country?: string | null;
  };
  contractNumber?: string | null;
}

export interface PaginatedResult<T> {
  items: T[];
  pagination: {
    page: number;
    pageSize: number;
    totalItems: number;
    totalPages: number;
    hasNextPage: boolean;
    hasPreviousPage: boolean;
  };
}

function buildQuery(params: Record<string, string | number | boolean | undefined>): string {
  const qs = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    if (v !== undefined && v !== '') {
      qs.set(k, String(v));
    }
  }
  const str = qs.toString();
  return str ? `?${str}` : '';
}

export const portalClient = {
  getAccount(clientId?: string) {
    return apiFetch<PortalAccount>(`/api/v1/portal/account${buildQuery({ clientId })}`);
  },

  getDashboard(clientId?: string) {
    return apiFetch<PortalDashboardSummary>(`/api/v1/portal/dashboard${buildQuery({ clientId })}`);
  },

  listInventory(params: {
    clientId?: string;
    warehouseId?: string;
    stockState?: string;
    search?: string;
    page?: number;
    pageSize?: number;
  }) {
    return apiFetch<PaginatedResult<PortalInventoryItem>>(
      `/api/v1/portal/inventory${buildQuery(params)}`,
    );
  },

  listProducts(params: { clientId?: string; search?: string; page?: number; pageSize?: number }) {
    return apiFetch<PaginatedResult<PortalProductItem>>(
      `/api/v1/portal/products${buildQuery(params)}`,
    );
  },

  listOrders(params: {
    clientId?: string;
    warehouseId?: string;
    status?: string;
    search?: string;
    page?: number;
    pageSize?: number;
  }) {
    return apiFetch<PaginatedResult<PortalOrderSummary>>(
      `/api/v1/portal/orders${buildQuery(params)}`,
    );
  },

  getOrderDetail(orderId: string, clientId?: string) {
    return apiFetch<OutboundOrderDetail>(
      `/api/v1/portal/orders/${encodeURIComponent(orderId)}${buildQuery({ clientId })}`,
    );
  },

  createOrder(input: PortalCreateOrderInput) {
    return apiFetch<OutboundOrderDetail>('/api/v1/portal/orders', {
      method: 'POST',
      body: JSON.stringify(input),
    });
  },

  listReceiving(params: {
    clientId?: string;
    warehouseId?: string;
    status?: string;
    search?: string;
    page?: number;
    pageSize?: number;
  }) {
    return apiFetch<PaginatedResult<PortalReceivingItem>>(
      `/api/v1/portal/receiving${buildQuery(params)}`,
    );
  },

  getReceivingDetail(inboundId: string, clientId?: string) {
    return apiFetch<InboundOrderDetail>(
      `/api/v1/portal/receiving/${encodeURIComponent(inboundId)}${buildQuery({ clientId })}`,
    );
  },

  createAsn(input: PortalCreateAsnInput) {
    return apiFetch<InboundOrderDetail>('/api/v1/portal/receiving', {
      method: 'POST',
      body: JSON.stringify(input),
    });
  },

  listShipments(params: {
    clientId?: string;
    warehouseId?: string;
    status?: string;
    search?: string;
    page?: number;
    pageSize?: number;
  }) {
    return apiFetch<PaginatedResult<PortalShipmentItem>>(
      `/api/v1/portal/shipments${buildQuery(params)}`,
    );
  },

  listMovements(params: {
    clientId?: string;
    warehouseId?: string;
    search?: string;
    page?: number;
    pageSize?: number;
  }) {
    return apiFetch<PaginatedResult<PortalMovementItem>>(
      `/api/v1/portal/movements${buildQuery(params)}`,
    );
  },

  listReturns(params: {
    clientId?: string;
    warehouseId?: string;
    status?: string;
    search?: string;
    page?: number;
    pageSize?: number;
  }) {
    return apiFetch<PaginatedResult<PortalReturnItem>>(
      `/api/v1/portal/returns${buildQuery(params)}`,
    );
  },

  getReturnDetail(rmaId: string, clientId?: string) {
    return apiFetch<RmaRequest>(
      `/api/v1/portal/returns/${encodeURIComponent(rmaId)}${buildQuery({ clientId })}`,
    );
  },

  createReturn(input: PortalCreateReturnInput) {
    return apiFetch<RmaRequest>('/api/v1/portal/returns', {
      method: 'POST',
      body: JSON.stringify(input),
    });
  },

  listRmaEvidence(rmaId: string, clientId?: string) {
    return apiFetch<{ items: PortalRmaEvidence[] }>(
      `/api/v1/portal/returns/${encodeURIComponent(rmaId)}/evidence${buildQuery({ clientId })}`,
    );
  },

  addRmaEvidence(rmaId: string, input: PortalAddRmaEvidenceInput) {
    return apiFetch<PortalRmaEvidence>(
      `/api/v1/portal/returns/${encodeURIComponent(rmaId)}/evidence`,
      { method: 'POST', body: JSON.stringify(input) },
    );
  },

  listDamageIncidents(params: {
    clientId?: string;
    warehouseId?: string;
    status?: string;
    search?: string;
    page?: number;
    pageSize?: number;
  }) {
    return apiFetch<PaginatedResult<PortalDamageItem>>(
      `/api/v1/portal/damage${buildQuery(params)}`,
    );
  },

  listBillingStatements(params: {
    clientId?: string;
    warehouseId?: string;
    status?: string;
    search?: string;
    page?: number;
    pageSize?: number;
  }) {
    return apiFetch<PaginatedResult<PortalBillingStatement>>(
      `/api/v1/portal/billing/statements${buildQuery(params)}`,
    );
  },

  getBillingStatementDetail(statementId: string, clientId?: string) {
    return apiFetch<PortalBillingDetail>(
      `/api/v1/portal/billing/${encodeURIComponent(statementId)}${buildQuery({ clientId })}`,
    );
  },

  async downloadBillingStatementPdf(statementId: string, statementNumber: string, clientId?: string) {
    const res = await fetch(
      `/api/v1/portal/billing/${encodeURIComponent(statementId)}/pdf${buildQuery({ clientId })}`,
      { credentials: 'include' },
    );
    if (!res.ok) {
      let msg = `Download failed (${res.status})`;
      try {
        const errBody = await res.json();
        if (errBody?.error?.message) msg = errBody.error.message;
      } catch {
        // ignore non-json error
      }
      throw new Error(msg);
    }
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `Statement-${statementNumber}.pdf`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  },

  listContracts(clientId?: string) {
    return apiFetch<{ items: PortalContractSummary[] }>(
      `/api/v1/portal/contracts${buildQuery({ clientId })}`,
    );
  },

  getReportSummary(params: { clientId?: string; fromDate?: string; toDate?: string }) {
    return apiFetch<PortalReportSummary>(
      `/api/v1/portal/reports/summary${buildQuery(params)}`,
    );
  },

  listDocuments(params: { clientId?: string; search?: string; page?: number; pageSize?: number }) {
    return apiFetch<PaginatedResult<PortalDocumentItem>>(
      `/api/v1/portal/documents${buildQuery(params)}`,
    );
  },

  listNotifications(params: {
    clientId?: string;
    category?: string;
    unreadOnly?: boolean;
    page?: number;
    pageSize?: number;
  }) {
    return apiFetch<PaginatedResult<PortalNotification>>(
      `/api/v1/portal/notifications${buildQuery(params)}`,
    );
  },

  markNotificationRead(notificationId: string, clientId?: string) {
    return apiFetch<{ read: boolean }>(
      `/api/v1/portal/notifications/${encodeURIComponent(notificationId)}/read${buildQuery({ clientId })}`,
      { method: 'POST', body: JSON.stringify({}) },
    );
  },

  markAllNotificationsRead(clientId?: string) {
    return apiFetch<{ markedCount: number }>(
      `/api/v1/portal/notifications/read-all${buildQuery({ clientId })}`,
      { method: 'POST', body: JSON.stringify({}) },
    );
  },

  listIntegrations(params: { clientId?: string; warehouseId?: string; page?: number; pageSize?: number }) {
    return apiFetch<PaginatedResult<IntegrationConnector>>(
      `/api/v1/portal/integrations${buildQuery(params)}`,
    );
  },

  createIntegration(input: PortalCreateIntegrationInput) {
    return apiFetch<{
      connector: IntegrationConnector;
      generatedApiKey: string | null;
      generatedSigningSecret: string | null;
    }>('/api/v1/portal/integrations', {
      method: 'POST',
      body: JSON.stringify(input),
    });
  },

  updateIntegration(connectorId: string, input: PortalUpdateIntegrationInput, clientId?: string) {
    return apiFetch<IntegrationConnector>(
      `/api/v1/portal/integrations/${encodeURIComponent(connectorId)}${buildQuery({ clientId })}`,
      { method: 'PATCH', body: JSON.stringify(input) },
    );
  },

  rotateIntegrationCredential(
    connectorId: string,
    input: PortalRotateIntegrationInput,
    clientId?: string,
  ) {
    return apiFetch<{ connector: IntegrationConnector; generatedSecret: string }>(
      `/api/v1/portal/integrations/${encodeURIComponent(connectorId)}/rotate${buildQuery({ clientId })}`,
      { method: 'POST', body: JSON.stringify(input) },
    );
  },

  listIntegrationOutbox(params: { clientId?: string; warehouseId?: string; page?: number; pageSize?: number }) {
    return apiFetch<PaginatedResult<IntegrationOutboxItem>>(
      `/api/v1/portal/integrations/outbox${buildQuery(params)}`,
    );
  },

  replayIntegrationOutbox(eventId: string, clientId?: string) {
    return apiFetch<IntegrationOutboxItem>(
      `/api/v1/portal/integrations/outbox/${encodeURIComponent(eventId)}/replay${buildQuery({ clientId })}`,
      { method: 'POST', body: JSON.stringify({}) },
    );
  },

  listMemberships(clientId?: string) {
    return apiFetch<{ items: PortalMembership[] }>(
      `/api/v1/portal/memberships${buildQuery({ clientId })}`,
    );
  },

  createMembership(input: CreatePortalMembershipInput) {
    return apiFetch<PortalMembership>('/api/v1/portal/memberships', {
      method: 'POST',
      body: JSON.stringify(input),
    });
  },

  updateMembership(membershipId: string, input: UpdatePortalMembershipInput) {
    return apiFetch<PortalMembership>(
      `/api/v1/portal/memberships/${encodeURIComponent(membershipId)}`,
      {
        method: 'PATCH',
        body: JSON.stringify(input),
      },
    );
  },

  deleteMembership(membershipId: string) {
    return apiFetch<{ deleted: boolean }>(
      `/api/v1/portal/memberships/${encodeURIComponent(membershipId)}`,
      {
        method: 'DELETE',
      },
    );
  },
};
