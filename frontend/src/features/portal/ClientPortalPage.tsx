import { useCallback, useEffect, useState } from 'react';
import { Bell, Download, FileText, KeyRound, Plus, RefreshCw, RotateCw, Users } from 'lucide-react';
import {
  getPortalReturnReverseLabel,
  getPortalReturnReverseShipment,
} from '../../services/reverseClient.js';
import {
  PORTAL_ADMIN_ROLES,
  type PortalReverseShipment,
  PORTAL_ASN_CREATE_ROLES,
  PORTAL_ORDER_CREATE_ROLES,
  PORTAL_RMA_CREATE_ROLES,
  type InboundOrderDetail,
  type IntegrationConnector,
  type IntegrationOutboxItem,
  type PortalAccount,
  type PortalBillingStatement,
  type PortalContractSummary,
  type PortalDamageItem,
  type PortalDashboardSummary,
  type PortalDocumentItem,
  type PortalInventoryItem,
  type PortalMembership,
  type PortalMovementItem,
  type PortalNotification,
  type PortalOrderSummary,
  type PortalProductItem,
  type PortalReceivingItem,
  type PortalReportSummary,
  type PortalReturnItem,
  type PortalReturnReason,
  type PortalRmaEvidence,
  type PortalShipmentItem,
  type RmaRequest,
} from '@ops/contracts';
import {
  Alert,
  Button,
  Card,
  CardBody,
  CardHeader,
  DataTable,
  Drawer,
  EmptyState,
  FormField,
  Input,
  Pagination,
  Select,
  StatusBadge,
  Tabs,
  useToast,
  type ColumnDef,
  type StatusTone,
} from '@ops/ui';
import { useAuth } from '../../app/AuthContext.js';
import { AppShell } from '../../layouts/AppShell.js';
import { portalClient, type PortalBillingDetail } from '../../services/portalClient.js';
import type { OutboundOrderDetail } from '../../services/wh08Client.js';

type PortalTab =
  | 'overview'
  | 'inventory'
  | 'orders'
  | 'logistics'
  | 'movements'
  | 'exceptions'
  | 'billing'
  | 'integrations'
  | 'account';

function formatDate(val: string | null | undefined): string {
  if (!val) return '—';
  return new Date(val).toLocaleString();
}

function statusTone(status: string): StatusTone {
  const s = status.toLowerCase();
  if (['active', 'completed', 'dispatched', 'finalized', 'restock_available'].includes(s)) {
    return 'success';
  }
  if (
    [
      'pending',
      'pending_approval',
      'under_inspection',
      'receiving',
      'in_progress',
      'draft',
    ].includes(s)
  ) {
    return 'warning';
  }
  if (['cancelled', 'damaged', 'scrap_writeoff', 'total_loss', 'severe'].includes(s)) {
    return 'danger';
  }
  if (['released_to_picking', 'allocated', 'packed', 'staged', 'available'].includes(s)) {
    return 'info';
  }
  return 'neutral';
}

export function ClientPortalPage() {
  const { hasAnyRole } = useAuth();
  const { pushToast } = useToast();

  const canCreateOrder = hasAnyRole(PORTAL_ORDER_CREATE_ROLES);
  const canCreateAsn = hasAnyRole(PORTAL_ASN_CREATE_ROLES);
  const canCreateRma = hasAnyRole(PORTAL_RMA_CREATE_ROLES);
  const isPortalAdmin = hasAnyRole(PORTAL_ADMIN_ROLES);

  const [activeTab, setActiveTab] = useState<PortalTab>('overview');
  const [selectedClientId, setSelectedClientId] = useState<string>('');
  const [search, setSearch] = useState('');
  const [warehouseFilter, setWarehouseFilter] = useState('');
  const [page, setPage] = useState(1);
  const pageSize = 20;

  const [account, setAccount] = useState<PortalAccount | null>(null);
  const [dashboard, setDashboard] = useState<PortalDashboardSummary | null>(null);
  const [contracts, setContracts] = useState<PortalContractSummary[]>([]);
  const [reportSummary, setReportSummary] = useState<PortalReportSummary | null>(null);

  const [inventory, setInventory] = useState<PortalInventoryItem[]>([]);
  const [inventoryTotal, setInventoryTotal] = useState(0);

  const [products, setProducts] = useState<PortalProductItem[]>([]);

  const [orders, setOrders] = useState<PortalOrderSummary[]>([]);
  const [ordersTotal, setOrdersTotal] = useState(0);

  const [receiving, setReceiving] = useState<PortalReceivingItem[]>([]);
  const [shipments, setShipments] = useState<PortalShipmentItem[]>([]);
  const [movements, setMovements] = useState<PortalMovementItem[]>([]);
  const [movementsTotal, setMovementsTotal] = useState(0);

  const [returns, setReturns] = useState<PortalReturnItem[]>([]);
  const [damageIncidents, setDamageIncidents] = useState<PortalDamageItem[]>([]);

  const [statements, setStatements] = useState<PortalBillingStatement[]>([]);
  const [documents, setDocuments] = useState<PortalDocumentItem[]>([]);

  const [notifications, setNotifications] = useState<PortalNotification[]>([]);
  const [memberships, setMemberships] = useState<PortalMembership[]>([]);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Drawers
  const [orderDetail, setOrderDetail] = useState<OutboundOrderDetail | null>(null);
  const [orderDrawerOpen, setOrderDrawerOpen] = useState(false);

  const [createOrderOpen, setCreateOrderOpen] = useState(false);
  const [orderWarehouseId, setOrderWarehouseId] = useState('');
  const [orderReference, setOrderReference] = useState('');
  const [orderPriority, setOrderPriority] = useState<'normal' | 'high' | 'urgent'>('normal');
  const [orderNotes, setOrderNotes] = useState('');
  const [orderProductId, setOrderProductId] = useState('');
  const [orderQty, setOrderQty] = useState('1');
  const [submitting, setSubmitting] = useState(false);

  // ASN Drawers
  const [asnDetail, setAsnDetail] = useState<InboundOrderDetail | null>(null);
  const [asnDetailOpen, setAsnDetailOpen] = useState(false);
  const [createAsnOpen, setCreateAsnOpen] = useState(false);
  const [asnWarehouseId, setAsnWarehouseId] = useState('');
  const [asnRefType, setAsnRefType] = useState<'ASN' | 'PO' | 'transfer'>('ASN');
  const [asnReference, setAsnReference] = useState('');
  const [asnSupplier, setAsnSupplier] = useState('');
  const [asnExpectedDate, setAsnExpectedDate] = useState('');
  const [asnProductId, setAsnProductId] = useState('');
  const [asnQty, setAsnQty] = useState('1');
  const [asnNotes, setAsnNotes] = useState('');

  // RMA Drawers
  const [rmaDetail, setRmaDetail] = useState<RmaRequest | null>(null);
  const [rmaDetailOpen, setRmaDetailOpen] = useState(false);
  const [createRmaOpen, setCreateRmaOpen] = useState(false);
  const [rmaWarehouseId, setRmaWarehouseId] = useState('');
  const [rmaOrderId, setRmaOrderId] = useState('');
  const [rmaSelectedOrderDetail, setRmaSelectedOrderDetail] = useState<OutboundOrderDetail | null>(null);
  const [rmaProductId, setRmaProductId] = useState('');
  const [rmaQty, setRmaQty] = useState('1');
  const [rmaReason, setRmaReason] = useState<PortalReturnReason>('damaged_in_transit');
  const [rmaCarrier, setRmaCarrier] = useState('');
  const [rmaTracking, setRmaTracking] = useState('');
  const [rmaNotes, setRmaNotes] = useState('');

  const [stockStateFilter, setStockStateFilter] = useState('');
  const [notifCategoryFilter, setNotifCategoryFilter] = useState('');
  const [notifUnreadOnly, setNotifUnreadOnly] = useState(false);

  const [connectors, setConnectors] = useState<IntegrationConnector[]>([]);
  const [outboxEvents, setOutboxEvents] = useState<IntegrationOutboxItem[]>([]);
  const [createIntOpen, setCreateIntOpen] = useState(false);
  const [intWarehouseId, setIntWarehouseId] = useState('');
  const [intName, setIntName] = useState('');
  const [intType, setIntType] = useState<'inbound_webhook' | 'outbound_webhook' | 'bidirectional'>('outbound_webhook');
  const [intAuthMode, setIntAuthMode] = useState<'hmac_sha256' | 'api_key' | 'hmac_and_api_key'>('hmac_and_api_key');
  const [intEndpointUrl, setIntEndpointUrl] = useState('');
  const [revealedCredentials, setRevealedCredentials] = useState<{ apiKey?: string | null; signingSecret?: string | null } | null>(null);

  const [rmaEvidence, setRmaEvidence] = useState<PortalRmaEvidence[]>([]);
  const [rmaReverse, setRmaReverse] = useState<PortalReverseShipment | null>(null);
  const [evFileName, setEvFileName] = useState('');
  const [evFileUrl, setEvFileUrl] = useState('');
  const [evMimeType, setEvMimeType] = useState<'image/jpeg' | 'image/png' | 'image/webp' | 'application/pdf'>('image/jpeg');
  const [evCaption, setEvCaption] = useState('');

  // Billing Detail & PDF
  const [billingDetail, setBillingDetail] = useState<PortalBillingDetail | null>(null);
  const [billingDetailOpen, setBillingDetailOpen] = useState(false);
  const [downloadingPdfId, setDownloadingPdfId] = useState<string | null>(null);

  const [membershipDrawerOpen, setMembershipDrawerOpen] = useState(false);
  const [memberEmail, setMemberEmail] = useState('');
  const [memberFullName, setMemberFullName] = useState('');
  const [memberPassword, setMemberPassword] = useState('');
  const [memberClientId, setMemberClientId] = useState('');
  const [memberRole, setMemberRole] = useState<'admin' | 'member' | 'viewer'>('member');

  const effectiveClientId = selectedClientId || undefined;

  const loadHeaderData = useCallback(async () => {
    try {
      setError(null);
      const [acct, dash] = await Promise.all([
        portalClient.getAccount(effectiveClientId),
        portalClient.getDashboard(effectiveClientId),
      ]);
      setAccount(acct);
      setDashboard(dash);
      if (!selectedClientId && acct.clients.length === 1 && acct.clients[0]) {
        setSelectedClientId(acct.clients[0].id);
      }
      if (!orderWarehouseId && acct.allocatedWarehouses[0]) {
        setOrderWarehouseId(acct.allocatedWarehouses[0].warehouseId);
      }
      if (!asnWarehouseId && acct.allocatedWarehouses[0]) {
        setAsnWarehouseId(acct.allocatedWarehouses[0].warehouseId);
      }
      if (!rmaWarehouseId && acct.allocatedWarehouses[0]) {
        setRmaWarehouseId(acct.allocatedWarehouses[0].warehouseId);
      }
      if (!intWarehouseId && acct.allocatedWarehouses[0]) {
        setIntWarehouseId(acct.allocatedWarehouses[0].warehouseId);
      }
      if (!memberClientId && acct.clients[0]) {
        setMemberClientId(acct.clients[0].id);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load Client Portal.');
    }
  }, [effectiveClientId, selectedClientId, orderWarehouseId, asnWarehouseId, rmaWarehouseId, intWarehouseId, memberClientId]);

  const loadTabData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const baseParams = {
        ...(effectiveClientId ? { clientId: effectiveClientId } : {}),
        ...(warehouseFilter ? { warehouseId: warehouseFilter } : {}),
        ...(search.trim() ? { search: search.trim() } : {}),
        page,
        pageSize,
      };

      if (activeTab === 'overview') {
        const [cRes, rRes] = await Promise.all([
          portalClient.listContracts(effectiveClientId),
          portalClient.getReportSummary(effectiveClientId ? { clientId: effectiveClientId } : {}),
        ]);
        setContracts(cRes.items);
        setReportSummary(rRes);
      } else if (activeTab === 'inventory') {
        const [invRes, prodRes] = await Promise.all([
          portalClient.listInventory({
            ...baseParams,
            ...(stockStateFilter ? { stockState: stockStateFilter } : {}),
          }),
          portalClient.listProducts({
            ...(effectiveClientId ? { clientId: effectiveClientId } : {}),
            ...(search.trim() ? { search: search.trim() } : {}),
            page: 1,
            pageSize: 100,
          }),
        ]);
        setInventory(invRes.items);
        setInventoryTotal(invRes.pagination.totalItems);
        setProducts(prodRes.items);
      } else if (activeTab === 'orders') {
        const [ordRes, prodRes] = await Promise.all([
          portalClient.listOrders(baseParams),
          portalClient.listProducts({
            ...(effectiveClientId ? { clientId: effectiveClientId } : {}),
            page: 1,
            pageSize: 100,
          }),
        ]);
        setOrders(ordRes.items);
        setOrdersTotal(ordRes.pagination.totalItems);
        setProducts(prodRes.items);
      } else if (activeTab === 'logistics') {
        const [rcvRes, shpRes, prodRes] = await Promise.all([
          portalClient.listReceiving(baseParams),
          portalClient.listShipments(baseParams),
          portalClient.listProducts({
            ...(effectiveClientId ? { clientId: effectiveClientId } : {}),
            page: 1,
            pageSize: 100,
          }),
        ]);
        setReceiving(rcvRes.items);
        setShipments(shpRes.items);
        setProducts(prodRes.items);
      } else if (activeTab === 'movements') {
        const movRes = await portalClient.listMovements(baseParams);
        setMovements(movRes.items);
        setMovementsTotal(movRes.pagination.totalItems);
      } else if (activeTab === 'exceptions') {
        const [retRes, dmgRes, ordRes, prodRes] = await Promise.all([
          portalClient.listReturns(baseParams),
          portalClient.listDamageIncidents(baseParams),
          portalClient.listOrders({
            ...(effectiveClientId ? { clientId: effectiveClientId } : {}),
            page: 1,
            pageSize: 100,
          }),
          portalClient.listProducts({
            ...(effectiveClientId ? { clientId: effectiveClientId } : {}),
            page: 1,
            pageSize: 100,
          }),
        ]);
        setReturns(retRes.items);
        setDamageIncidents(dmgRes.items);
        setOrders(ordRes.items);
        setProducts(prodRes.items);
      } else if (activeTab === 'billing') {
        const [bilRes, docRes] = await Promise.all([
          portalClient.listBillingStatements(baseParams),
          portalClient.listDocuments(baseParams),
        ]);
        setStatements(bilRes.items);
        setDocuments(docRes.items);
      } else if (activeTab === 'integrations') {
        const [intRes, outRes] = await Promise.all([
          portalClient.listIntegrations(baseParams),
          portalClient.listIntegrationOutbox(baseParams),
        ]);
        setConnectors(intRes.items);
        setOutboxEvents(outRes.items);
      } else if (activeTab === 'account') {
        const notifRes = await portalClient.listNotifications({
          ...(effectiveClientId ? { clientId: effectiveClientId } : {}),
          ...(notifCategoryFilter ? { category: notifCategoryFilter } : {}),
          ...(notifUnreadOnly ? { unreadOnly: true } : {}),
          page: 1,
          pageSize: 50,
        });
        setNotifications(notifRes.items);
        if (isPortalAdmin) {
          const memRes = await portalClient.listMemberships(effectiveClientId);
          setMemberships(memRes.items);
        }
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load portal data.');
    } finally {
      setLoading(false);
    }
  }, [activeTab, effectiveClientId, warehouseFilter, stockStateFilter, notifCategoryFilter, notifUnreadOnly, search, page, pageSize, isPortalAdmin]);

  useEffect(() => {
    void loadHeaderData();
  }, [loadHeaderData]);

  useEffect(() => {
    void loadTabData();
  }, [loadTabData]);

  const handleOpenOrderDetail = async (orderId: string) => {
    try {
      const detail = await portalClient.getOrderDetail(orderId, effectiveClientId);
      setOrderDetail(detail);
      setOrderDrawerOpen(true);
    } catch (err) {
      pushToast({
        title: 'Error',
        description: err instanceof Error ? err.message : 'Unable to load order details.',
        tone: 'danger',
      });
    }
  };

  const handleOpenAsnDetail = async (inboundId: string) => {
    try {
      const detail = await portalClient.getReceivingDetail(inboundId, effectiveClientId);
      setAsnDetail(detail);
      setAsnDetailOpen(true);
    } catch (err) {
      pushToast({
        title: 'Error',
        description: err instanceof Error ? err.message : 'Unable to load ASN details.',
        tone: 'danger',
      });
    }
  };

  const handleCreateAsn = async () => {
    if (!asnWarehouseId || !asnReference.trim() || !asnProductId) {
      pushToast({
        title: 'Validation Error',
        description: 'Warehouse, Reference #, and SKU are required.',
        tone: 'danger',
      });
      return;
    }
    const qty = Number(asnQty);
    if (!Number.isFinite(qty) || qty <= 0) {
      pushToast({
        title: 'Validation Error',
        description: 'Expected quantity must be greater than zero.',
        tone: 'danger',
      });
      return;
    }

    setSubmitting(true);
    try {
      const created = await portalClient.createAsn({
        ...(effectiveClientId ? { clientId: effectiveClientId } : {}),
        warehouseId: asnWarehouseId,
        referenceType: asnRefType,
        referenceNumber: asnReference.trim(),
        supplierName: asnSupplier.trim() || null,
        expectedArrivalAt: asnExpectedDate ? new Date(asnExpectedDate).toISOString() : null,
        notes: asnNotes.trim() || null,
        submitAsExpected: true,
        lines: [{ productId: asnProductId, expectedQty: qty }],
      });
      pushToast({
        title: 'ASN Submitted',
        description: `Inbound ASN ${created.inboundNumber} (${created.status}) has been submitted.`,
        tone: 'success',
      });
      setCreateAsnOpen(false);
      setAsnReference('');
      setAsnSupplier('');
      setAsnExpectedDate('');
      setAsnNotes('');
      setAsnQty('1');
      await Promise.all([loadHeaderData(), loadTabData()]);
    } catch (err) {
      pushToast({
        title: 'ASN Submission Failed',
        description: err instanceof Error ? err.message : 'Unable to submit inbound ASN.',
        tone: 'danger',
      });
    } finally {
      setSubmitting(false);
    }
  };

  const handleOpenBillingDetail = async (statementId: string) => {
    try {
      const detail = await portalClient.getBillingStatementDetail(statementId, effectiveClientId);
      setBillingDetail(detail);
      setBillingDetailOpen(true);
    } catch (err) {
      pushToast({
        title: 'Error',
        description: err instanceof Error ? err.message : 'Unable to load billing statement.',
        tone: 'danger',
      });
    }
  };

  const handleDownloadPdf = async (statementId: string, statementNumber: string) => {
    setDownloadingPdfId(statementId);
    try {
      await portalClient.downloadBillingStatementPdf(statementId, statementNumber, effectiveClientId);
      pushToast({
        title: 'PDF Downloaded',
        description: `Statement-${statementNumber}.pdf downloaded.`,
        tone: 'success',
      });
    } catch (err) {
      pushToast({
        title: 'PDF Download Failed',
        description: err instanceof Error ? err.message : 'Unable to download PDF.',
        tone: 'danger',
      });
    } finally {
      setDownloadingPdfId(null);
    }
  };

  const handleOpenRmaDetail = async (rmaId: string) => {
    try {
      const [detail, evRes, revRes] = await Promise.all([
        portalClient.getReturnDetail(rmaId, effectiveClientId),
        portalClient.listRmaEvidence(rmaId, effectiveClientId),
        getPortalReturnReverseShipment(rmaId, effectiveClientId).catch(() => null),
      ]);
      setRmaDetail(detail);
      setRmaEvidence(evRes.items);
      setRmaReverse(revRes);
      setRmaDetailOpen(true);
    } catch (err) {
      pushToast({
        title: 'Error',
        description: err instanceof Error ? err.message : 'Unable to load RMA details.',
        tone: 'danger',
      });
    }
  };

  const handleAddRmaEvidence = async () => {
    if (!rmaDetail || !evFileName.trim() || !evFileUrl.trim()) {
      pushToast({ title: 'Validation Error', description: 'File name and URL are required.', tone: 'danger' });
      return;
    }
    setSubmitting(true);
    try {
      const added = await portalClient.addRmaEvidence(rmaDetail.id, {
        ...(effectiveClientId ? { clientId: effectiveClientId } : {}),
        evidenceType: 'photo',
        fileName: evFileName.trim(),
        fileUrl: evFileUrl.trim(),
        mimeType: evMimeType,
        fileSizeBytes: 1024,
        caption: evCaption.trim() || null,
      });
      setRmaEvidence((prev) => [added, ...prev]);
      setEvFileName('');
      setEvFileUrl('');
      setEvCaption('');
      pushToast({ title: 'Evidence Attached', description: `${added.fileName} attached to ${rmaDetail.rmaNumber}.`, tone: 'success' });
    } catch (err) {
      pushToast({ title: 'Upload Failed', description: err instanceof Error ? err.message : 'Unable to attach evidence.', tone: 'danger' });
    } finally {
      setSubmitting(false);
    }
  };

  const handleMarkAllRead = async () => {
    try {
      const res = await portalClient.markAllNotificationsRead(effectiveClientId);
      pushToast({ title: 'Notifications Cleared', description: `Marked ${res.markedCount} notification(s) as read.`, tone: 'success' });
      await Promise.all([loadHeaderData(), loadTabData()]);
    } catch (err) {
      pushToast({ title: 'Error', description: err instanceof Error ? err.message : 'Failed to mark all read.', tone: 'danger' });
    }
  };

  const handleToggleMembership = async (m: PortalMembership) => {
    try {
      await portalClient.updateMembership(m.id, { isActive: !m.isActive });
      pushToast({ title: 'Membership Updated', description: `${m.userEmail} is now ${!m.isActive ? 'active' : 'inactive'}.`, tone: 'success' });
      await loadTabData();
    } catch (err) {
      pushToast({ title: 'Error', description: err instanceof Error ? err.message : 'Unable to update membership.', tone: 'danger' });
    }
  };

  const handleDeleteMembership = async (m: PortalMembership) => {
    try {
      await portalClient.deleteMembership(m.id);
      pushToast({ title: 'Membership Revoked', description: `Removed portal access for ${m.userEmail}.`, tone: 'success' });
      await loadTabData();
    } catch (err) {
      pushToast({ title: 'Error', description: err instanceof Error ? err.message : 'Unable to revoke membership.', tone: 'danger' });
    }
  };

  const handleCreateIntegration = async () => {
    if (!intWarehouseId || !intName.trim()) {
      pushToast({ title: 'Validation Error', description: 'Warehouse and integration name are required.', tone: 'danger' });
      return;
    }
    setSubmitting(true);
    try {
      const res = await portalClient.createIntegration({
        ...(effectiveClientId ? { clientId: effectiveClientId } : {}),
        warehouseId: intWarehouseId,
        name: intName.trim(),
        connectorType: intType,
        authMode: intAuthMode,
        endpointUrl: intEndpointUrl.trim() || null,
        subscribedEvents: ['order.dispatched', 'asn.received', 'rma.updated'],
      });
      setRevealedCredentials({ apiKey: res.generatedApiKey, signingSecret: res.generatedSigningSecret });
      setCreateIntOpen(false);
      setIntName('');
      setIntEndpointUrl('');
      pushToast({ title: 'Integration Created', description: `Connector ${res.connector.connectorCode} created.`, tone: 'success' });
      await loadTabData();
    } catch (err) {
      pushToast({ title: 'Integration Failed', description: err instanceof Error ? err.message : 'Unable to create integration.', tone: 'danger' });
    } finally {
      setSubmitting(false);
    }
  };

  const handleToggleIntegrationStatus = async (c: IntegrationConnector) => {
    const nextStatus = c.status === 'active' ? 'paused' : 'active';
    try {
      await portalClient.updateIntegration(c.id, { status: nextStatus, version: c.version }, effectiveClientId);
      pushToast({ title: 'Status Updated', description: `${c.name} is now ${nextStatus}.`, tone: 'success' });
      await loadTabData();
    } catch (err) {
      pushToast({ title: 'Error', description: err instanceof Error ? err.message : 'Unable to update status.', tone: 'danger' });
    }
  };

  const handleRotateCredential = async (c: IntegrationConnector, kind: 'api_key' | 'signing_secret') => {
    try {
      const res = await portalClient.rotateIntegrationCredential(
        c.id,
        { credentialKind: kind, graceWindowMinutes: 60 },
        effectiveClientId,
      );
      setRevealedCredentials(
        kind === 'api_key' ? { apiKey: res.generatedSecret } : { signingSecret: res.generatedSecret },
      );
      pushToast({ title: 'Credential Rotated', description: `New ${kind.replace('_', ' ')} generated for ${c.name}.`, tone: 'success' });
      await loadTabData();
    } catch (err) {
      pushToast({ title: 'Rotation Failed', description: err instanceof Error ? err.message : 'Unable to rotate credential.', tone: 'danger' });
    }
  };

  const handleReplayOutbox = async (eventId: string) => {
    try {
      await portalClient.replayIntegrationOutbox(eventId, effectiveClientId);
      pushToast({ title: 'Replay Queued', description: 'Webhook event queued for delivery retry.', tone: 'success' });
      await loadTabData();
    } catch (err) {
      pushToast({ title: 'Replay Failed', description: err instanceof Error ? err.message : 'Unable to replay event.', tone: 'danger' });
    }
  };

  const handleSelectRmaOrder = async (orderId: string) => {
    setRmaOrderId(orderId);
    setRmaSelectedOrderDetail(null);
    if (!orderId) return;
    try {
      const detail = await portalClient.getOrderDetail(orderId, effectiveClientId);
      setRmaSelectedOrderDetail(detail);
      setRmaWarehouseId(detail.order.warehouseId);
      if (detail.lines[0]) {
        setRmaProductId(detail.lines[0].productId);
        setRmaQty(String(detail.lines[0].orderedBaseQty));
      }
    } catch (err) {
      pushToast({
        title: 'Error',
        description: err instanceof Error ? err.message : 'Unable to load order lines.',
        tone: 'danger',
      });
    }
  };

  const handleCreateReturn = async () => {
    if (!rmaWarehouseId || !rmaProductId) {
      pushToast({
        title: 'Validation Error',
        description: 'Warehouse and Product SKU are required.',
        tone: 'danger',
      });
      return;
    }
    const qty = Number(rmaQty);
    if (!Number.isFinite(qty) || qty <= 0) {
      pushToast({
        title: 'Validation Error',
        description: 'Return quantity must be greater than zero.',
        tone: 'danger',
      });
      return;
    }

    setSubmitting(true);
    try {
      const created = await portalClient.createReturn({
        ...(effectiveClientId ? { clientId: effectiveClientId } : {}),
        warehouseId: rmaWarehouseId,
        orderId: rmaOrderId || null,
        returnType: 'customer_return',
        reasonCode: rmaReason,
        carrierName: rmaCarrier.trim() || null,
        trackingNumber: rmaTracking.trim() || null,
        notes: rmaNotes.trim() || null,
        lines: [{ productId: rmaProductId, expectedBaseQty: qty }],
      });
      pushToast({
        title: 'Return Request Submitted',
        description: `RMA ${created.rmaNumber} has been submitted for warehouse review.`,
        tone: 'success',
      });
      setCreateRmaOpen(false);
      setRmaOrderId('');
      setRmaSelectedOrderDetail(null);
      setRmaCarrier('');
      setRmaTracking('');
      setRmaNotes('');
      setRmaQty('1');
      await Promise.all([loadHeaderData(), loadTabData()]);
    } catch (err) {
      pushToast({
        title: 'RMA Submission Failed',
        description: err instanceof Error ? err.message : 'Unable to submit return request.',
        tone: 'danger',
      });
    } finally {
      setSubmitting(false);
    }
  };

  const handleCreateOrder = async () => {
    if (!orderWarehouseId || !orderReference.trim() || !orderProductId) {
      pushToast({
        title: 'Validation Error',
        description: 'Warehouse, Order Reference, and SKU are required.',
        tone: 'danger',
      });
      return;
    }
    const qty = Number(orderQty);
    if (!Number.isFinite(qty) || qty <= 0) {
      pushToast({
        title: 'Validation Error',
        description: 'Quantity must be greater than zero.',
        tone: 'danger',
      });
      return;
    }

    setSubmitting(true);
    try {
      await portalClient.createOrder({
        ...(effectiveClientId ? { clientId: effectiveClientId } : {}),
        warehouseId: orderWarehouseId,
        orderReference: orderReference.trim(),
        priority: orderPriority,
        shippingNotes: orderNotes.trim() || null,
        lines: [{ productId: orderProductId, orderedQty: qty }],
      });
      pushToast({
        title: 'Order Submitted',
        description: `Order ${orderReference.trim()} has been created.`,
        tone: 'success',
      });
      setCreateOrderOpen(false);
      setOrderReference('');
      setOrderNotes('');
      setOrderQty('1');
      await Promise.all([loadHeaderData(), loadTabData()]);
    } catch (err) {
      pushToast({
        title: 'Order Failed',
        description: err instanceof Error ? err.message : 'Unable to create order.',
        tone: 'danger',
      });
    } finally {
      setSubmitting(false);
    }
  };

  const handleMarkNotificationRead = async (id: string) => {
    try {
      await portalClient.markNotificationRead(id, effectiveClientId);
      await Promise.all([loadHeaderData(), loadTabData()]);
    } catch (err) {
      pushToast({
        title: 'Error',
        description: err instanceof Error ? err.message : 'Failed to mark notification read.',
        tone: 'danger',
      });
    }
  };

  const handleCreateMembership = async () => {
    const targetClient = memberClientId || effectiveClientId || account?.clients[0]?.id;
    if (!targetClient || !memberEmail.trim() || !memberFullName.trim() || !memberPassword) {
      pushToast({
        title: 'Validation Error',
        description: 'Client, email, full name, and password are required.',
        tone: 'danger',
      });
      return;
    }
    setSubmitting(true);
    try {
      await portalClient.createMembership({
        clientId: targetClient,
        email: memberEmail.trim(),
        fullName: memberFullName.trim(),
        password: memberPassword,
        clientRole: memberRole,
      });
      pushToast({
        title: 'Portal User Added',
        description: `Granted ${memberRole} access to ${memberEmail.trim()}.`,
        tone: 'success',
      });
      setMembershipDrawerOpen(false);
      setMemberEmail('');
      setMemberFullName('');
      setMemberPassword('');
      await loadTabData();
    } catch (err) {
      pushToast({
        title: 'Error',
        description: err instanceof Error ? err.message : 'Unable to create portal membership.',
        tone: 'danger',
      });
    } finally {
      setSubmitting(false);
    }
  };

  const inventoryColumns: ColumnDef<PortalInventoryItem>[] = [
    { key: 'skuCode', header: 'SKU', render: (r) => <span className="font-semibold">{r.skuCode}</span> },
    { key: 'productName', header: 'Product', render: (r) => r.productName },
    { key: 'warehouseCode', header: 'Warehouse', render: (r) => r.warehouseCode },
    { key: 'locationCode', header: 'Location', render: (r) => r.locationCode },
    {
      key: 'stockState',
      header: 'State',
      render: (r) => <StatusBadge tone={statusTone(r.stockState)}>{r.stockState.toUpperCase()}</StatusBadge>,
    },
    { key: 'batchNumber', header: 'Batch / Serial', render: (r) => r.batchNumber || r.serialNumber || '—' },
    { key: 'onHandBaseQty', header: 'On Hand', render: (r) => `${r.onHandBaseQty} ${r.baseUom}` },
    { key: 'availableBaseQty', header: 'Available', render: (r) => `${r.availableBaseQty} ${r.baseUom}` },
  ];

  const orderColumns: ColumnDef<PortalOrderSummary>[] = [
    {
      key: 'orderNumber',
      header: 'Order #',
      render: (r) => (
        <button
          type="button"
          className="text-blue-600 hover:underline font-medium"
          onClick={() => void handleOpenOrderDetail(r.id)}
        >
          {r.orderNumber}
        </button>
      ),
    },
    { key: 'orderReference', header: 'Reference', render: (r) => r.orderReference },
    { key: 'warehouseCode', header: 'Warehouse', render: (r) => r.warehouseCode },
    {
      key: 'status',
      header: 'Status',
      render: (r) => (
        <StatusBadge tone={statusTone(r.status)}>
          {r.status.replace(/_/g, ' ').toUpperCase()}
        </StatusBadge>
      ),
    },
    { key: 'priority', header: 'Priority', render: (r) => r.priority.toUpperCase() },
    {
      key: 'qty',
      header: 'Ordered / Allocated',
      render: (r) => `${r.totalOrderedBaseQty} / ${r.totalAllocatedBaseQty}`,
    },
    { key: 'createdAt', header: 'Created', render: (r) => formatDate(r.createdAt) },
  ];

  const movementColumns: ColumnDef<PortalMovementItem>[] = [
    { key: 'createdAt', header: 'Timestamp', render: (r) => formatDate(r.createdAt) },
    { key: 'skuCode', header: 'SKU', render: (r) => r.skuCode },
    { key: 'warehouseCode', header: 'Warehouse', render: (r) => r.warehouseCode },
    { key: 'locationCode', header: 'Location', render: (r) => r.locationCode },
    { key: 'entryType', header: 'Movement Type', render: (r) => r.entryType.replace(/_/g, ' ') },
    {
      key: 'stockState',
      header: 'State',
      render: (r) => <StatusBadge tone={statusTone(r.stockState)}>{r.stockState.toUpperCase()}</StatusBadge>,
    },
    {
      key: 'qtyDeltaBase',
      header: 'Delta',
      render: (r) => (
        <span className={r.qtyDeltaBase >= 0 ? 'text-emerald-700 font-medium' : 'text-rose-700 font-medium'}>
          {r.qtyDeltaBase >= 0 ? `+${r.qtyDeltaBase}` : r.qtyDeltaBase}
        </span>
      ),
    },
  ];

  const clientOptions = [
    ...(account && account.clients.length > 1 ? [{ value: '', label: 'All Authorized Clients' }] : []),
    ...(account?.clients.map((c) => ({ value: c.id, label: `${c.displayName} (${c.code})` })) ?? []),
  ];

  const warehouseOptions = [
    { value: '', label: 'All Allocated Warehouses' },
    ...(account?.allocatedWarehouses.map((w) => ({
      value: w.warehouseId,
      label: `${w.warehouseName} (${w.warehouseCode})`,
    })) ?? []),
  ];

  return (
    <AppShell
      title="Client Self-Service Portal"
      subtitle="Real-time inventory visibility, order submission, shipments, billing statements, and account access"
      breadcrumbs={[{ label: 'Client Portal' }]}
      workspaceContext="WH-PORTAL"
      headerActions={
        <div className="flex items-center gap-2">
          {canCreateRma && (
            <Button
              variant="secondary"
              onClick={() => {
                if (!rmaProductId && products[0]) setRmaProductId(products[0].id);
                setCreateRmaOpen(true);
              }}
            >
              <Plus className="w-4 h-4 mr-1" />
              Create Return
            </Button>
          )}
          {canCreateAsn && (
            <Button
              variant="secondary"
              onClick={() => {
                if (!asnProductId && products[0]) setAsnProductId(products[0].id);
                setCreateAsnOpen(true);
              }}
            >
              <Plus className="w-4 h-4 mr-1" />
              Submit ASN
            </Button>
          )}
          {canCreateOrder && (
            <Button
              variant="primary"
              onClick={() => {
                if (!orderProductId && products[0]) setOrderProductId(products[0].id);
                setCreateOrderOpen(true);
              }}
            >
              <Plus className="w-4 h-4 mr-1" />
              New Order
            </Button>
          )}
          <Button
            variant="secondary"
            onClick={() => {
              void loadHeaderData();
              void loadTabData();
            }}
          >
            <RefreshCw className="w-4 h-4 mr-1" />
            Refresh
          </Button>
        </div>
      }
    >
      <div className="space-y-6">
        {error && <Alert tone="danger" title="Portal Error">{error}</Alert>}

        {/* Client Context Selector */}
        {account && account.clients.length > 0 && (
          <Card>
            <CardBody>
              <div className="flex flex-wrap items-end gap-4">
                <div className="min-w-[240px] flex-1">
                  <FormField id="portal-client-select" label="Client Organization">
                    <Select
                      id="portal-client-select"
                      value={selectedClientId}
                      options={clientOptions}
                      onChange={(e) => {
                        setSelectedClientId(e.target.value);
                        setPage(1);
                      }}
                    />
                  </FormField>
                </div>
                <div className="min-w-[200px]">
                  <FormField id="portal-wh-filter" label="Warehouse">
                    <Select
                      id="portal-wh-filter"
                      value={warehouseFilter}
                      options={warehouseOptions}
                      onChange={(e) => {
                        setWarehouseFilter(e.target.value);
                        setPage(1);
                      }}
                    />
                  </FormField>
                </div>
                <div className="min-w-[220px] flex-1">
                  <FormField id="portal-search" label="Search">
                    <Input
                      id="portal-search"
                      placeholder="Search SKU, Order #, Tracking, RMA..."
                      value={search}
                      onChange={(e) => {
                        setSearch(e.target.value);
                        setPage(1);
                      }}
                    />
                  </FormField>
                </div>
              </div>
            </CardBody>
          </Card>
        )}

        {/* KPI Cards */}
        {dashboard && (
          <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-4">
            <Card>
              <CardBody>
                <div className="text-xs font-medium text-slate-500 uppercase">Available Stock</div>
                <div className="mt-1 text-2xl font-bold text-slate-900">
                  {dashboard.availableUnitsTotal.toLocaleString()}
                </div>
              </CardBody>
            </Card>
            <Card>
              <CardBody>
                <div className="text-xs font-medium text-slate-500 uppercase">Active SKUs</div>
                <div className="mt-1 text-2xl font-bold text-slate-900">
                  {dashboard.activeSkusCount}
                </div>
              </CardBody>
            </Card>
            <Card>
              <CardBody>
                <div className="text-xs font-medium text-slate-500 uppercase">Open Orders</div>
                <div className="mt-1 text-2xl font-bold text-blue-600">
                  {dashboard.openOrdersCount}
                </div>
              </CardBody>
            </Card>
            <Card>
              <CardBody>
                <div className="text-xs font-medium text-slate-500 uppercase">Inbound ASNs</div>
                <div className="mt-1 text-2xl font-bold text-slate-900">
                  {dashboard.inProgressReceivingCount}
                </div>
              </CardBody>
            </Card>
            <Card>
              <CardBody>
                <div className="text-xs font-medium text-slate-500 uppercase">Shipments</div>
                <div className="mt-1 text-2xl font-bold text-emerald-700">
                  {dashboard.dispatchedShipmentsCount}
                </div>
              </CardBody>
            </Card>
            <Card>
              <CardBody>
                <div className="text-xs font-medium text-slate-500 uppercase">Notifications</div>
                <div className="mt-1 text-2xl font-bold text-amber-600">
                  {dashboard.unreadNotificationsCount}
                </div>
              </CardBody>
            </Card>
          </div>
        )}

        {/* Navigation Tabs */}
        <Tabs
          activeId={activeTab}
          onChange={(id) => {
            setActiveTab(id as PortalTab);
            setPage(1);
          }}
          items={[
            { id: 'overview', label: 'Overview & Reports' },
            { id: 'inventory', label: 'Inventory & Stock' },
            { id: 'orders', label: 'Orders & Tracking' },
            { id: 'logistics', label: 'Receiving & Shipments' },
            { id: 'movements', label: 'Stock Movements' },
            { id: 'exceptions', label: 'Returns & Damage' },
            { id: 'billing', label: 'Billing & Documents' },
            { id: 'integrations', label: 'Integrations & API' },
            { id: 'account', label: 'Notifications & Account' },
          ]}
        />

        {/* Tab 1: Overview & Reports */}
        {activeTab === 'overview' && (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <Card>
              <CardHeader
                title="30-Day Operational Summary"
                description={reportSummary ? `${reportSummary.fromDate} to ${reportSummary.toDate}` : ''}
              />
              <CardBody>
                {reportSummary ? (
                  <div className="grid grid-cols-2 gap-4 text-sm">
                    <div className="p-3 bg-slate-50 rounded border border-slate-200">
                      <div className="text-slate-500">Inbound ASNs</div>
                      <div className="text-lg font-semibold">{reportSummary.inboundOrdersCount}</div>
                    </div>
                    <div className="p-3 bg-slate-50 rounded border border-slate-200">
                      <div className="text-slate-500">Received Units</div>
                      <div className="text-lg font-semibold">{reportSummary.receivedUnitsTotal.toLocaleString()}</div>
                    </div>
                    <div className="p-3 bg-slate-50 rounded border border-slate-200">
                      <div className="text-slate-500">Outbound Orders</div>
                      <div className="text-lg font-semibold">{reportSummary.outboundOrdersCount}</div>
                    </div>
                    <div className="p-3 bg-slate-50 rounded border border-slate-200">
                      <div className="text-slate-500">Dispatched Shipments</div>
                      <div className="text-lg font-semibold">{reportSummary.shippedOrdersCount}</div>
                    </div>
                    <div className="p-3 bg-slate-50 rounded border border-slate-200">
                      <div className="text-slate-500">Returns / RMAs</div>
                      <div className="text-lg font-semibold">{reportSummary.returnsCount}</div>
                    </div>
                    <div className="p-3 bg-slate-50 rounded border border-slate-200">
                      <div className="text-slate-500">Damage Incidents</div>
                      <div className="text-lg font-semibold">{reportSummary.damageIncidentsCount}</div>
                    </div>
                  </div>
                ) : (
                  <EmptyState title="No Report Data" description="Select a client organization to view operational analytics." />
                )}
              </CardBody>
            </Card>

            <Card>
              <CardHeader title="Active Contracts & Warehouse Allocations" />
              <CardBody>
                {contracts.length === 0 ? (
                  <EmptyState title="No Active Contracts" description="No active commercial contracts found for this client." />
                ) : (
                  <div className="space-y-3">
                    {contracts.map((c) => (
                      <div key={c.id} className="p-3 border border-slate-200 rounded flex items-center justify-between">
                        <div>
                          <div className="font-semibold text-slate-900">{c.contractNumber}</div>
                          <div className="text-xs text-slate-500">
                            Warehouse: {c.warehouseCode} · Billing: {c.billingFrequency} · Free Storage: {c.freeStorageDays}d
                          </div>
                        </div>
                        <StatusBadge tone={statusTone(c.status)}>{c.status.toUpperCase()}</StatusBadge>
                      </div>
                    ))}
                  </div>
                )}
              </CardBody>
            </Card>
          </div>
        )}

        {/* Tab 2: Inventory & Product Catalog */}
        {activeTab === 'inventory' && (
          <div className="space-y-6">
            <Card>
              <CardHeader
                title="Client Inventory Balances"
                description="Live available, reserved, and quarantined stock across allocated warehouses"
                actions={
                  <div className="w-48">
                    <Select
                      id="portal-stock-state-filter"
                      value={stockStateFilter}
                      options={[
                        { value: '', label: 'All Stock States' },
                        { value: 'available', label: 'Available' },
                        { value: 'quarantined', label: 'Quarantined' },
                        { value: 'blocked', label: 'Blocked' },
                        { value: 'damaged', label: 'Damaged' },
                      ]}
                      onChange={(e) => {
                        setStockStateFilter(e.target.value);
                        setPage(1);
                      }}
                    />
                  </div>
                }
              />
              <CardBody>
                {inventory.length === 0 && !loading ? (
                  <EmptyState title="No Stock Balances" description="No on-hand inventory matches your filters." />
                ) : (
                  <>
                    <DataTable columns={inventoryColumns} rows={inventory} getRowKey={(r) => r.balanceId} loading={loading} />
                    <div className="mt-4">
                      <Pagination page={page} totalPages={Math.max(1, Math.ceil(inventoryTotal / pageSize))} totalItems={inventoryTotal} onPageChange={setPage} />
                    </div>
                  </>
                )}
              </CardBody>
            </Card>

            <Card>
              <CardHeader title="Client Product Catalog" description="Active SKUs, base UOM, tracking rules, and media" />
              <CardBody>
                {products.length === 0 ? (
                  <EmptyState title="No Products" description="No SKUs found for this client." />
                ) : (
                  <DataTable<PortalProductItem>
                    getRowKey={(r) => r.id}
                    rows={products}
                    columns={[
                      { key: 'skuCode', header: 'SKU', render: (r) => <span className="font-semibold">{r.skuCode}</span> },
                      { key: 'name', header: 'Product Name', render: (r) => r.name },
                      { key: 'baseUom', header: 'UOM', render: (r) => r.baseUom },
                      {
                        key: 'tracking',
                        header: 'Tracking',
                        render: (r) =>
                          [
                            r.trackBatch ? 'Batch' : null,
                            r.trackSerial ? 'Serial' : null,
                            r.trackExpiry ? 'Expiry' : null,
                          ]
                            .filter(Boolean)
                            .join(', ') || 'Standard',
                      },
                      { key: 'status', header: 'Status', render: (r) => <StatusBadge tone={statusTone(r.status)}>{r.status.toUpperCase()}</StatusBadge> },
                    ]}
                  />
                )}
              </CardBody>
            </Card>
          </div>
        )}

        {/* Tab 3: Orders */}
        {activeTab === 'orders' && (
          <Card>
            <CardHeader title="Outbound Orders & Fulfillment Tracking" />
            <CardBody>
              {orders.length === 0 && !loading ? (
                <EmptyState title="No Orders Found" description="Submit a new order or adjust your search filters." />
              ) : (
                <>
                  <DataTable columns={orderColumns} rows={orders} getRowKey={(r) => r.id} loading={loading} />
                  <div className="mt-4">
                    <Pagination page={page} totalPages={Math.max(1, Math.ceil(ordersTotal / pageSize))} totalItems={ordersTotal} onPageChange={setPage} />
                  </div>
                </>
              )}
            </CardBody>
          </Card>
        )}

        {/* Tab 4: Receiving & Shipments */}
        {activeTab === 'logistics' && (
          <div className="space-y-6">
            <Card>
              <CardHeader title="Inbound Receiving (ASNs)" />
              <CardBody>
                {receiving.length === 0 ? (
                  <EmptyState title="No Inbound ASNs" description="No inbound receiving orders found." />
                ) : (
                  <DataTable<PortalReceivingItem>
                    getRowKey={(r) => r.id}
                    rows={receiving}
                    columns={[
                      {
                        key: 'asnNumber',
                        header: 'ASN #',
                        render: (r) => (
                          <button
                            type="button"
                            className="text-blue-600 hover:underline font-medium"
                            onClick={() => void handleOpenAsnDetail(r.id)}
                          >
                            {r.asnNumber}
                          </button>
                        ),
                      },
                      { key: 'warehouseCode', header: 'Warehouse', render: (r) => r.warehouseCode },
                      { key: 'status', header: 'Status', render: (r) => <StatusBadge tone={statusTone(r.status)}>{r.status.toUpperCase()}</StatusBadge> },
                      { key: 'qty', header: 'Expected / Received', render: (r) => `${r.totalExpectedQty} / ${r.totalReceivedQty}` },
                      { key: 'createdAt', header: 'Created', render: (r) => formatDate(r.createdAt) },
                    ]}
                  />
                )}
              </CardBody>
            </Card>

            <Card>
              <CardHeader title="Outbound Shipments & Tracking" />
              <CardBody>
                {shipments.length === 0 ? (
                  <EmptyState title="No Shipments" description="No outbound shipments found." />
                ) : (
                  <DataTable<PortalShipmentItem>
                    getRowKey={(r) => r.id}
                    rows={shipments}
                    columns={[
                      { key: 'shipmentNumber', header: 'Shipment #', render: (r) => <span className="font-medium">{r.shipmentNumber}</span> },
                      { key: 'orderNumber', header: 'Order #', render: (r) => r.orderNumber ?? '—' },
                      { key: 'carrierName', header: 'Carrier', render: (r) => r.carrierName ?? '—' },
                      { key: 'trackingNumber', header: 'Tracking #', render: (r) => r.trackingNumber ?? '—' },
                      { key: 'status', header: 'Status', render: (r) => <StatusBadge tone={statusTone(r.status)}>{r.status.toUpperCase()}</StatusBadge> },
                      { key: 'dispatchedAt', header: 'Dispatched', render: (r) => formatDate(r.dispatchedAt) },
                    ]}
                  />
                )}
              </CardBody>
            </Card>
          </div>
        )}

        {/* Tab 5: Stock Movements */}
        {activeTab === 'movements' && (
          <Card>
            <CardHeader title="Inventory Ledger Movements" description="Immutable audit trail of stock receipts, picks, transfers, and adjustments" />
            <CardBody>
              {movements.length === 0 && !loading ? (
                <EmptyState title="No Movements" description="No ledger movements recorded for this client." />
              ) : (
                <>
                  <DataTable columns={movementColumns} rows={movements} getRowKey={(r) => r.id} loading={loading} />
                  <div className="mt-4">
                    <Pagination page={page} totalPages={Math.max(1, Math.ceil(movementsTotal / pageSize))} totalItems={movementsTotal} onPageChange={setPage} />
                  </div>
                </>
              )}
            </CardBody>
          </Card>
        )}

        {/* Tab 6: Returns & Damage */}
        {activeTab === 'exceptions' && (
          <div className="space-y-6">
            <Card>
              <CardHeader title="Returns & RMA Requests" />
              <CardBody>
                {returns.length === 0 ? (
                  <EmptyState title="No Returns" description="No return authorizations found." />
                ) : (
                  <DataTable<PortalReturnItem>
                    getRowKey={(r) => r.id}
                    rows={returns}
                    columns={[
                      {
                        key: 'rmaNumber',
                        header: 'RMA #',
                        render: (r) => (
                          <button
                            type="button"
                            className="text-blue-600 hover:underline font-medium"
                            onClick={() => void handleOpenRmaDetail(r.id)}
                          >
                            {r.rmaNumber}
                          </button>
                        ),
                      },
                      { key: 'orderNumber', header: 'Order #', render: (r) => r.orderNumber ?? '—' },
                      { key: 'reasonCode', header: 'Reason', render: (r) => r.reasonCode?.replace(/_/g, ' ') ?? '—' },
                      {
                        key: 'qty',
                        header: 'Req / Rcv',
                        render: (r) => `${r.totalExpectedQty ?? 0} / ${r.totalReceivedQty ?? 0}`,
                      },
                      { key: 'warehouseCode', header: 'Warehouse', render: (r) => r.warehouseCode },
                      { key: 'status', header: 'Status', render: (r) => <StatusBadge tone={statusTone(r.status)}>{r.status.toUpperCase()}</StatusBadge> },
                      { key: 'trackingNumber', header: 'Tracking #', render: (r) => r.trackingNumber ?? '—' },
                      { key: 'createdAt', header: 'Created', render: (r) => formatDate(r.createdAt) },
                    ]}
                  />
                )}
              </CardBody>
            </Card>

            <Card>
              <CardHeader title="Damage & Disposition Incidents" />
              <CardBody>
                {damageIncidents.length === 0 ? (
                  <EmptyState title="No Damage Incidents" description="No damage incidents reported for this client." />
                ) : (
                  <DataTable<PortalDamageItem>
                    getRowKey={(r) => r.id}
                    rows={damageIncidents}
                    columns={[
                      { key: 'incidentNumber', header: 'Incident #', render: (r) => <span className="font-medium">{r.incidentNumber}</span> },
                      { key: 'skuCode', header: 'SKU', render: (r) => `${r.skuCode} — ${r.productName}` },
                      { key: 'qty', header: 'Qty', render: (r) => `${r.confirmedQuantity ?? r.reportedQuantity} ${r.uom}` },
                      { key: 'severity', header: 'Severity', render: (r) => <StatusBadge tone={statusTone(r.severity)}>{r.severity.toUpperCase()}</StatusBadge> },
                      { key: 'status', header: 'Status', render: (r) => <StatusBadge tone={statusTone(r.status)}>{r.status.replace(/_/g, ' ').toUpperCase()}</StatusBadge> },
                      { key: 'dispositionType', header: 'Disposition', render: (r) => r.dispositionType?.replace(/_/g, ' ') ?? 'Pending' },
                    ]}
                  />
                )}
              </CardBody>
            </Card>
          </div>
        )}

        {/* Tab 7: Billing & Documents */}
        {activeTab === 'billing' && (
          <div className="space-y-6">
            <Card>
              <CardHeader title="Finalized Billing Statements & PDF Downloads" />
              <CardBody>
                {statements.length === 0 ? (
                  <EmptyState title="No Billing Statements" description="No finalized billing statements found." />
                ) : (
                  <DataTable<PortalBillingStatement>
                    getRowKey={(r) => r.id}
                    rows={statements}
                    columns={[
                      {
                        key: 'statementNumber',
                        header: 'Statement #',
                        render: (r) => (
                          <button
                            type="button"
                            className="text-blue-600 hover:underline font-medium"
                            onClick={() => void handleOpenBillingDetail(r.id)}
                          >
                            {r.statementNumber}
                          </button>
                        ),
                      },
                      { key: 'warehouseCode', header: 'Warehouse', render: (r) => r.warehouseCode },
                      { key: 'period', header: 'Period', render: (r) => `${r.periodStart.slice(0, 10)} → ${r.periodEnd.slice(0, 10)}` },
                      {
                        key: 'subtotal',
                        header: 'Subtotal',
                        render: (r) =>
                          r.chargesSubtotal !== undefined
                            ? `${r.currency} ${r.chargesSubtotal.toFixed(2)}`
                            : '—',
                      },
                      {
                        key: 'tax',
                        header: 'Tax',
                        render: (r) =>
                          r.taxAmount !== undefined ? `${r.currency} ${r.taxAmount.toFixed(2)}` : '—',
                      },
                      { key: 'totalAmount', header: 'Total', render: (r) => <span className="font-semibold">{r.currency} {r.totalAmount.toFixed(2)}</span> },
                      { key: 'status', header: 'Status', render: (r) => <StatusBadge tone={statusTone(r.status)}>{r.status.toUpperCase()}</StatusBadge> },
                      {
                        key: 'actions',
                        header: 'PDF',
                        render: (r) => (
                          <Button
                            variant="secondary"
                            size="sm"
                            disabled={downloadingPdfId === r.id}
                            onClick={() => void handleDownloadPdf(r.id, r.statementNumber)}
                          >
                            <Download className="w-3.5 h-3.5 mr-1" />
                            {downloadingPdfId === r.id ? 'Generating...' : 'PDF'}
                          </Button>
                        ),
                      },
                    ]}
                  />
                )}
              </CardBody>
            </Card>

            <Card>
              <CardHeader title="Documents & Product Media" />
              <CardBody>
                {documents.length === 0 ? (
                  <EmptyState title="No Documents" description="No product media or damage evidence attachments available." />
                ) : (
                  <DataTable<PortalDocumentItem>
                    getRowKey={(r) => r.id}
                    rows={documents}
                    columns={[
                      { key: 'title', header: 'Title', render: (r) => r.title },
                      { key: 'source', header: 'Source', render: (r) => r.source.replace(/_/g, ' ') },
                      { key: 'referenceCode', header: 'Reference', render: (r) => r.referenceCode },
                      {
                        key: 'fileUrl',
                        header: 'File',
                        render: (r) => (
                          <a href={r.fileUrl} target="_blank" rel="noreferrer" className="text-blue-600 hover:underline inline-flex items-center gap-1">
                            <FileText className="w-3.5 h-3.5" />
                            {r.fileName}
                          </a>
                        ),
                      },
                    ]}
                  />
                )}
              </CardBody>
            </Card>
          </div>
        )}

        {/* Tab 8: Integrations & API */}
        {activeTab === 'integrations' && (
          <div className="space-y-6">
            {revealedCredentials && (
              <Alert tone="warning" title="Save Your New Credentials Now (Shown Only Once)">
                <div className="space-y-1 text-xs font-mono">
                  {revealedCredentials.apiKey && <div>API Key: {revealedCredentials.apiKey}</div>}
                  {revealedCredentials.signingSecret && <div>Signing Secret: {revealedCredentials.signingSecret}</div>}
                </div>
              </Alert>
            )}

            <Card>
              <CardHeader
                title="API Keys & Webhook Connectors"
                description="Manage client-scoped API credentials and outbound webhook subscriptions"
                actions={
                  canCreateOrder ? (
                    <Button variant="primary" size="sm" onClick={() => setCreateIntOpen(true)}>
                      <KeyRound className="w-4 h-4 mr-1" />
                      New Integration
                    </Button>
                  ) : undefined
                }
              />
              <CardBody>
                {connectors.length === 0 ? (
                  <EmptyState title="No Integrations Configured" description="Create an API key or webhook endpoint to integrate your ERP or storefront." />
                ) : (
                  <DataTable<IntegrationConnector>
                    getRowKey={(r) => r.id}
                    rows={connectors}
                    columns={[
                      { key: 'connectorCode', header: 'Code', render: (r) => <span className="font-mono text-xs">{r.connectorCode}</span> },
                      { key: 'name', header: 'Name', render: (r) => <span className="font-medium">{r.name}</span> },
                      { key: 'connectorType', header: 'Type', render: (r) => r.connectorType.replace(/_/g, ' ') },
                      { key: 'authMode', header: 'Auth', render: (r) => r.authMode },
                      {
                        key: 'credentials',
                        header: 'Credentials',
                        render: (r) =>
                          r.credentialHints?.map((cr) => `${cr.credentialKind}:${cr.maskedHint}`).join(', ') || '—',
                      },
                      { key: 'status', header: 'Status', render: (r) => <StatusBadge tone={statusTone(r.status)}>{r.status.toUpperCase()}</StatusBadge> },
                      {
                        key: 'actions',
                        header: 'Actions',
                        render: (r) => (
                          <div className="flex gap-1">
                            <Button variant="secondary" size="sm" onClick={() => void handleToggleIntegrationStatus(r)}>
                              {r.status === 'active' ? 'Pause' : 'Activate'}
                            </Button>
                            <Button variant="secondary" size="sm" onClick={() => void handleRotateCredential(r, r.authMode === 'hmac_sha256' ? 'signing_secret' : 'api_key')}>
                              <RotateCw className="w-3.5 h-3.5 mr-1" />
                              Rotate
                            </Button>
                          </div>
                        ),
                      },
                    ]}
                  />
                )}
              </CardBody>
            </Card>

            <Card>
              <CardHeader title="Webhook Delivery History (Outbox)" />
              <CardBody>
                {outboxEvents.length === 0 ? (
                  <EmptyState title="No Delivery Attempts" description="Outbound webhook deliveries will appear here." />
                ) : (
                  <DataTable<IntegrationOutboxItem>
                    getRowKey={(r) => r.id}
                    rows={outboxEvents}
                    columns={[
                      { key: 'eventType', header: 'Event', render: (r) => r.eventType },
                      { key: 'status', header: 'Status', render: (r) => <StatusBadge tone={statusTone(r.status)}>{r.status.toUpperCase()}</StatusBadge> },
                      { key: 'attemptCount', header: 'Attempts', render: (r) => String(r.attemptCount) },
                      { key: 'lastHttpStatus', header: 'HTTP', render: (r) => r.lastHttpStatus ? String(r.lastHttpStatus) : '—' },
                      { key: 'createdAt', header: 'Created', render: (r) => formatDate(r.createdAt) },
                      {
                        key: 'replay',
                        header: 'Replay',
                        render: (r) => (
                          <Button variant="secondary" size="sm" onClick={() => void handleReplayOutbox(r.id)}>
                            Replay
                          </Button>
                        ),
                      },
                    ]}
                  />
                )}
              </CardBody>
            </Card>
          </div>
        )}

        {/* Tab 9: Notifications & Account */}
        {activeTab === 'account' && (
          <div className="space-y-6">
            <Card>
              <CardHeader
                title="Client Notifications"
                actions={
                  <div className="flex flex-wrap items-center gap-2">
                    <div className="w-40">
                      <Select
                        id="notif-cat-filter"
                        value={notifCategoryFilter}
                        options={[
                          { value: '', label: 'All Categories' },
                          { value: 'order', label: 'Orders' },
                          { value: 'receiving', label: 'Receiving / ASN' },
                          { value: 'return', label: 'Returns / RMA' },
                          { value: 'billing', label: 'Billing' },
                        ]}
                        onChange={(e) => setNotifCategoryFilter(e.target.value)}
                      />
                    </div>
                    <Button
                      variant={notifUnreadOnly ? 'primary' : 'secondary'}
                      size="sm"
                      onClick={() => setNotifUnreadOnly((v) => !v)}
                    >
                      {notifUnreadOnly ? 'Unread Only' : 'All'}
                    </Button>
                    <Button variant="secondary" size="sm" onClick={() => void handleMarkAllRead()}>
                      Mark All Read
                    </Button>
                  </div>
                }
              />
              <CardBody>
                {notifications.length === 0 ? (
                  <EmptyState title="No Notifications" description="You are all caught up." />
                ) : (
                  <div className="space-y-3">
                    {notifications.map((n) => (
                      <div key={n.id} className="p-3 border border-slate-200 rounded flex items-start justify-between gap-4">
                        <div className="flex items-start gap-3">
                          <Bell className="w-4 h-4 mt-1 text-blue-600 shrink-0" />
                          <div>
                            <div className="font-semibold text-slate-900">{n.title}</div>
                            <div className="text-sm text-slate-600">{n.message}</div>
                            <div className="text-xs text-slate-400 mt-1">{formatDate(n.createdAt)}</div>
                          </div>
                        </div>
                        {!n.isRead && (
                          <Button variant="secondary" size="sm" onClick={() => void handleMarkNotificationRead(n.id)}>
                            Mark Read
                          </Button>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </CardBody>
            </Card>

            {account && (
              <Card>
                <CardHeader title="Account & Organization Profile" />
                <CardBody>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-sm">
                    <div>
                      <div className="text-slate-500">Signed-In User</div>
                      <div className="font-semibold">{account.user.fullName} ({account.user.email})</div>
                    </div>
                    <div>
                      <div className="text-slate-500">Assigned Roles</div>
                      <div className="font-semibold">{account.user.roles.join(', ')}</div>
                    </div>
                  </div>
                </CardBody>
              </Card>
            )}

            {isPortalAdmin && (
              <Card>
                <CardHeader
                  title="Portal User Memberships (Admin)"
                  actions={
                    <Button variant="primary" size="sm" onClick={() => setMembershipDrawerOpen(true)}>
                      <Users className="w-4 h-4 mr-1" />
                      Add Portal User
                    </Button>
                  }
                />
                <CardBody>
                  {memberships.length === 0 ? (
                    <EmptyState title="No Portal Memberships" description="No external client users assigned yet." />
                  ) : (
                    <DataTable<PortalMembership>
                      getRowKey={(r) => r.id}
                      rows={memberships}
                      columns={[
                        { key: 'userFullName', header: 'User', render: (r) => `${r.userFullName} (${r.userEmail})` },
                        { key: 'clientName', header: 'Client', render: (r) => `${r.clientName} (${r.clientCode})` },
                        { key: 'clientRole', header: 'Portal Role', render: (r) => r.clientRole.toUpperCase() },
                        {
                          key: 'isActive',
                          header: 'Status',
                          render: (r) => <StatusBadge tone={r.isActive ? 'success' : 'neutral'}>{r.isActive ? 'ACTIVE' : 'INACTIVE'}</StatusBadge>,
                        },
                        {
                          key: 'actions',
                          header: 'Actions',
                          render: (r) => (
                            <div className="flex gap-1">
                              <Button variant="secondary" size="sm" onClick={() => void handleToggleMembership(r)}>
                                {r.isActive ? 'Deactivate' : 'Activate'}
                              </Button>
                              <Button variant="secondary" size="sm" onClick={() => void handleDeleteMembership(r)}>
                                Revoke
                              </Button>
                            </div>
                          ),
                        },
                      ]}
                    />
                  )}
                </CardBody>
              </Card>
            )}
          </div>
        )}
      </div>

      {/* Order Detail Drawer */}
      <Drawer
        open={orderDrawerOpen}
        onClose={() => setOrderDrawerOpen(false)}
        title={orderDetail ? `Order ${orderDetail.order.orderNumber}` : 'Order Details'}
      >
        {orderDetail && (
          <div className="space-y-4 text-sm">
            <div className="grid grid-cols-2 gap-3">
              <div>
                <div className="text-slate-500">Reference</div>
                <div className="font-semibold">{orderDetail.order.orderReference}</div>
              </div>
              <div>
                <div className="text-slate-500">Status</div>
                <StatusBadge tone={statusTone(orderDetail.order.status)}>{orderDetail.order.status.toUpperCase()}</StatusBadge>
              </div>
            </div>
            <div>
              <div className="font-semibold mb-2">Order Lines ({orderDetail.lines.length})</div>
              <div className="space-y-2">
                {orderDetail.lines.map((line) => (
                  <div key={line.id} className="p-2 border border-slate-200 rounded flex justify-between">
                    <span>{line.skuCode ?? line.productId} — {line.productName ?? ''}</span>
                    <span className="font-medium">{line.orderedQty} {line.orderedUomCode}</span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}
      </Drawer>

      {/* Create Order Drawer */}
      <Drawer open={createOrderOpen} onClose={() => setCreateOrderOpen(false)} title="Submit New Outbound Order">
        <div className="space-y-4">
          <FormField id="portal-order-wh" label="Fulfillment Warehouse" required>
            <Select
              id="portal-order-wh"
              value={orderWarehouseId}
              options={[
                { value: '', label: 'Select warehouse...' },
                ...(account?.allocatedWarehouses.map((w) => ({
                  value: w.warehouseId,
                  label: `${w.warehouseName} (${w.warehouseCode})`,
                })) ?? []),
              ]}
              onChange={(e) => setOrderWarehouseId(e.target.value)}
            />
          </FormField>

          <FormField id="portal-order-ref" label="Customer Order Reference" required>
            <Input
              id="portal-order-ref"
              value={orderReference}
              onChange={(e) => setOrderReference(e.target.value)}
              placeholder="PO-2026-001"
            />
          </FormField>

          <FormField id="portal-order-priority" label="Priority">
            <Select
              id="portal-order-priority"
              value={orderPriority}
              options={[
                { value: 'normal', label: 'Normal' },
                { value: 'high', label: 'High' },
                { value: 'urgent', label: 'Urgent' },
              ]}
              onChange={(e) => setOrderPriority(e.target.value as 'normal' | 'high' | 'urgent')}
            />
          </FormField>

          <FormField id="portal-order-sku" label="Product SKU" required>
            <Select
              id="portal-order-sku"
              value={orderProductId}
              options={[
                { value: '', label: 'Select SKU...' },
                ...products.map((p) => ({
                  value: p.id,
                  label: `${p.skuCode} — ${p.name} (${p.baseUom})`,
                })),
              ]}
              onChange={(e) => setOrderProductId(e.target.value)}
            />
          </FormField>

          <FormField id="portal-order-qty" label="Quantity" required>
            <Input
              id="portal-order-qty"
              type="number"
              min="1"
              value={orderQty}
              onChange={(e) => setOrderQty(e.target.value)}
            />
          </FormField>

          <FormField id="portal-order-notes" label="Shipping Notes">
            <Input
              id="portal-order-notes"
              value={orderNotes}
              onChange={(e) => setOrderNotes(e.target.value)}
              placeholder="Optional delivery instructions"
            />
          </FormField>

          <div className="flex justify-end gap-2 pt-4">
            <Button variant="secondary" onClick={() => setCreateOrderOpen(false)}>
              Cancel
            </Button>
            <Button variant="primary" disabled={submitting} onClick={() => void handleCreateOrder()}>
              {submitting ? 'Submitting...' : 'Submit Order'}
            </Button>
          </div>
        </div>
      </Drawer>

      {/* Add Portal Membership Drawer */}
      <Drawer open={membershipDrawerOpen} onClose={() => setMembershipDrawerOpen(false)} title="Assign Client Portal User">
        <div className="space-y-4">
          <FormField id="member-client" label="Client Organization" required>
            <Select
              id="member-client"
              value={memberClientId}
              options={
                account?.clients.map((c) => ({
                  value: c.id,
                  label: `${c.displayName} (${c.code})`,
                })) ?? []
              }
              onChange={(e) => setMemberClientId(e.target.value)}
            />
          </FormField>
          <FormField id="member-email" label="User Email" required>
            <Input id="member-email" value={memberEmail} onChange={(e) => setMemberEmail(e.target.value)} placeholder="client@acme.com" />
          </FormField>
          <FormField id="member-name" label="Full Name" required>
            <Input id="member-name" value={memberFullName} onChange={(e) => setMemberFullName(e.target.value)} placeholder="Jane Doe" />
          </FormField>
          <FormField id="member-password" label="Temporary Password" required>
            <Input id="member-password" type="password" value={memberPassword} onChange={(e) => setMemberPassword(e.target.value)} />
          </FormField>
          <FormField id="member-role" label="Portal Role">
            <Select
              id="member-role"
              value={memberRole}
              options={[
                { value: 'admin', label: 'Client Admin' },
                { value: 'member', label: 'Member (Create Orders)' },
                { value: 'viewer', label: 'Viewer (Read-Only)' },
              ]}
              onChange={(e) => setMemberRole(e.target.value as 'admin' | 'member' | 'viewer')}
            />
          </FormField>
          <div className="flex justify-end gap-2 pt-4">
            <Button variant="secondary" onClick={() => setMembershipDrawerOpen(false)}>Cancel</Button>
            <Button variant="primary" disabled={submitting} onClick={() => void handleCreateMembership()}>
              {submitting ? 'Saving...' : 'Create Portal Access'}
            </Button>
          </div>
        </div>
      </Drawer>

      {/* Inbound ASN Detail Drawer */}
      <Drawer
        open={asnDetailOpen}
        onClose={() => setAsnDetailOpen(false)}
        title={asnDetail ? `Inbound ASN ${asnDetail.inboundNumber}` : 'ASN Details'}
      >
        {asnDetail && (
          <div className="space-y-4 text-sm">
            <div className="grid grid-cols-2 gap-3">
              <div>
                <div className="text-slate-500">Reference</div>
                <div className="font-semibold">{asnDetail.referenceType} · {asnDetail.referenceNumber}</div>
              </div>
              <div>
                <div className="text-slate-500">Status</div>
                <StatusBadge tone={statusTone(asnDetail.status)}>{asnDetail.status.toUpperCase()}</StatusBadge>
              </div>
              <div>
                <div className="text-slate-500">Supplier</div>
                <div className="font-medium">{asnDetail.supplierName ?? '—'}</div>
              </div>
              <div>
                <div className="text-slate-500">Expected Arrival</div>
                <div className="font-medium">{formatDate(asnDetail.expectedArrivalAt)}</div>
              </div>
            </div>
            <div>
              <div className="font-semibold mb-2">Expected Lines ({asnDetail.lines.length})</div>
              <div className="space-y-2">
                {asnDetail.lines.map((line) => (
                  <div key={line.id} className="p-2 border border-slate-200 rounded flex justify-between">
                    <span>{line.skuCode ?? line.productId} — {line.productName ?? ''}</span>
                    <span className="font-medium">
                      Exp: {line.expectedQty} {line.expectedUomCode} · Rcv: {line.receivedAcceptedBaseQty}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}
      </Drawer>

      {/* Submit Inbound ASN Drawer */}
      <Drawer open={createAsnOpen} onClose={() => setCreateAsnOpen(false)} title="Submit Inbound ASN">
        <div className="space-y-4">
          <FormField id="portal-asn-wh" label="Destination Warehouse" required>
            <Select
              id="portal-asn-wh"
              value={asnWarehouseId}
              options={[
                { value: '', label: 'Select warehouse...' },
                ...(account?.allocatedWarehouses.map((w) => ({
                  value: w.warehouseId,
                  label: `${w.warehouseName} (${w.warehouseCode})`,
                })) ?? []),
              ]}
              onChange={(e) => setAsnWarehouseId(e.target.value)}
            />
          </FormField>

          <FormField id="portal-asn-reftype" label="Reference Type">
            <Select
              id="portal-asn-reftype"
              value={asnRefType}
              options={[
                { value: 'ASN', label: 'ASN (Advance Shipment Notice)' },
                { value: 'PO', label: 'PO (Purchase Order)' },
                { value: 'transfer', label: 'Stock Transfer' },
              ]}
              onChange={(e) => setAsnRefType(e.target.value as 'ASN' | 'PO' | 'transfer')}
            />
          </FormField>

          <FormField id="portal-asn-ref" label="Reference Number" required>
            <Input
              id="portal-asn-ref"
              value={asnReference}
              onChange={(e) => setAsnReference(e.target.value)}
              placeholder="ASN-2026-001"
            />
          </FormField>

          <FormField id="portal-asn-supplier" label="Supplier / Vendor Name">
            <Input
              id="portal-asn-supplier"
              value={asnSupplier}
              onChange={(e) => setAsnSupplier(e.target.value)}
              placeholder="Global Manufacturing Co."
            />
          </FormField>

          <FormField id="portal-asn-eta" label="Expected Arrival Date">
            <Input
              id="portal-asn-eta"
              type="date"
              value={asnExpectedDate}
              onChange={(e) => setAsnExpectedDate(e.target.value)}
            />
          </FormField>

          <FormField id="portal-asn-sku" label="Product SKU" required>
            <Select
              id="portal-asn-sku"
              value={asnProductId}
              options={[
                { value: '', label: 'Select SKU...' },
                ...products.map((p) => ({
                  value: p.id,
                  label: `${p.skuCode} — ${p.name} (${p.baseUom})`,
                })),
              ]}
              onChange={(e) => setAsnProductId(e.target.value)}
            />
          </FormField>

          <FormField id="portal-asn-qty" label="Expected Quantity" required>
            <Input
              id="portal-asn-qty"
              type="number"
              min="1"
              value={asnQty}
              onChange={(e) => setAsnQty(e.target.value)}
            />
          </FormField>

          <FormField id="portal-asn-notes" label="Receiving Notes">
            <Input
              id="portal-asn-notes"
              value={asnNotes}
              onChange={(e) => setAsnNotes(e.target.value)}
              placeholder="Pallet count or dock instructions"
            />
          </FormField>

          <div className="flex justify-end gap-2 pt-4">
            <Button variant="secondary" onClick={() => setCreateAsnOpen(false)}>
              Cancel
            </Button>
            <Button variant="primary" disabled={submitting} onClick={() => void handleCreateAsn()}>
              {submitting ? 'Submitting...' : 'Submit ASN'}
            </Button>
          </div>
        </div>
      </Drawer>

      {/* RMA Detail Drawer */}
      <Drawer
        open={rmaDetailOpen}
        onClose={() => setRmaDetailOpen(false)}
        title={rmaDetail ? `RMA ${rmaDetail.rmaNumber}` : 'RMA Details'}
      >
        {rmaDetail && (
          <div className="space-y-4 text-sm">
            <div className="grid grid-cols-2 gap-3">
              <div>
                <div className="text-slate-500">Status</div>
                <StatusBadge tone={statusTone(rmaDetail.status)}>
                  {rmaDetail.status.replace(/_/g, ' ').toUpperCase()}
                </StatusBadge>
              </div>
              <div>
                <div className="text-slate-500">Original Order</div>
                <div className="font-medium">{rmaDetail.orderNumber ?? '—'}</div>
              </div>
              <div>
                <div className="text-slate-500">Reason</div>
                <div className="font-medium">{rmaDetail.reasonCode?.replace(/_/g, ' ') ?? '—'}</div>
              </div>
              <div>
                <div className="text-slate-500">Tracking</div>
                <div className="font-medium">{rmaDetail.trackingNumber ?? '—'}</div>
              </div>
            </div>
            {rmaDetail.notes && (
              <div>
                <div className="text-slate-500">Notes</div>
                <div className="p-2 bg-slate-50 border border-slate-200 rounded mt-1">{rmaDetail.notes}</div>
              </div>
            )}
            <div>
              <div className="font-semibold mb-2">Return Lines ({rmaDetail.lines?.length ?? 0})</div>
              <div className="space-y-2">
                {rmaDetail.lines?.map((line) => (
                  <div key={line.id} className="p-2 border border-slate-200 rounded flex justify-between">
                    <span>{line.sku ?? line.productId ?? 'Unknown SKU'}</span>
                    <span className="font-medium">
                      Req: {line.expectedBaseQty} · Rcv: {line.receivedBaseQty} · Disp: {line.dispositionedBaseQty}
                    </span>
                  </div>
                ))}
              </div>
            </div>
            {rmaDetail.inspections && rmaDetail.inspections.length > 0 && (
              <div>
                <div className="font-semibold mb-2">Warehouse Inspection & Decisions</div>
                <div className="space-y-2">
                  {rmaDetail.inspections.map((insp) => (
                    <div key={insp.id} className="p-2 bg-slate-50 border border-slate-200 rounded">
                      <div className="font-medium">
                        Grade: {insp.grade.replace(/_/g, ' ')} · Action: {insp.dispositionAction?.replace(/_/g, ' ') ?? 'Pending'}
                      </div>
                      <div className="text-xs text-slate-500">
                        Status: {insp.status.replace(/_/g, ' ').toUpperCase()}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {rmaReverse && (
              <div className="border-t border-slate-200 pt-3 space-y-2">
                <div className="flex items-center justify-between">
                  <div className="font-semibold">
                    Return Pickup &amp; Tracking ({rmaReverse.reverseShipmentNumber})
                  </div>
                  {(rmaReverse.labelFormat === 'svg' || rmaReverse.labelUrl) && (
                    <Button
                      size="sm"
                      variant="secondary"
                      onClick={async () => {
                        try {
                          const lbl = await getPortalReturnReverseLabel(
                            rmaReverse.rmaId,
                            effectiveClientId,
                          );
                          if (lbl.format === 'svg') {
                            const blob = new Blob([lbl.payload], {
                              type: 'image/svg+xml;charset=utf-8',
                            });
                            const url = URL.createObjectURL(blob);
                            const a = document.createElement('a');
                            a.href = url;
                            a.download = `return-label-${lbl.awb ?? rmaReverse.reverseShipmentNumber}.svg`;
                            a.click();
                            URL.revokeObjectURL(url);
                          } else {
                            window.open(lbl.payload, '_blank', 'noreferrer');
                          }
                        } catch {
                          pushToast({
                            title: 'Label Unavailable',
                            description: 'Unable to download return shipping label.',
                            tone: 'danger',
                          });
                        }
                      }}
                    >
                      Download Return Label
                    </Button>
                  )}
                </div>
                <div className="grid grid-cols-2 gap-2 text-xs bg-slate-50 border border-slate-200 rounded p-2">
                  <div>Carrier: {rmaReverse.providerCode.toUpperCase()} • {rmaReverse.serviceCode}</div>
                  <div>AWB: <span className="font-mono">{rmaReverse.awbTrackingNumber ?? '—'}</span></div>
                  <div>Pickup Status: {rmaReverse.pickupStatus.replace(/_/g, ' ')}</div>
                  <div>Warehouse Arrival: {rmaReverse.warehouseArrivalStatus.replace(/_/g, ' ')}</div>
                </div>
                {rmaReverse.events.length > 0 && (
                  <ol className="space-y-1 text-xs border-l-2 border-slate-200 pl-3">
                    {rmaReverse.events.map((ev) => (
                      <li key={ev.id}>
                        <span className="font-medium">{ev.canonicalStatus.replace(/_/g, ' ')}</span>
                        {' — '}
                        <span>{ev.description ?? ev.rawStatus}</span>
                        {' • '}
                        <span className="text-slate-500">
                          {new Date(ev.eventTimestamp).toLocaleString()}
                        </span>
                      </li>
                    ))}
                  </ol>
                )}
              </div>
            )}

            <div className="border-t border-slate-200 pt-3 space-y-3">
              <div className="font-semibold">Return Evidence & Photos ({rmaEvidence.length})</div>
              {rmaEvidence.map((ev) => (
                <div key={ev.id} className="p-2 border border-slate-200 rounded flex justify-between items-center">
                  <div>
                    <a href={ev.fileUrl} target="_blank" rel="noreferrer" className="text-blue-600 hover:underline font-medium">
                      {ev.fileName}
                    </a>
                    {ev.caption && <div className="text-xs text-slate-500">{ev.caption}</div>}
                  </div>
                  <StatusBadge tone="info">{ev.evidenceType.toUpperCase()}</StatusBadge>
                </div>
              ))}
              {canCreateRma && (
                <div className="p-3 bg-slate-50 border border-slate-200 rounded space-y-2">
                  <div className="text-xs font-semibold text-slate-600 uppercase">Attach Photo / Document</div>
                  <Input id="ev-filename" value={evFileName} onChange={(e) => setEvFileName(e.target.value)} placeholder="damage-photo.jpg" />
                  <Input id="ev-fileurl" value={evFileUrl} onChange={(e) => setEvFileUrl(e.target.value)} placeholder="https://..." />
                  <Select
                    id="ev-mimetype"
                    value={evMimeType}
                    options={[
                      { value: 'image/jpeg', label: 'JPEG Image' },
                      { value: 'image/png', label: 'PNG Image' },
                      { value: 'image/webp', label: 'WebP Image' },
                      { value: 'application/pdf', label: 'PDF Document' },
                    ]}
                    onChange={(e) => setEvMimeType(e.target.value as 'image/jpeg' | 'image/png' | 'image/webp' | 'application/pdf')}
                  />
                  <Input id="ev-caption" value={evCaption} onChange={(e) => setEvCaption(e.target.value)} placeholder="Optional caption" />
                  <Button variant="secondary" size="sm" disabled={submitting} onClick={() => void handleAddRmaEvidence()}>
                    Attach Evidence
                  </Button>
                </div>
              )}
            </div>
          </div>
        )}
      </Drawer>

      {/* Create Return (RMA) Drawer */}
      <Drawer open={createRmaOpen} onClose={() => setCreateRmaOpen(false)} title="Create Return Authorization (RMA)">
        <div className="space-y-4">
          <FormField id="portal-rma-order" label="Original Outbound Order (Optional)">
            <Select
              id="portal-rma-order"
              value={rmaOrderId}
              options={[
                { value: '', label: 'Select eligible order (or leave blank)...' },
                ...orders
                  .filter((o) => o.status !== 'draft' && o.status !== 'cancelled')
                  .map((o) => ({
                    value: o.id,
                    label: `${o.orderNumber} (${o.orderReference}) — ${o.warehouseCode}`,
                  })),
              ]}
              onChange={(e) => void handleSelectRmaOrder(e.target.value)}
            />
          </FormField>

          <FormField id="portal-rma-wh" label="Return Warehouse" required>
            <Select
              id="portal-rma-wh"
              value={rmaWarehouseId}
              options={[
                { value: '', label: 'Select warehouse...' },
                ...(account?.allocatedWarehouses.map((w) => ({
                  value: w.warehouseId,
                  label: `${w.warehouseName} (${w.warehouseCode})`,
                })) ?? []),
              ]}
              onChange={(e) => setRmaWarehouseId(e.target.value)}
            />
          </FormField>

          <FormField id="portal-rma-sku" label="Product SKU" required>
            <Select
              id="portal-rma-sku"
              value={rmaProductId}
              options={
                rmaSelectedOrderDetail
                  ? rmaSelectedOrderDetail.lines.map((l) => ({
                      value: l.productId,
                      label: `${l.skuCode ?? l.productId} — Ordered: ${l.orderedBaseQty}`,
                    }))
                  : [
                      { value: '', label: 'Select SKU...' },
                      ...products.map((p) => ({
                        value: p.id,
                        label: `${p.skuCode} — ${p.name} (${p.baseUom})`,
                      })),
                    ]
              }
              onChange={(e) => setRmaProductId(e.target.value)}
            />
          </FormField>

          <FormField id="portal-rma-qty" label="Return Quantity" required>
            <Input
              id="portal-rma-qty"
              type="number"
              min="1"
              value={rmaQty}
              onChange={(e) => setRmaQty(e.target.value)}
            />
          </FormField>

          <FormField id="portal-rma-reason" label="Return Reason" required>
            <Select
              id="portal-rma-reason"
              value={rmaReason}
              options={[
                { value: 'damaged_in_transit', label: 'Damaged in Transit' },
                { value: 'wrong_item_sent', label: 'Wrong Item Sent' },
                { value: 'defective_product', label: 'Defective Product' },
                { value: 'customer_changed_mind', label: 'Customer Changed Mind' },
                { value: 'expired_near_expiry', label: 'Expired / Near Expiry' },
                { value: 'quality_issue', label: 'Quality Issue' },
                { value: 'other', label: 'Other' },
              ]}
              onChange={(e) => setRmaReason(e.target.value as PortalReturnReason)}
            />
          </FormField>

          <FormField id="portal-rma-carrier" label="Return Carrier (Optional)">
            <Input id="portal-rma-carrier" value={rmaCarrier} onChange={(e) => setRmaCarrier(e.target.value)} placeholder="BlueDart / FedEx" />
          </FormField>

          <FormField id="portal-rma-tracking" label="Tracking Number (Optional)">
            <Input id="portal-rma-tracking" value={rmaTracking} onChange={(e) => setRmaTracking(e.target.value)} placeholder="TRK-123456" />
          </FormField>

          <FormField id="portal-rma-notes" label="Return Description / Notes">
            <Input id="portal-rma-notes" value={rmaNotes} onChange={(e) => setRmaNotes(e.target.value)} placeholder="Describe issue or return details" />
          </FormField>

          <div className="flex justify-end gap-2 pt-4">
            <Button variant="secondary" onClick={() => setCreateRmaOpen(false)}>
              Cancel
            </Button>
            <Button variant="primary" disabled={submitting} onClick={() => void handleCreateReturn()}>
              {submitting ? 'Submitting...' : 'Submit Return Request'}
            </Button>
          </div>
        </div>
      </Drawer>

      {/* Billing Statement Detail Drawer */}
      <Drawer
        open={billingDetailOpen}
        onClose={() => setBillingDetailOpen(false)}
        title={billingDetail ? `Billing Statement ${billingDetail.statement.statementNumber}` : 'Statement Details'}
      >
        {billingDetail && (
          <div className="space-y-4 text-sm">
            <div className="flex items-center justify-between">
              <StatusBadge tone={statusTone(billingDetail.statement.status)}>
                {billingDetail.statement.status.toUpperCase()}
              </StatusBadge>
              <Button
                variant="primary"
                size="sm"
                disabled={downloadingPdfId === billingDetail.statement.id}
                onClick={() =>
                  void handleDownloadPdf(
                    billingDetail.statement.id,
                    billingDetail.statement.statementNumber,
                  )
                }
              >
                <Download className="w-3.5 h-3.5 mr-1" />
                {downloadingPdfId === billingDetail.statement.id ? 'Generating...' : 'Download PDF'}
              </Button>
            </div>

            <div className="grid grid-cols-2 gap-3 p-3 bg-slate-50 border border-slate-200 rounded">
              <div>
                <div className="text-slate-500">Client</div>
                <div className="font-semibold">{billingDetail.client.legalName}</div>
              </div>
              <div>
                <div className="text-slate-500">Facility</div>
                <div className="font-semibold">{billingDetail.warehouse.name} ({billingDetail.warehouse.code})</div>
              </div>
              <div>
                <div className="text-slate-500">Billing Period</div>
                <div>{billingDetail.statement.periodStartUtc.slice(0, 10)} → {billingDetail.statement.periodEndUtc.slice(0, 10)}</div>
              </div>
              <div>
                <div className="text-slate-500">Finalized</div>
                <div>{formatDate(billingDetail.statement.finalizedAt)}</div>
              </div>
            </div>

            <div>
              <div className="font-semibold mb-2">Charge Line Items ({billingDetail.statement.lines?.length ?? 0})</div>
              <div className="space-y-2">
                {billingDetail.statement.lines?.map((line) => (
                  <div key={line.id} className="p-2 border border-slate-200 rounded flex justify-between">
                    <div>
                      <div className="font-medium">{line.activityType ?? line.lineType}</div>
                      <div className="text-xs text-slate-500">
                        {line.chargeCategory} · {line.quantity} {line.billingUnit} × {line.rateAmount.toFixed(4)}
                      </div>
                    </div>
                    <div className="font-semibold">
                      {billingDetail.statement.currency} {line.roundedAmount.toFixed(2)}
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {billingDetail.statement.adjustments && billingDetail.statement.adjustments.length > 0 && (
              <div>
                <div className="font-semibold mb-2">Approved Adjustments & Credits</div>
                <div className="space-y-2">
                  {billingDetail.statement.adjustments.map((adj) => (
                    <div key={adj.id} className="p-2 bg-slate-50 border border-slate-200 rounded flex justify-between">
                      <span>{adj.adjustmentNumber} ({adj.adjustmentType}) — {adj.reason}</span>
                      <span className="font-medium">
                        {adj.adjustmentType === 'credit' ? '-' : '+'}{billingDetail.statement.currency} {adj.amount.toFixed(2)}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            <div className="border-t border-slate-200 pt-3 space-y-1">
              <div className="flex justify-between">
                <span className="text-slate-500">Charges Subtotal</span>
                <span>{billingDetail.statement.currency} {billingDetail.statement.chargesSubtotal.toFixed(2)}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">Minimum Billing Top-up</span>
                <span>{billingDetail.statement.currency} {billingDetail.statement.minimumBillingTopup.toFixed(2)}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">Tax</span>
                <span>{billingDetail.statement.currency} {billingDetail.statement.taxAmount.toFixed(2)}</span>
              </div>
              <div className="flex justify-between text-base font-bold pt-1 border-t border-slate-200">
                <span>Total Payable</span>
                <span>{billingDetail.statement.currency} {billingDetail.statement.statementTotal.toFixed(2)}</span>
              </div>
            </div>
          </div>
        )}
      </Drawer>

      {/* Create Integration Drawer */}
      <Drawer open={createIntOpen} onClose={() => setCreateIntOpen(false)} title="Create API Key / Webhook Integration">
        <div className="space-y-4">
          <FormField id="int-wh" label="Warehouse" required>
            <Select
              id="int-wh"
              value={intWarehouseId}
              options={[
                { value: '', label: 'Select warehouse...' },
                ...(account?.allocatedWarehouses.map((w) => ({
                  value: w.warehouseId,
                  label: `${w.warehouseName} (${w.warehouseCode})`,
                })) ?? []),
              ]}
              onChange={(e) => setIntWarehouseId(e.target.value)}
            />
          </FormField>
          <FormField id="int-name" label="Integration Name" required>
            <Input id="int-name" value={intName} onChange={(e) => setIntName(e.target.value)} placeholder="Shopify / ERP Webhook" />
          </FormField>
          <FormField id="int-type" label="Connector Type">
            <Select
              id="int-type"
              value={intType}
              options={[
                { value: 'outbound_webhook', label: 'Outbound Webhook' },
                { value: 'inbound_webhook', label: 'Inbound API / Webhook' },
                { value: 'bidirectional', label: 'Bidirectional' },
              ]}
              onChange={(e) => setIntType(e.target.value as 'inbound_webhook' | 'outbound_webhook' | 'bidirectional')}
            />
          </FormField>
          <FormField id="int-auth" label="Authentication Mode">
            <Select
              id="int-auth"
              value={intAuthMode}
              options={[
                { value: 'hmac_and_api_key', label: 'HMAC SHA-256 + API Key' },
                { value: 'api_key', label: 'API Key Only' },
                { value: 'hmac_sha256', label: 'HMAC SHA-256 Signing Secret' },
              ]}
              onChange={(e) => setIntAuthMode(e.target.value as 'hmac_sha256' | 'api_key' | 'hmac_and_api_key')}
            />
          </FormField>
          {intType !== 'inbound_webhook' && (
            <FormField id="int-url" label="Webhook Endpoint URL" required>
              <Input id="int-url" value={intEndpointUrl} onChange={(e) => setIntEndpointUrl(e.target.value)} placeholder="https://api.yourstore.com/webhooks/wms" />
            </FormField>
          )}
          <div className="flex justify-end gap-2 pt-4">
            <Button variant="secondary" onClick={() => setCreateIntOpen(false)}>Cancel</Button>
            <Button variant="primary" disabled={submitting} onClick={() => void handleCreateIntegration()}>
              {submitting ? 'Creating...' : 'Create Integration'}
            </Button>
          </div>
        </div>
      </Drawer>
    </AppShell>
  );
}
