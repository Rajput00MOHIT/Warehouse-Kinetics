import { randomBytes, randomUUID } from 'node:crypto';
import {
  PORTAL_ADMIN_ROLES,
  type CreatePortalMembershipInput,
  type PortalAccount,
  type PortalAddRmaEvidenceInput,
  type PortalBillingStatement,
  type PortalContractSummary,
  type PortalCreateAsnInput,
  type PortalCreateIntegrationInput,
  type PortalCreateOrderInput,
  type PortalCreateReturnInput,
  type PortalDamageItem,
  type PortalDashboardSummary,
  type PortalDocumentItem,
  type PortalInventoryItem,
  type PortalInventoryQuery,
  type PortalMembership,
  type PortalMovementItem,
  type PortalNotification,
  type PortalOrderQuery,
  type PortalOrderSummary,
  type PortalProductItem,
  type PortalReceivingItem,
  type PortalReportQuery,
  type PortalReportSummary,
  type PortalReturnItem,
  type PortalRmaEvidence,
  type PortalRotateIntegrationInput,
  type PortalShipmentItem,
  type PortalUpdateIntegrationInput,
  type UpdatePortalMembershipInput,
} from '@ops/contracts';
import type { AppConfig } from '../../config/env.js';
import { withTransaction, type DbPool } from '../../db/connection.js';
import type { RequestPrincipal } from '../../middleware/auth.js';
import { AppError } from '../../utils/errors.js';
import { AuthRepository } from '../auth/auth.repository.js';
import { hashPassword } from '../auth/password.js';
import type { AuditActorContext } from '../wh01/wh01.service.js';
import { Wh04Service } from '../wh04/wh04.service.js';
import { Wh08Service } from '../wh08/wh08.service.js';
import { Wh12Service } from '../wh12/wh12.service.js';
import { Wh13Service } from '../wh13/wh13.service.js';
import { Wh15Service } from '../wh15/wh15.service.js';
import { generateBillingStatementPdf } from './portal.pdf.js';
import { PortalRepository } from './portal.repository.js';

export class PortalService {
  private readonly repo = new PortalRepository();
  private readonly authRepo = new AuthRepository();
  private readonly wh04Service: Wh04Service;
  private readonly wh08Service: Wh08Service;
  private readonly wh12Service: Wh12Service | null;
  private readonly wh13Service: Wh13Service | null;
  private readonly wh15Service: Wh15Service | null;

  constructor(
    private readonly pool: DbPool | null,
    config?: Pick<AppConfig, 'NODE_ENV' | 'INTEGRATION_SECRET_KEY'>,
  ) {
    this.wh04Service = new Wh04Service(pool);
    this.wh08Service = new Wh08Service(pool);
    this.wh12Service = pool ? new Wh12Service(pool) : null;
    this.wh13Service = pool ? new Wh13Service(pool) : null;
    this.wh15Service = pool
      ? new Wh15Service(pool, {
          NODE_ENV: config?.NODE_ENV ?? 'development',
          INTEGRATION_SECRET_KEY:
            config?.INTEGRATION_SECRET_KEY ??
            process.env.INTEGRATION_SECRET_KEY ??
            '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef',
        })
      : null;
  }

  private requirePool(): DbPool {
    if (!this.pool) {
      throw new AppError({
        statusCode: 503,
        code: 'SERVICE_UNAVAILABLE',
        message: 'Database is not configured.',
      });
    }
    return this.pool;
  }

  private isPortalAdmin(principal: RequestPrincipal): boolean {
    return principal.roles.some((r) => PORTAL_ADMIN_ROLES.includes(r));
  }

  /**
   * Resolves the authorized client IDs for the authenticated principal.
   * Never trusts a client-supplied clientId without verifying server-side membership.
   */
  public async resolveAuthorizedClientIds(
    principal: RequestPrincipal,
    requestedClientId?: string,
  ): Promise<{ clientIds: string[]; singleClientId: string | null }> {
    const pool = this.requirePool();
    const isAdmin = this.isPortalAdmin(principal);

    if (!isAdmin) {
      const memberClientIds =
        principal.clientIds && principal.clientIds.length > 0
          ? principal.clientIds
          : await this.authRepo.listUserClientIds(pool, principal.userId);

      if (memberClientIds.length === 0) {
        throw new AppError({
          statusCode: 403,
          code: 'PERMISSION_DENIED',
          message: 'No active client organization is assigned to this portal account.',
        });
      }

      if (requestedClientId) {
        if (!memberClientIds.includes(requestedClientId)) {
          throw new AppError({
            statusCode: 403,
            code: 'PERMISSION_DENIED',
            message: 'Cross-client access is not permitted.',
          });
        }
        return { clientIds: [requestedClientId], singleClientId: requestedClientId };
      }

      return {
        clientIds: memberClientIds,
        singleClientId: memberClientIds.length === 1 ? (memberClientIds[0] ?? null) : null,
      };
    }

    // Internal portal admin
    if (!principal.hasGlobalWarehouseAccess) {
      if (principal.warehouseIds.length === 0) {
        if (requestedClientId) {
          throw new AppError({
            statusCode: 403,
            code: 'PERMISSION_DENIED',
            message: 'Client is not allocated to any warehouse in your scope.',
          });
        }
        return { clientIds: [], singleClientId: null };
      }

      if (requestedClientId) {
        const allocCheck = await pool.query<{ client_id: string }>(
          `SELECT client_id
           FROM client_warehouse_allocations
           WHERE client_id = $1 AND warehouse_id = ANY($2::uuid[]) AND is_active = true
           LIMIT 1`,
          [requestedClientId, principal.warehouseIds],
        );
        if (allocCheck.rows.length === 0) {
          throw new AppError({
            statusCode: 403,
            code: 'PERMISSION_DENIED',
            message: 'Client is not allocated to any warehouse in your scope.',
          });
        }
        return { clientIds: [requestedClientId], singleClientId: requestedClientId };
      }

      const scopedClientsRes = await pool.query<{ client_id: string }>(
        `SELECT DISTINCT client_id
         FROM client_warehouse_allocations
         WHERE warehouse_id = ANY($1::uuid[]) AND is_active = true`,
        [principal.warehouseIds],
      );
      const scopedClientIds = scopedClientsRes.rows.map((r) => r.client_id);
      return {
        clientIds: scopedClientIds,
        singleClientId: scopedClientIds.length === 1 ? (scopedClientIds[0] ?? null) : null,
      };
    }

    if (requestedClientId) {
      return { clientIds: [requestedClientId], singleClientId: requestedClientId };
    }

    const allClientIds = await this.repo.listAllActiveClientIds(pool);
    return {
      clientIds: allClientIds,
      singleClientId: allClientIds.length === 1 ? (allClientIds[0] ?? null) : null,
    };
  }

  public async getAccount(principal: RequestPrincipal, requestedClientId?: string): Promise<PortalAccount> {
    const pool = this.requirePool();
    const { clientIds } = await this.resolveAuthorizedClientIds(principal, requestedClientId);

    const [clients, allocatedWarehouses, notifRes] = await Promise.all([
      this.repo.listClientOrgsByIds(pool, clientIds, principal.userId),
      this.repo.listAllocatedWarehouses(pool, clientIds),
      this.repo.listNotifications(pool, clientIds, principal.userId, {
        unreadOnly: true,
        page: 1,
        pageSize: 1,
      }),
    ]);

    return {
      user: {
        id: principal.userId,
        email: principal.email ?? '',
        fullName: principal.fullName ?? '',
        roles: principal.roles,
      },
      clients,
      allocatedWarehouses,
      unreadNotificationsCount: notifRes.totalItems,
    };
  }

  public async getDashboard(
    principal: RequestPrincipal,
    requestedClientId?: string,
  ): Promise<PortalDashboardSummary> {
    const pool = this.requirePool();
    const { clientIds, singleClientId } = await this.resolveAuthorizedClientIds(
      principal,
      requestedClientId,
    );
    return this.repo.getDashboardSummary(pool, clientIds, singleClientId, principal.userId);
  }

  public async listInventory(
    principal: RequestPrincipal,
    query: PortalInventoryQuery,
  ): Promise<{ items: PortalInventoryItem[]; totalItems: number }> {
    const pool = this.requirePool();
    const { clientIds } = await this.resolveAuthorizedClientIds(principal, query.clientId);
    return this.repo.listInventory(pool, clientIds, {
      ...(query.warehouseId ? { warehouseId: query.warehouseId } : {}),
      ...(query.stockState ? { stockState: query.stockState } : {}),
      ...(query.search ? { search: query.search } : {}),
      page: query.page,
      pageSize: query.pageSize,
    });
  }

  public async listProducts(
    principal: RequestPrincipal,
    query: { clientId?: string | undefined; search?: string | undefined; page: number; pageSize: number },
  ): Promise<{ items: PortalProductItem[]; totalItems: number }> {
    const pool = this.requirePool();
    const { clientIds } = await this.resolveAuthorizedClientIds(principal, query.clientId);
    return this.repo.listProducts(pool, clientIds, {
      ...(query.search ? { search: query.search } : {}),
      page: query.page,
      pageSize: query.pageSize,
    });
  }

  public async listOrders(
    principal: RequestPrincipal,
    query: PortalOrderQuery,
  ): Promise<{ items: PortalOrderSummary[]; totalItems: number }> {
    const pool = this.requirePool();
    const { clientIds } = await this.resolveAuthorizedClientIds(principal, query.clientId);
    return this.repo.listOrders(pool, clientIds, {
      ...(query.warehouseId ? { warehouseId: query.warehouseId } : {}),
      ...(query.status ? { status: query.status } : {}),
      ...(query.search ? { search: query.search } : {}),
      page: query.page,
      pageSize: query.pageSize,
    });
  }

  public async getOrderDetail(
    principal: RequestPrincipal,
    orderId: string,
    requestedClientId?: string,
  ) {
    const { clientIds } = await this.resolveAuthorizedClientIds(principal, requestedClientId);
    const adminPrincipal: RequestPrincipal = {
      ...principal,
      roles: ['warehouse_manager'],
      hasGlobalWarehouseAccess: true,
    };
    const detail = await this.wh08Service.getOrder(orderId, adminPrincipal);
    if (!clientIds.includes(detail.order.clientId)) {
      throw new AppError({
        statusCode: 403,
        code: 'PERMISSION_DENIED',
        message: 'Cross-client order access is not permitted.',
      });
    }
    return detail;
  }

  public async createOrder(
    principal: RequestPrincipal,
    input: PortalCreateOrderInput,
    actor: AuditActorContext,
  ) {
    const pool = this.requirePool();
    const { clientIds } = await this.resolveAuthorizedClientIds(principal, input.clientId);
    const targetClientId = input.clientId ?? clientIds[0];
    if (!targetClientId) {
      throw new AppError({
        statusCode: 400,
        code: 'VALIDATION_ERROR',
        message: 'A client organization is required to submit an order.',
      });
    }
    if (!this.isPortalAdmin(principal)) {
      const role = await this.repo.getUserClientRole(pool, principal.userId, targetClientId);
      if (role === 'viewer') {
        throw new AppError({
          statusCode: 403,
          code: 'PERMISSION_DENIED',
          message: 'Read-only client portal viewers cannot submit outbound orders.',
        });
      }
    }

    const allocated = await this.repo.hasClientWarehouseAllocation(
      pool,
      targetClientId,
      input.warehouseId,
    );
    if (!allocated) {
      throw new AppError({
        statusCode: 403,
        code: 'PERMISSION_DENIED',
        message: 'Selected warehouse is not allocated to this client organization.',
      });
    }

    const scopedPrincipal: RequestPrincipal = {
      ...principal,
      roles: ['warehouse_manager'],
      hasGlobalWarehouseAccess: true,
    };

    const result = await this.wh08Service.createOrder(
      {
        clientId: targetClientId,
        warehouseId: input.warehouseId,
        orderReference: input.orderReference,
        priority: input.priority ?? 'normal',
        allowPartialAllocation: input.allowPartialAllocation ?? false,
        shippingNotes: input.shippingNotes ?? null,
        lines: input.lines.map((l) => ({
          productId: l.productId,
          orderedQty: l.orderedQty,
          ...(l.orderedUomCode ? { orderedUomCode: l.orderedUomCode } : {}),
          ...(l.requestedBatchNumber !== undefined
            ? { requestedBatchNumber: l.requestedBatchNumber }
            : {}),
          ...(l.requestedSerialNumber !== undefined
            ? { requestedSerialNumber: l.requestedSerialNumber }
            : {}),
        })),
        ...(input.idempotencyKey ? { idempotencyKey: input.idempotencyKey } : {}),
      },
      scopedPrincipal,
      actor,
    );

    if (!result.order.idempotentReplay) {
      await this.repo.insertNotification(pool, {
        clientId: targetClientId,
        category: 'order',
        severity: 'info',
        title: `Order ${result.order.orderNumber} Submitted`,
        message: `Your outbound order (${result.order.orderReference}) with ${result.lines.length} line(s) was submitted via the Client Portal.`,
        entityType: 'outbound_order',
        entityId: result.order.id,
      });
    }

    return result;
  }

  public async listReceiving(
    principal: RequestPrincipal,
    query: PortalOrderQuery,
  ): Promise<{ items: PortalReceivingItem[]; totalItems: number }> {
    const pool = this.requirePool();
    const { clientIds } = await this.resolveAuthorizedClientIds(principal, query.clientId);
    return this.repo.listReceiving(pool, clientIds, {
      ...(query.warehouseId ? { warehouseId: query.warehouseId } : {}),
      ...(query.status ? { status: query.status } : {}),
      ...(query.search ? { search: query.search } : {}),
      page: query.page,
      pageSize: query.pageSize,
    });
  }

  public async getReceivingDetail(
    principal: RequestPrincipal,
    inboundId: string,
    requestedClientId?: string,
  ) {
    const { clientIds } = await this.resolveAuthorizedClientIds(principal, requestedClientId);
    const scopedPrincipal: RequestPrincipal = {
      ...principal,
      roles: ['warehouse_manager'],
      hasGlobalWarehouseAccess: true,
    };
    const detail = await this.wh04Service.getInboundOrderDetail(inboundId, scopedPrincipal);
    if (!clientIds.includes(detail.clientId)) {
      throw new AppError({
        statusCode: 403,
        code: 'PERMISSION_DENIED',
        message: 'Cross-client receiving access is not permitted.',
      });
    }
    return detail;
  }

  public async createAsn(
    principal: RequestPrincipal,
    input: PortalCreateAsnInput,
    actor: AuditActorContext,
  ) {
    const pool = this.requirePool();
    const { clientIds } = await this.resolveAuthorizedClientIds(principal, input.clientId);
    const targetClientId = input.clientId ?? clientIds[0];
    if (!targetClientId) {
      throw new AppError({
        statusCode: 400,
        code: 'VALIDATION_ERROR',
        message: 'A client organization is required to submit an ASN.',
      });
    }

    if (!this.isPortalAdmin(principal)) {
      const clientRole = await this.repo.getUserClientRole(pool, principal.userId, targetClientId);
      if (clientRole === 'viewer') {
        throw new AppError({
          statusCode: 403,
          code: 'PERMISSION_DENIED',
          message: 'Read-only client portal viewers cannot submit inbound ASNs.',
        });
      }
    }

    const allocated = await this.repo.hasClientWarehouseAllocation(
      pool,
      targetClientId,
      input.warehouseId,
    );
    if (!allocated) {
      throw new AppError({
        statusCode: 403,
        code: 'PERMISSION_DENIED',
        message: 'Selected warehouse is not allocated to this client organization.',
      });
    }

    // Resolve default base_uom for any line missing expectedUomCode
    const resolvedLines = await Promise.all(
      input.lines.map(async (l) => {
        if (l.expectedUomCode) {
          return {
            productId: l.productId,
            expectedUomCode: l.expectedUomCode,
            expectedQty: l.expectedQty,
          };
        }
        const prodRes = await pool.query<{ base_uom: 'unit' | 'kg' | 'litre' }>(
          `SELECT base_uom FROM products WHERE id = $1 AND client_id = $2`,
          [l.productId, targetClientId],
        );
        const baseUom = prodRes.rows[0]?.base_uom ?? 'unit';
        return {
          productId: l.productId,
          expectedUomCode: baseUom,
          expectedQty: l.expectedQty,
        };
      }),
    );

    const scopedPrincipal: RequestPrincipal = {
      ...principal,
      roles: ['warehouse_manager'],
      hasGlobalWarehouseAccess: true,
    };

    const created = await this.wh04Service.createInboundOrder(
      {
        clientId: targetClientId,
        warehouseId: input.warehouseId,
        referenceType: input.referenceType,
        referenceNumber: input.referenceNumber,
        supplierName: input.supplierName ?? null,
        expectedArrivalAt: input.expectedArrivalAt ?? null,
        notes: input.notes ?? null,
        lines: resolvedLines,
      },
      scopedPrincipal,
      actor,
    );

    if (input.submitAsExpected) {
      await this.wh04Service.releaseInboundOrder(created.id, created.version, scopedPrincipal, actor);
    }

    const finalDetail = await this.wh04Service.getInboundOrderDetail(created.id, scopedPrincipal);

    await this.repo.insertNotification(pool, {
      clientId: targetClientId,
      category: 'receiving',
      severity: 'info',
      title: `ASN ${finalDetail.inboundNumber} Submitted`,
      message: `Inbound ${finalDetail.referenceType} (${finalDetail.referenceNumber}) with ${finalDetail.lines.length} line(s) was submitted via the Client Portal.`,
      entityType: 'inbound_order',
      entityId: finalDetail.id,
    });

    return finalDetail;
  }

  public async listShipments(
    principal: RequestPrincipal,
    query: PortalOrderQuery,
  ): Promise<{ items: PortalShipmentItem[]; totalItems: number }> {
    const pool = this.requirePool();
    const { clientIds } = await this.resolveAuthorizedClientIds(principal, query.clientId);
    return this.repo.listShipments(pool, clientIds, {
      ...(query.warehouseId ? { warehouseId: query.warehouseId } : {}),
      ...(query.status ? { status: query.status } : {}),
      ...(query.search ? { search: query.search } : {}),
      page: query.page,
      pageSize: query.pageSize,
    });
  }

  public async listMovements(
    principal: RequestPrincipal,
    query: { clientId?: string | undefined; warehouseId?: string | undefined; search?: string | undefined; page: number; pageSize: number },
  ): Promise<{ items: PortalMovementItem[]; totalItems: number }> {
    const pool = this.requirePool();
    const { clientIds } = await this.resolveAuthorizedClientIds(principal, query.clientId);
    return this.repo.listMovements(pool, clientIds, {
      ...(query.warehouseId ? { warehouseId: query.warehouseId } : {}),
      ...(query.search ? { search: query.search } : {}),
      page: query.page,
      pageSize: query.pageSize,
    });
  }

  public async listReturns(
    principal: RequestPrincipal,
    query: PortalOrderQuery,
  ): Promise<{ items: PortalReturnItem[]; totalItems: number }> {
    const pool = this.requirePool();
    const { clientIds } = await this.resolveAuthorizedClientIds(principal, query.clientId);
    return this.repo.listReturns(pool, clientIds, {
      ...(query.warehouseId ? { warehouseId: query.warehouseId } : {}),
      ...(query.status ? { status: query.status } : {}),
      ...(query.search ? { search: query.search } : {}),
      page: query.page,
      pageSize: query.pageSize,
    });
  }

  public async getReturnDetail(
    principal: RequestPrincipal,
    rmaId: string,
    requestedClientId?: string,
  ) {
    this.requirePool();
    if (!this.wh12Service) {
      throw new AppError({
        statusCode: 503,
        code: 'SERVICE_UNAVAILABLE',
        message: 'Database is not configured.',
      });
    }
    const { clientIds } = await this.resolveAuthorizedClientIds(principal, requestedClientId);
    const scopedPrincipal: RequestPrincipal = {
      ...principal,
      roles: ['warehouse_manager'],
      hasGlobalWarehouseAccess: true,
    };
    const rma = await this.wh12Service.getRmaById(scopedPrincipal, rmaId);
    if (!clientIds.includes(rma.clientId)) {
      throw new AppError({
        statusCode: 403,
        code: 'PERMISSION_DENIED',
        message: 'Cross-client RMA access is not permitted.',
      });
    }
    return rma;
  }

  public async getReturnReverseShipment(
    principal: RequestPrincipal,
    rmaId: string,
    requestedClientId?: string,
  ) {
    const pool = this.requirePool();
    const rma = await this.getReturnDetail(principal, rmaId, requestedClientId);
    const revRes = await pool.query<{
      id: string;
      reverse_shipment_number: string;
      rma_id: string;
      provider_code: string;
      service_code: string;
      awb_tracking_number: string | null;
      booking_status: string;
      pickup_status: string;
      warehouse_arrival_status: string;
      scheduled_pickup_date: string | Date | null;
      label_format: string | null;
      label_url: string | null;
      booked_at: string | Date;
      last_synced_at: string | Date | null;
    }>(
      `SELECT id, reverse_shipment_number, rma_id, provider_code, service_code,
              awb_tracking_number, booking_status, pickup_status, warehouse_arrival_status,
              scheduled_pickup_date, label_format, label_url, booked_at, last_synced_at
       FROM reverse_shipments
       WHERE rma_id = $1
       ORDER BY created_at DESC
       LIMIT 1`,
      [rma.id],
    );
    const rev = revRes.rows[0];
    if (!rev) return null;

    const evRes = await pool.query<{
      id: string;
      reverse_shipment_id: string;
      rma_id: string;
      warehouse_id: string;
      provider_code: string;
      provider_event_id: string;
      canonical_status: string;
      raw_status: string;
      location_text: string | null;
      description: string | null;
      event_timestamp: string | Date;
      source: string;
      created_at: string | Date;
    }>(
      `SELECT id, reverse_shipment_id, rma_id, warehouse_id, provider_code,
              provider_event_id, canonical_status, raw_status, location_text,
              description, event_timestamp, source, created_at
       FROM reverse_tracking_events
       WHERE reverse_shipment_id = $1
       ORDER BY event_timestamp DESC, created_at DESC`,
      [rev.id],
    );

    const toIso = (v: string | Date | null) =>
      v ? (v instanceof Date ? v.toISOString() : String(v)) : null;

    return {
      id: rev.id,
      reverseShipmentNumber: rev.reverse_shipment_number,
      rmaId: rev.rma_id,
      rmaNumber: rma.rmaNumber,
      providerCode: rev.provider_code,
      serviceCode: rev.service_code,
      awbTrackingNumber: rev.awb_tracking_number,
      bookingStatus: rev.booking_status,
      pickupStatus: rev.pickup_status,
      warehouseArrivalStatus: rev.warehouse_arrival_status,
      scheduledPickupDate: rev.scheduled_pickup_date
        ? (rev.scheduled_pickup_date instanceof Date
            ? rev.scheduled_pickup_date.toISOString().slice(0, 10)
            : String(rev.scheduled_pickup_date).slice(0, 10))
        : null,
      labelFormat: rev.label_format,
      labelUrl: rev.label_url,
      bookedAt: toIso(rev.booked_at)!,
      lastSyncedAt: toIso(rev.last_synced_at),
      events: evRes.rows.map((e) => ({
        id: e.id,
        reverseShipmentId: e.reverse_shipment_id,
        rmaId: e.rma_id,
        warehouseId: e.warehouse_id,
        providerCode: e.provider_code,
        providerEventId: e.provider_event_id,
        canonicalStatus: e.canonical_status,
        rawStatus: e.raw_status,
        locationText: e.location_text,
        description: e.description,
        eventTimestamp: toIso(e.event_timestamp)!,
        source: e.source,
        createdAt: toIso(e.created_at)!,
      })),
    };
  }

  public async getReturnReverseLabel(
    principal: RequestPrincipal,
    rmaId: string,
    requestedClientId?: string,
  ): Promise<{ format: string; payload: string; awb: string | null }> {
    const pool = this.requirePool();
    const rma = await this.getReturnDetail(principal, rmaId, requestedClientId);
    const res = await pool.query<{
      label_format: string | null;
      label_payload: string | null;
      awb_tracking_number: string | null;
    }>(
      `SELECT label_format, label_payload, awb_tracking_number
       FROM reverse_shipments
       WHERE rma_id = $1 AND booking_status IN ('booked', 'label_ready')
       ORDER BY created_at DESC
       LIMIT 1`,
      [rma.id],
    );
    const row = res.rows[0];
    if (!row || !row.label_payload) {
      throw new AppError({
        statusCode: 404,
        code: 'NOT_FOUND',
        message: 'Return shipping label is not available for this RMA.',
      });
    }
    return {
      format: row.label_format ?? 'svg',
      payload: row.label_payload,
      awb: row.awb_tracking_number,
    };
  }

  public async createReturn(
    principal: RequestPrincipal,
    input: PortalCreateReturnInput,
    actor: AuditActorContext,
  ) {
    const pool = this.requirePool();
    if (!this.wh12Service) {
      throw new AppError({
        statusCode: 503,
        code: 'SERVICE_UNAVAILABLE',
        message: 'Database is not configured.',
      });
    }

    const { clientIds } = await this.resolveAuthorizedClientIds(principal, input.clientId);
    const targetClientId = input.clientId ?? clientIds[0];
    if (!targetClientId) {
      throw new AppError({
        statusCode: 400,
        code: 'VALIDATION_ERROR',
        message: 'A client organization is required to create a return request.',
      });
    }

    if (!this.isPortalAdmin(principal)) {
      const clientRole = await this.repo.getUserClientRole(pool, principal.userId, targetClientId);
      if (clientRole === 'viewer') {
        throw new AppError({
          statusCode: 403,
          code: 'PERMISSION_DENIED',
          message: 'Read-only client portal viewers cannot submit return requests.',
        });
      }
    }

    const allocated = await this.repo.hasClientWarehouseAllocation(
      pool,
      targetClientId,
      input.warehouseId,
    );
    if (!allocated) {
      throw new AppError({
        statusCode: 403,
        code: 'PERMISSION_DENIED',
        message: 'Selected warehouse is not allocated to this client organization.',
      });
    }

    // If orderId is provided, validate order ownership, eligible status, and returnable line quantities
    if (input.orderId) {
      const orderRes = await pool.query<{ id: string; status: string; warehouse_id: string }>(
        `SELECT id, status, warehouse_id
         FROM outbound_orders
         WHERE id = $1 AND client_id = $2`,
        [input.orderId, targetClientId],
      );
      const ord = orderRes.rows[0];
      if (!ord) {
        throw new AppError({
          statusCode: 403,
          code: 'PERMISSION_DENIED',
          message: 'Referenced outbound order does not belong to your client organization.',
        });
      }
      if (ord.warehouse_id !== input.warehouseId) {
        throw new AppError({
          statusCode: 400,
          code: 'VALIDATION_ERROR',
          message: 'Referenced outbound order belongs to a different warehouse.',
        });
      }
      if (ord.status === 'draft' || ord.status === 'cancelled') {
        throw new AppError({
          statusCode: 409,
          code: 'CONFLICT',
          message: `Cannot create return against an order in status '${ord.status}'.`,
        });
      }

      const linesRes = await pool.query<{ product_id: string; ordered_base_qty: string }>(
        `SELECT product_id, SUM(ordered_base_qty)::text AS ordered_base_qty
         FROM outbound_order_lines
         WHERE order_id = $1
         GROUP BY product_id`,
        [input.orderId],
      );
      const orderedByProduct = new Map<string, number>();
      for (const row of linesRes.rows) {
        orderedByProduct.set(row.product_id, Number(row.ordered_base_qty));
      }

      const existingRmaRes = await pool.query<{ product_id: string; requested_qty: string }>(
        `SELECT rl.product_id, COALESCE(SUM(rl.expected_base_qty), 0)::text AS requested_qty
         FROM rma_lines rl
         JOIN rma_requests rr ON rr.id = rl.rma_id
         WHERE rr.order_id = $1 AND rr.status <> 'cancelled' AND rl.product_id IS NOT NULL
         GROUP BY rl.product_id`,
        [input.orderId],
      );
      const alreadyRequestedByProduct = new Map<string, number>();
      for (const row of existingRmaRes.rows) {
        alreadyRequestedByProduct.set(row.product_id, Number(row.requested_qty));
      }

      for (const line of input.lines) {
        const orderedQty = orderedByProduct.get(line.productId);
        if (orderedQty === undefined) {
          throw new AppError({
            statusCode: 400,
            code: 'VALIDATION_ERROR',
            message: `Product ${line.productId} is not present on the referenced outbound order.`,
          });
        }
        const alreadyRequested = alreadyRequestedByProduct.get(line.productId) ?? 0;
        const remaining = orderedQty - alreadyRequested;
        if (line.expectedBaseQty > remaining) {
          throw new AppError({
            statusCode: 400,
            code: 'VALIDATION_ERROR',
            message: `Requested return quantity (${line.expectedBaseQty}) exceeds remaining eligible quantity (${remaining}) for product ${line.productId}.`,
          });
        }
        alreadyRequestedByProduct.set(line.productId, alreadyRequested + line.expectedBaseQty);
      }
    }

    const scopedPrincipal: RequestPrincipal = {
      ...principal,
      roles: ['warehouse_manager'],
      hasGlobalWarehouseAccess: true,
    };

    const rma = await this.wh12Service.createRma(
      scopedPrincipal,
      {
        warehouseId: input.warehouseId,
        clientId: targetClientId,
        returnType: input.returnType,
        isUnplanned: false,
        orderId: input.orderId ?? null,
        shipmentId: input.shipmentId ?? null,
        reasonCode: input.reasonCode,
        notes: input.notes ?? null,
        carrierName: input.carrierName ?? null,
        trackingNumber: input.trackingNumber ?? null,
        lines: input.lines.map((l) => ({
          productId: l.productId,
          expectedBaseQty: l.expectedBaseQty,
          ...(l.batchNumber !== undefined ? { batchNumber: l.batchNumber } : {}),
          ...(l.serialNumber !== undefined ? { serialNumber: l.serialNumber } : {}),
        })),
      },
      actor,
    );

    await this.repo.insertNotification(pool, {
      clientId: targetClientId,
      category: 'return',
      severity: 'info',
      title: `RMA ${rma.rmaNumber} Submitted`,
      message: `Return request (${input.reasonCode.replace(/_/g, ' ')}) with ${input.lines.length} line(s) was submitted for warehouse review.`,
      entityType: 'rma_request',
      entityId: rma.id,
    });

    return rma;
  }

  public async listDamageIncidents(
    principal: RequestPrincipal,
    query: PortalOrderQuery,
  ): Promise<{ items: PortalDamageItem[]; totalItems: number }> {
    const pool = this.requirePool();
    const { clientIds } = await this.resolveAuthorizedClientIds(principal, query.clientId);
    return this.repo.listDamageIncidents(pool, clientIds, {
      ...(query.warehouseId ? { warehouseId: query.warehouseId } : {}),
      ...(query.status ? { status: query.status } : {}),
      ...(query.search ? { search: query.search } : {}),
      page: query.page,
      pageSize: query.pageSize,
    });
  }

  public async listBillingStatements(
    principal: RequestPrincipal,
    query: { clientId?: string | undefined; warehouseId?: string | undefined; status?: string | undefined; search?: string | undefined; page: number; pageSize: number },
  ): Promise<{ items: PortalBillingStatement[]; totalItems: number }> {
    const pool = this.requirePool();
    const { clientIds } = await this.resolveAuthorizedClientIds(principal, query.clientId);
    return this.repo.listBillingStatements(pool, clientIds, {
      ...(query.warehouseId ? { warehouseId: query.warehouseId } : {}),
      ...(query.status ? { status: query.status } : {}),
      ...(query.search ? { search: query.search } : {}),
      page: query.page,
      pageSize: query.pageSize,
    });
  }

  public async getBillingStatementDetail(
    principal: RequestPrincipal,
    statementId: string,
    requestedClientId?: string,
  ) {
    const pool = this.requirePool();
    if (!this.wh13Service) {
      throw new AppError({
        statusCode: 503,
        code: 'SERVICE_UNAVAILABLE',
        message: 'Database is not configured.',
      });
    }
    const { clientIds } = await this.resolveAuthorizedClientIds(principal, requestedClientId);
    const scopedPrincipal: RequestPrincipal = {
      ...principal,
      roles: ['finance_manager'],
      hasGlobalWarehouseAccess: true,
    };
    const rawStatement = await this.wh13Service.getStatementById(scopedPrincipal, statementId);
    if (!clientIds.includes(rawStatement.clientId)) {
      throw new AppError({
        statusCode: 403,
        code: 'PERMISSION_DENIED',
        message: 'Cross-client billing statement access is not permitted.',
      });
    }
    if (rawStatement.status !== 'finalized') {
      throw new AppError({
        statusCode: 403,
        code: 'PERMISSION_DENIED',
        message: 'Only finalized billing statements are accessible in the Client Portal.',
      });
    }

    const statement = {
      ...rawStatement,
      adjustments: (rawStatement.adjustments ?? []).filter((a) => a.status === 'approved'),
    };
    const meta = await this.repo.getStatementPartyMetadata(
      pool,
      statement.clientId,
      statement.warehouseId,
      statement.contractId,
    );

    return {
      statement,
      ...meta,
    };
  }

  public async getBillingStatementPdf(
    principal: RequestPrincipal,
    statementId: string,
    requestedClientId?: string,
  ): Promise<{ filename: string; buffer: Buffer }> {
    const ctx = await this.getBillingStatementDetail(principal, statementId, requestedClientId);
    const buffer = generateBillingStatementPdf(ctx);
    return {
      filename: `Statement-${ctx.statement.statementNumber}.pdf`,
      buffer,
    };
  }

  public async listContracts(
    principal: RequestPrincipal,
    requestedClientId?: string,
  ): Promise<PortalContractSummary[]> {
    const pool = this.requirePool();
    const { clientIds } = await this.resolveAuthorizedClientIds(principal, requestedClientId);
    return this.repo.listContracts(pool, clientIds);
  }

  public async getReportSummary(
    principal: RequestPrincipal,
    query: PortalReportQuery,
  ): Promise<PortalReportSummary> {
    const pool = this.requirePool();
    const { clientIds, singleClientId } = await this.resolveAuthorizedClientIds(
      principal,
      query.clientId,
    );
    const today = new Date().toISOString().slice(0, 10);
    const thirtyDaysAgo = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
    const fromDate = query.fromDate ?? thirtyDaysAgo;
    const toDate = query.toDate ?? today;

    return this.repo.getReportSummary(pool, clientIds, singleClientId, fromDate, toDate);
  }

  public async listDocuments(
    principal: RequestPrincipal,
    query: { clientId?: string | undefined; search?: string | undefined; page: number; pageSize: number },
  ): Promise<{ items: PortalDocumentItem[]; totalItems: number }> {
    const pool = this.requirePool();
    const { clientIds } = await this.resolveAuthorizedClientIds(principal, query.clientId);
    return this.repo.listDocuments(pool, clientIds, {
      ...(query.search ? { search: query.search } : {}),
      page: query.page,
      pageSize: query.pageSize,
    });
  }

  public async listRmaEvidence(
    principal: RequestPrincipal,
    rmaId: string,
    requestedClientId?: string,
  ): Promise<PortalRmaEvidence[]> {
    const pool = this.requirePool();
    const { clientIds } = await this.resolveAuthorizedClientIds(principal, requestedClientId);
    await this.getReturnDetail(principal, rmaId, requestedClientId);
    return this.repo.listRmaEvidence(pool, rmaId, clientIds);
  }

  public async addRmaEvidence(
    principal: RequestPrincipal,
    rmaId: string,
    input: PortalAddRmaEvidenceInput,
    actor: AuditActorContext,
  ): Promise<PortalRmaEvidence> {
    const pool = this.requirePool();
    const rma = await this.getReturnDetail(principal, rmaId, input.clientId);

    if (!this.isPortalAdmin(principal)) {
      const clientRole = await this.repo.getUserClientRole(pool, principal.userId, rma.clientId);
      if (clientRole === 'viewer') {
        throw new AppError({
          statusCode: 403,
          code: 'PERMISSION_DENIED',
          message: 'Read-only client portal viewers cannot upload return evidence.',
        });
      }
    }

    const created = await this.repo.insertRmaEvidence(pool, {
      rmaId: rma.id,
      clientId: rma.clientId,
      evidenceType: input.evidenceType,
      fileName: input.fileName,
      fileUrl: input.fileUrl,
      mimeType: input.mimeType,
      fileSizeBytes: input.fileSizeBytes,
      caption: input.caption ?? null,
      uploadedBy: principal.userId,
    });

    await pool.query(
      `INSERT INTO audit_logs (id, entity_type, entity_id, warehouse_id, action, actor_id, actor_role, request_id, new_value)
       VALUES ($1, 'rma_evidence', $2, $3, 'portal_rma_evidence_added', $4, $5, $6, $7::jsonb)`,
      [
        randomUUID(),
        created.id,
        rma.warehouseId,
        actor.actorId,
        actor.actorRole,
        actor.requestId,
        JSON.stringify(created),
      ],
    );

    return created;
  }

  public async listNotifications(
    principal: RequestPrincipal,
    query: { clientId?: string | undefined; category?: string | undefined; unreadOnly?: boolean | undefined; page: number; pageSize: number },
  ): Promise<{ items: PortalNotification[]; totalItems: number }> {
    const pool = this.requirePool();
    const { clientIds } = await this.resolveAuthorizedClientIds(principal, query.clientId);
    return this.repo.listNotifications(pool, clientIds, principal.userId, {
      ...(query.category ? { category: query.category } : {}),
      ...(query.unreadOnly !== undefined ? { unreadOnly: query.unreadOnly } : {}),
      page: query.page,
      pageSize: query.pageSize,
    });
  }

  public async markNotificationRead(
    principal: RequestPrincipal,
    notificationId: string,
    requestedClientId?: string,
  ): Promise<void> {
    const pool = this.requirePool();
    const { clientIds } = await this.resolveAuthorizedClientIds(principal, requestedClientId);
    const updated = await this.repo.markNotificationRead(
      pool,
      notificationId,
      clientIds,
      principal.userId,
    );
    if (!updated) {
      throw new AppError({
        statusCode: 404,
        code: 'NOT_FOUND',
        message: 'Notification not found for your authorized client scope.',
      });
    }
  }

  public async markAllNotificationsRead(
    principal: RequestPrincipal,
    requestedClientId?: string,
  ): Promise<{ markedCount: number }> {
    const pool = this.requirePool();
    const { clientIds } = await this.resolveAuthorizedClientIds(principal, requestedClientId);
    const markedCount = await this.repo.markAllNotificationsRead(pool, clientIds, principal.userId);
    return { markedCount };
  }

  // --- Client-Scoped WH-15 Integrations (API Keys & Webhooks) ---
  public async listIntegrations(
    principal: RequestPrincipal,
    query: { clientId?: string | undefined; warehouseId?: string | undefined; page: number; pageSize: number },
  ) {
    this.requirePool();
    if (!this.wh15Service) {
      throw new AppError({ statusCode: 503, code: 'SERVICE_UNAVAILABLE', message: 'Database is not configured.' });
    }
    const { clientIds } = await this.resolveAuthorizedClientIds(principal, query.clientId);
    const scopedPrincipal: RequestPrincipal = {
      ...principal,
      roles: ['warehouse_admin'],
      hasGlobalWarehouseAccess: true,
    };
    const res = await this.wh15Service.listConnectors(scopedPrincipal, {
      ...(query.warehouseId ? { warehouseId: query.warehouseId } : {}),
      clientIds,
      page: query.page,
      pageSize: query.pageSize,
      sortDir: 'desc',
    });
    return { items: res.items, totalItems: res.total };
  }

  public async createIntegration(
    principal: RequestPrincipal,
    input: PortalCreateIntegrationInput,
    actor: AuditActorContext,
  ) {
    const pool = this.requirePool();
    if (!this.wh15Service) {
      throw new AppError({ statusCode: 503, code: 'SERVICE_UNAVAILABLE', message: 'Database is not configured.' });
    }
    const { clientIds } = await this.resolveAuthorizedClientIds(principal, input.clientId);
    const targetClientId = input.clientId ?? clientIds[0];
    if (!targetClientId) {
      throw new AppError({ statusCode: 400, code: 'VALIDATION_ERROR', message: 'Client organization is required.' });
    }
    if (!this.isPortalAdmin(principal)) {
      const role = await this.repo.getUserClientRole(pool, principal.userId, targetClientId);
      if (role === 'viewer') {
        throw new AppError({
          statusCode: 403,
          code: 'PERMISSION_DENIED',
          message: 'Read-only client portal viewers cannot create API integrations.',
        });
      }
    }

    const allocated = await this.repo.hasClientWarehouseAllocation(pool, targetClientId, input.warehouseId);
    if (!allocated) {
      throw new AppError({
        statusCode: 403,
        code: 'PERMISSION_DENIED',
        message: 'Selected warehouse is not allocated to this client organization.',
      });
    }

    const needsApiKey = input.authMode === 'api_key' || input.authMode === 'hmac_and_api_key';
    const needsSigningSecret = input.authMode === 'hmac_sha256' || input.authMode === 'hmac_and_api_key';

    const generatedApiKey = needsApiKey ? `cli_${randomBytes(20).toString('hex')}` : undefined;
    const generatedSigningSecret = needsSigningSecret ? `whsec_${randomBytes(24).toString('hex')}` : undefined;
    const connectorCode = `PRT-${randomBytes(4).toString('hex').toUpperCase()}`;

    const scopedPrincipal: RequestPrincipal = {
      ...principal,
      roles: ['warehouse_admin'],
      hasGlobalWarehouseAccess: true,
    };

    const connector = await this.wh15Service.createConnector(
      scopedPrincipal,
      {
        warehouseId: input.warehouseId,
        clientId: targetClientId,
        connectorCode,
        name: input.name,
        connectorType: input.connectorType,
        authMode: input.authMode,
        ...(input.endpointUrl ? { endpointUrl: input.endpointUrl } : {}),
        subscribedEvents: input.subscribedEvents,
        configMetadata: { source: 'client_portal' },
        ...(generatedApiKey ? { apiKey: generatedApiKey } : {}),
        ...(generatedSigningSecret ? { signingSecret: generatedSigningSecret } : {}),
      },
      actor,
    );

    return {
      connector,
      generatedApiKey: generatedApiKey ?? null,
      generatedSigningSecret: generatedSigningSecret ?? null,
    };
  }

  public async updateIntegration(
    principal: RequestPrincipal,
    connectorId: string,
    input: PortalUpdateIntegrationInput,
    actor: AuditActorContext,
    requestedClientId?: string,
  ) {
    const pool = this.requirePool();
    if (!this.wh15Service) {
      throw new AppError({ statusCode: 503, code: 'SERVICE_UNAVAILABLE', message: 'Database is not configured.' });
    }
    const { clientIds } = await this.resolveAuthorizedClientIds(principal, requestedClientId);
    const existingRes = await pool.query<{ client_id: string | null }>(
      `SELECT client_id FROM integration_connectors WHERE id = $1`,
      [connectorId],
    );
    const existing = existingRes.rows[0];
    if (!existing) {
      throw new AppError({ statusCode: 404, code: 'NOT_FOUND', message: 'Integration connector not found.' });
    }
    if (!existing.client_id || !clientIds.includes(existing.client_id)) {
      throw new AppError({ statusCode: 403, code: 'PERMISSION_DENIED', message: 'Cross-client integration access is not permitted.' });
    }
    if (!this.isPortalAdmin(principal)) {
      const role = await this.repo.getUserClientRole(pool, principal.userId, existing.client_id);
      if (role === 'viewer') {
        throw new AppError({ statusCode: 403, code: 'PERMISSION_DENIED', message: 'Viewer memberships cannot modify integrations.' });
      }
    }

    const scopedPrincipal: RequestPrincipal = {
      ...principal,
      roles: ['warehouse_admin'],
      hasGlobalWarehouseAccess: true,
    };
    return this.wh15Service.updateConnector(
      scopedPrincipal,
      connectorId,
      {
        version: input.version,
        ...(input.status !== undefined ? { status: input.status } : {}),
        ...(input.endpointUrl ? { endpointUrl: input.endpointUrl } : {}),
        ...(input.subscribedEvents !== undefined ? { subscribedEvents: input.subscribedEvents } : {}),
      },
      actor,
    );
  }

  public async rotateIntegrationCredential(
    principal: RequestPrincipal,
    connectorId: string,
    input: PortalRotateIntegrationInput,
    actor: AuditActorContext,
    requestedClientId?: string,
  ) {
    const pool = this.requirePool();
    if (!this.wh15Service) {
      throw new AppError({ statusCode: 503, code: 'SERVICE_UNAVAILABLE', message: 'Database is not configured.' });
    }
    const { clientIds } = await this.resolveAuthorizedClientIds(principal, requestedClientId);
    const existingRes = await pool.query<{ client_id: string | null }>(
      `SELECT client_id FROM integration_connectors WHERE id = $1`,
      [connectorId],
    );
    const existing = existingRes.rows[0];
    if (!existing) {
      throw new AppError({ statusCode: 404, code: 'NOT_FOUND', message: 'Integration connector not found.' });
    }
    if (!existing.client_id || !clientIds.includes(existing.client_id)) {
      throw new AppError({ statusCode: 403, code: 'PERMISSION_DENIED', message: 'Cross-client integration access is not permitted.' });
    }
    if (!this.isPortalAdmin(principal)) {
      const role = await this.repo.getUserClientRole(pool, principal.userId, existing.client_id);
      if (role === 'viewer') {
        throw new AppError({ statusCode: 403, code: 'PERMISSION_DENIED', message: 'Viewer memberships cannot rotate credentials.' });
      }
    }

    const newSecret =
      input.credentialKind === 'api_key'
        ? `cli_${randomBytes(20).toString('hex')}`
        : `whsec_${randomBytes(24).toString('hex')}`;

    const scopedPrincipal: RequestPrincipal = {
      ...principal,
      roles: ['warehouse_admin'],
      hasGlobalWarehouseAccess: true,
    };

    const connector = await this.wh15Service.rotateCredential(
      scopedPrincipal,
      connectorId,
      {
        credentialKind: input.credentialKind,
        newSecret,
        keepGraceWindow: input.graceWindowMinutes > 0,
      },
      actor,
    );

    return { connector, generatedSecret: newSecret };
  }

  public async listIntegrationOutbox(
    principal: RequestPrincipal,
    query: { clientId?: string | undefined; warehouseId?: string | undefined; page: number; pageSize: number },
  ) {
    if (!this.wh15Service) {
      throw new AppError({ statusCode: 503, code: 'SERVICE_UNAVAILABLE', message: 'Database is not configured.' });
    }
    const { clientIds } = await this.resolveAuthorizedClientIds(principal, query.clientId);
    const scopedPrincipal: RequestPrincipal = {
      ...principal,
      roles: ['warehouse_admin'],
      hasGlobalWarehouseAccess: true,
    };
    const res = await this.wh15Service.listOutbox(scopedPrincipal, {
      ...(query.warehouseId ? { warehouseId: query.warehouseId } : {}),
      clientIds,
      page: query.page,
      pageSize: query.pageSize,
      sortDir: 'desc',
    });
    return { items: res.items, totalItems: res.total };
  }

  public async replayIntegrationOutbox(
    principal: RequestPrincipal,
    eventId: string,
    actor: AuditActorContext,
    requestedClientId?: string,
  ) {
    const pool = this.requirePool();
    if (!this.wh15Service) {
      throw new AppError({ statusCode: 503, code: 'SERVICE_UNAVAILABLE', message: 'Database is not configured.' });
    }
    const { clientIds } = await this.resolveAuthorizedClientIds(principal, requestedClientId);
    const evRes = await pool.query<{ client_id: string | null }>(
      `SELECT client_id FROM integration_outbound_outbox WHERE id = $1`,
      [eventId],
    );
    const ev = evRes.rows[0];
    if (!ev) {
      throw new AppError({ statusCode: 404, code: 'NOT_FOUND', message: 'Outbox event not found.' });
    }
    if (!ev.client_id || !clientIds.includes(ev.client_id)) {
      throw new AppError({ statusCode: 403, code: 'PERMISSION_DENIED', message: 'Cross-client outbox replay is not permitted.' });
    }
    if (!this.isPortalAdmin(principal)) {
      const role = await this.repo.getUserClientRole(pool, principal.userId, ev.client_id);
      if (role === 'viewer') {
        throw new AppError({
          statusCode: 403,
          code: 'PERMISSION_DENIED',
          message: 'Read-only client portal viewers cannot replay integration outbox events.',
        });
      }
    }
    const scopedPrincipal: RequestPrincipal = {
      ...principal,
      roles: ['warehouse_admin'],
      hasGlobalWarehouseAccess: true,
    };
    return this.wh15Service.replayOutboxEvent(scopedPrincipal, eventId, actor);
  }

  // --- Membership Administration (PORTAL_ADMIN_ROLES) ---
  public async listMemberships(clientId?: string): Promise<PortalMembership[]> {
    const pool = this.requirePool();
    return this.repo.listMemberships(pool, clientId);
  }

  public async createMembership(
    input: CreatePortalMembershipInput,
    actor: AuditActorContext,
  ): Promise<PortalMembership> {
    const pool = this.requirePool();

    return withTransaction(pool, async (client) => {
      let targetUserId = input.userId;

      if (!targetUserId) {
        if (!input.email || !input.fullName || !input.password) {
          throw new AppError({
            statusCode: 400,
            code: 'VALIDATION_ERROR',
            message: 'Either userId or (email, fullName, password) must be provided.',
          });
        }

        const existing = await this.authRepo.findUserByEmail(client, input.email);
        if (existing) {
          targetUserId = existing.id;
        } else {
          targetUserId = randomUUID();
          const passwordHash = await hashPassword(input.password);
          await client.query(
            `INSERT INTO users (id, email, password_hash, full_name, is_active, has_global_warehouse_access)
             VALUES ($1, $2, $3, $4, true, false)`,
            [targetUserId, input.email.toLowerCase(), passwordHash, input.fullName],
          );
          await client.query(
            `INSERT INTO user_roles (user_id, role, assigned_by)
             VALUES ($1, 'client_user', $2)
             ON CONFLICT (user_id, role) DO NOTHING`,
            [targetUserId, actor.actorId],
          );
        }
      }

      const membership = await this.repo.upsertMembership(client, {
        userId: targetUserId,
        clientId: input.clientId,
        clientRole: input.clientRole,
        assignedBy: actor.actorId,
      });

      await client.query(
        `INSERT INTO audit_logs (id, entity_type, entity_id, action, actor_id, actor_role, request_id, new_value)
         VALUES ($1, 'user_client_scope', $2, 'portal_membership_assigned', $3, $4, $5, $6::jsonb)`,
        [
          randomUUID(),
          membership.id,
          actor.actorId,
          actor.actorRole,
          actor.requestId,
          JSON.stringify(membership),
        ],
      );

      return membership;
    });
  }

  public async updateMembership(
    membershipId: string,
    patch: UpdatePortalMembershipInput,
    actor: AuditActorContext,
  ): Promise<PortalMembership> {
    const pool = this.requirePool();
    return withTransaction(pool, async (client) => {
      const updated = await this.repo.updateMembership(client, membershipId, {
        ...(patch.clientRole !== undefined ? { clientRole: patch.clientRole } : {}),
        ...(patch.isActive !== undefined ? { isActive: patch.isActive } : {}),
      });
      if (!updated) {
        throw new AppError({
          statusCode: 404,
          code: 'NOT_FOUND',
          message: 'Client portal membership not found.',
        });
      }

      await client.query(
        `INSERT INTO audit_logs (id, entity_type, entity_id, action, actor_id, actor_role, request_id, new_value)
         VALUES ($1, 'user_client_scope', $2, 'portal_membership_updated', $3, $4, $5, $6::jsonb)`,
        [
          randomUUID(),
          updated.id,
          actor.actorId,
          actor.actorRole,
          actor.requestId,
          JSON.stringify(updated),
        ],
      );

      return updated;
    });
  }

  public async deleteMembership(membershipId: string, actor: AuditActorContext): Promise<void> {
    const pool = this.requirePool();
    return withTransaction(pool, async (client) => {
      const deleted = await this.repo.deleteMembership(client, membershipId);
      if (!deleted) {
        throw new AppError({
          statusCode: 404,
          code: 'NOT_FOUND',
          message: 'Client portal membership not found.',
        });
      }

      await client.query(
        `INSERT INTO audit_logs (id, entity_type, entity_id, action, actor_id, actor_role, request_id)
         VALUES ($1, 'user_client_scope', $2, 'portal_membership_revoked', $3, $4, $5)`,
        [randomUUID(), membershipId, actor.actorId, actor.actorRole, actor.requestId],
      );
    });
  }
}
