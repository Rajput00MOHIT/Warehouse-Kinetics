import { createHash, randomUUID } from 'node:crypto';
import type {
  AssignShipmentInput,
  AssignShipmentPackagesInput,
  CancelDispatchLoadInput,
  CancelShipmentInput,
  ConfirmDispatchInput,
  ConfirmDispatchLoadInput,
  CreateDispatchLoadInput,
  CreateShipmentInput,
  DispatchException,
  DispatchExceptionListQuery,
  DispatchLoad,
  DispatchLoadListQuery,
  DispatchSummary,
  ReportDispatchExceptionInput,
  ResolveDispatchExceptionInput,
  Shipment,
  ShipmentListQuery,
  ShipmentPackage,
  ShipmentVersionInput,
  UpdateShipmentMetadataInput,
  VerifyShipmentPackageLpnInput,
} from '@ops/contracts';
import { WH11_EXECUTE_ROLES, WH11_MANAGE_ROLES, WH11_READ_ROLES } from '@ops/contracts';
import { withTransaction, type DbPool } from '../../db/connection.js';
import type { RequestPrincipal } from '../../middleware/auth.js';
import { AppError } from '../../utils/errors.js';
import type { AuditActorContext } from '../wh01/wh01.service.js';
import { Wh06Repository } from '../wh06/wh06.repository.js';
import {
  Wh11Repository,
  type DbClient,
  type DispatchExceptionRow,
  type DispatchLoadRow,
  type ShipmentPackageRow,
  type ShipmentRow,
} from './wh11.repository.js';

function toIso(value: Date | string): string {
  return value instanceof Date ? value.toISOString() : new Date(value).toISOString();
}

function assertWarehouseScope(principal: RequestPrincipal, warehouseId: string): void {
  if (principal.hasGlobalWarehouseAccess) return;
  if (principal.warehouseIds.length === 0 || !principal.warehouseIds.includes(warehouseId)) {
    throw new AppError({
      statusCode: 403,
      code: 'PERMISSION_DENIED',
      message: 'You do not have access to this warehouse.',
    });
  }
}

function assertHasRole(principal: RequestPrincipal, roles: readonly string[]): void {
  if (!principal.roles.some((r) => roles.includes(r))) {
    throw new AppError({
      statusCode: 403,
      code: 'PERMISSION_DENIED',
      message: 'You do not have permission to perform this action.',
    });
  }
}

function getEffectiveWarehouseIds(
  principal: RequestPrincipal,
  requestedWarehouseId?: string,
): string[] | undefined {
  if (requestedWarehouseId) {
    assertWarehouseScope(principal, requestedWarehouseId);
    return [requestedWarehouseId];
  }
  if (principal.hasGlobalWarehouseAccess) return undefined;
  if (principal.warehouseIds.length === 0) {
    throw new AppError({
      statusCode: 403,
      code: 'PERMISSION_DENIED',
      message: 'No warehouse access is assigned to this user.',
    });
  }
  return principal.warehouseIds;
}

function generateCode(prefix: string): string {
  const datePart = new Date().toISOString().slice(0, 10).replace(/-/g, '');
  const suffix = randomUUID().slice(0, 8).toUpperCase();
  return `${prefix}-${datePart}-${suffix}`;
}

function computeFingerprint(payload: unknown): string {
  return createHash('sha256').update(JSON.stringify(payload)).digest('hex');
}

function mapShipmentPackage(row: ShipmentPackageRow): ShipmentPackage {
  return {
    id: row.id,
    shipmentId: row.shipment_id,
    packageId: row.package_id,
    packageNumber: row.package_number,
    warehouseId: row.warehouse_id,
    clientId: row.client_id,
    lpnCode: row.lpn_code,
    cartonTypeCode: row.carton_type_code ?? null,
    weightKg: row.weight_kg !== null && row.weight_kg !== undefined ? Number(row.weight_kg) : null,
    isActive: row.is_active,
    verifiedLpnCode: row.verified_lpn_code,
    verifiedBy: row.verified_by,
    verifiedAt: row.verified_at ? toIso(row.verified_at) : null,
    createdAt: toIso(row.created_at),
  };
}

function mapShipment(
  row: ShipmentRow,
  packages?: ShipmentPackage[],
  idempotentReplay?: boolean,
): Shipment {
  return {
    id: row.id,
    shipmentNumber: row.shipment_number,
    warehouseId: row.warehouse_id,
    warehouseCode: row.warehouse_code,
    clientId: row.client_id,
    clientCode: row.client_code,
    orderId: row.order_id,
    orderNumber: row.order_number,
    packTaskId: row.pack_task_id,
    loadId: row.load_id,
    loadNumber: row.load_number,
    dispatchLocationId: row.dispatch_location_id,
    dispatchLocationCode: row.dispatch_location_code,
    status: row.status,
    consigneeName: row.consignee_name,
    consigneePhone: row.consignee_phone,
    consigneeEmail: row.consignee_email,
    deliveryAddressLine1: row.delivery_address_line1,
    deliveryAddressLine2: row.delivery_address_line2,
    deliveryCity: row.delivery_city,
    deliveryState: row.delivery_state,
    deliveryPostalCode: row.delivery_postal_code,
    deliveryCountry: row.delivery_country,
    carrierName: row.carrier_name,
    serviceLevel: row.service_level,
    trackingNumber: row.tracking_number,
    vehicleNumber: row.vehicle_number,
    driverName: row.driver_name,
    handoverNotes: row.handover_notes,
    assignedTo: row.assigned_to,
    assignedToName: row.assigned_to_name,
    assignedAt: row.assigned_at ? toIso(row.assigned_at) : null,
    startedAt: row.started_at ? toIso(row.started_at) : null,
    dispatchedBy: row.dispatched_by,
    dispatchedAt: row.dispatched_at ? toIso(row.dispatched_at) : null,
    cancelledBy: row.cancelled_by,
    cancelledAt: row.cancelled_at ? toIso(row.cancelled_at) : null,
    cancelReason: row.cancel_reason,
    version: row.version,
    createdBy: row.created_by,
    createdAt: toIso(row.created_at),
    updatedAt: toIso(row.updated_at),
    ...(packages ? { packages } : {}),
    ...(idempotentReplay !== undefined ? { idempotentReplay } : {}),
  };
}

function mapLoad(
  row: DispatchLoadRow,
  shipments?: Shipment[],
  idempotentReplay?: boolean,
): DispatchLoad {
  return {
    id: row.id,
    loadNumber: row.load_number,
    warehouseId: row.warehouse_id,
    warehouseCode: row.warehouse_code,
    dispatchLocationId: row.dispatch_location_id,
    dispatchLocationCode: row.dispatch_location_code,
    status: row.status,
    carrierName: row.carrier_name,
    serviceLevel: row.service_level,
    vehicleNumber: row.vehicle_number,
    driverName: row.driver_name,
    trackingReference: row.tracking_reference,
    handoverNotes: row.handover_notes,
    dispatchedBy: row.dispatched_by,
    dispatchedAt: row.dispatched_at ? toIso(row.dispatched_at) : null,
    cancelledBy: row.cancelled_by,
    cancelledAt: row.cancelled_at ? toIso(row.cancelled_at) : null,
    cancelReason: row.cancel_reason,
    version: row.version,
    createdBy: row.created_by,
    createdAt: toIso(row.created_at),
    updatedAt: toIso(row.updated_at),
    ...(shipments ? { shipments } : {}),
    ...(idempotentReplay !== undefined ? { idempotentReplay } : {}),
  };
}

function mapException(row: DispatchExceptionRow): DispatchException {
  return {
    id: row.id,
    shipmentId: row.shipment_id,
    packageId: row.package_id,
    warehouseId: row.warehouse_id,
    exceptionType: row.exception_type,
    reason: row.reason,
    resolutionStatus: row.resolution_status,
    resolutionAction: row.resolution_action,
    reportedBy: row.reported_by,
    reportedAt: toIso(row.reported_at),
    resolvedBy: row.resolved_by,
    resolvedAt: row.resolved_at ? toIso(row.resolved_at) : null,
    resolutionNotes: row.resolution_notes,
    createdAt: toIso(row.created_at),
  };
}

export class Wh11Service {
  private readonly repo = new Wh11Repository();
  private readonly wh06Repo = new Wh06Repository();

  constructor(private readonly pool: DbPool) {}

  private async hydrateShipment(
    db: DbClient,
    shipmentId: string,
    idempotentReplay?: boolean,
  ): Promise<Shipment> {
    const row = await this.repo.findShipmentById(db, shipmentId);
    if (!row) {
      throw new AppError({ statusCode: 404, code: 'NOT_FOUND', message: 'Shipment not found.' });
    }
    const pkgRows = await this.repo.listShipmentPackages(db, shipmentId);
    return mapShipment(row, pkgRows.map(mapShipmentPackage), idempotentReplay);
  }

  private async hydrateLoad(
    db: DbClient,
    loadId: string,
    idempotentReplay?: boolean,
  ): Promise<DispatchLoad> {
    const row = await this.repo.findLoadById(db, loadId);
    if (!row) {
      throw new AppError({ statusCode: 404, code: 'NOT_FOUND', message: 'Dispatch load not found.' });
    }
    const shipmentRows = await this.repo.listShipmentsByLoadId(db, loadId);
    return mapLoad(
      row,
      shipmentRows.map((s) => mapShipment(s)),
      idempotentReplay,
    );
  }

  private async validateDispatchLocation(
    db: DbClient,
    locationId: string,
    warehouseId: string,
  ): Promise<void> {
    const loc = await this.repo.findDispatchEligibleLocation(db, locationId, warehouseId);
    if (!loc || loc.status !== 'active' || !loc.is_dispatch_eligible) {
      throw new AppError({
        statusCode: 400,
        code: 'VALIDATION_ERROR',
        message: 'Dispatch location must be active, in the same warehouse, and dispatch-eligible.',
      });
    }
  }

  private async revalidateReadyForDispatch(db: DbClient, shipment: ShipmentRow): Promise<void> {
    const packTask = await this.repo.findLatestPackTaskForOrder(db, shipment.order_id);
    if (!packTask || packTask.status !== 'packed') {
      throw new AppError({
        statusCode: 409,
        code: 'CONFLICT',
        message: 'Underlying pack task is not in terminal packed state.',
      });
    }

    const packPackages = await this.repo.findNonVoidedPackPackagesByTaskId(db, packTask.id);
    if (packPackages.length === 0 || packPackages.some((p) => p.status !== 'sealed')) {
      throw new AppError({
        statusCode: 409,
        code: 'CONFLICT',
        message: 'All active pack packages must remain sealed before dispatch.',
      });
    }

    const assignedPkgs = await this.repo.listShipmentPackages(db, shipment.id);
    const activePkgs = assignedPkgs.filter((p) => p.is_active);
    if (activePkgs.length === 0) {
      throw new AppError({
        statusCode: 409,
        code: 'CONFLICT',
        message: 'Shipment has no active packages assigned.',
      });
    }
    if (activePkgs.some((p) => p.verified_at === null)) {
      throw new AppError({
        statusCode: 409,
        code: 'CONFLICT',
        message: 'All active packages must be LPN-verified before dispatch confirmation.',
      });
    }

    const openExcRes = await db.query<{ cnt: number }>(
      `SELECT COUNT(*)::int AS cnt FROM dispatch_exceptions WHERE shipment_id = $1 AND resolution_status = 'open'`,
      [shipment.id],
    );
    if ((openExcRes.rows[0]?.cnt ?? 0) > 0) {
      throw new AppError({
        statusCode: 409,
        code: 'CONFLICT',
        message: 'Open dispatch exceptions must be resolved before dispatch confirmation.',
      });
    }
  }

  async listShipments(
    principal: RequestPrincipal,
    query: ShipmentListQuery,
  ): Promise<{ items: Shipment[]; total: number }> {
    assertHasRole(principal, WH11_READ_ROLES);
    const warehouseIds = getEffectiveWarehouseIds(principal, query.warehouseId);
    const { rows, total } = await this.repo.listShipments(this.pool, warehouseIds, query);
    return { items: rows.map((r) => mapShipment(r)), total };
  }

  async getShipment(principal: RequestPrincipal, shipmentId: string): Promise<Shipment> {
    assertHasRole(principal, WH11_READ_ROLES);
    const shipment = await this.hydrateShipment(this.pool, shipmentId);
    assertWarehouseScope(principal, shipment.warehouseId);
    return shipment;
  }

  async getDispatchSummary(principal: RequestPrincipal, shipmentId: string): Promise<DispatchSummary> {
    assertHasRole(principal, WH11_READ_ROLES);
    const shipment = await this.hydrateShipment(this.pool, shipmentId);
    assertWarehouseScope(principal, shipment.warehouseId);
    const activePkgs = (shipment.packages ?? []).filter((p) => p.isActive);
    const verifiedCount = activePkgs.filter((p) => p.verifiedAt !== null).length;
    const totalWeightKg = activePkgs.reduce((sum, p) => sum + (p.weightKg ?? 0), 0);

    return {
      shipmentId: shipment.id,
      shipmentNumber: shipment.shipmentNumber,
      orderId: shipment.orderId,
      orderNumber: shipment.orderNumber,
      warehouseId: shipment.warehouseId,
      warehouseCode: shipment.warehouseCode,
      clientId: shipment.clientId,
      clientCode: shipment.clientCode,
      status: shipment.status,
      packageCount: activePkgs.length,
      verifiedPackageCount: verifiedCount,
      totalWeightKg: Math.round(totalWeightKg * 10000) / 10000,
      carrierName: shipment.carrierName,
      serviceLevel: shipment.serviceLevel,
      trackingNumber: shipment.trackingNumber,
      vehicleNumber: shipment.vehicleNumber,
      driverName: shipment.driverName,
      consigneeName: shipment.consigneeName,
      deliveryAddressLine1: shipment.deliveryAddressLine1,
      deliveryCity: shipment.deliveryCity,
      deliveryState: shipment.deliveryState,
      deliveryPostalCode: shipment.deliveryPostalCode,
      deliveryCountry: shipment.deliveryCountry,
      dispatchedBy: shipment.dispatchedBy,
      dispatchedAt: shipment.dispatchedAt,
      handoverNotes: shipment.handoverNotes,
      packages: activePkgs,
    };
  }

  async createShipment(
    principal: RequestPrincipal,
    input: CreateShipmentInput,
    actor: AuditActorContext,
  ): Promise<Shipment> {
    assertHasRole(principal, WH11_MANAGE_ROLES);

    return withTransaction(this.pool, async (tx) => {
      const order = await this.repo.findOrder(tx, input.orderId);
      if (!order) {
        throw new AppError({ statusCode: 404, code: 'NOT_FOUND', message: 'Outbound order not found.' });
      }
      assertWarehouseScope(principal, order.warehouse_id);

      const existing = await this.repo.findActiveShipmentByOrderId(tx, input.orderId);
      if (existing) {
        return this.hydrateShipment(tx, existing.id, true);
      }

      const packTask = await this.repo.findLatestPackTaskForOrder(tx, input.orderId);
      if (!packTask || packTask.status !== 'packed') {
        throw new AppError({
          statusCode: 409,
          code: 'CONFLICT',
          message: 'Order is not eligible for dispatch until WH-10 packing is completed (status = packed).',
        });
      }

      const packPackages = await this.repo.findNonVoidedPackPackagesByTaskId(tx, packTask.id);
      if (packPackages.length === 0 || packPackages.some((p) => p.status !== 'sealed')) {
        throw new AppError({
          statusCode: 409,
          code: 'CONFLICT',
          message: 'All active pack packages must be sealed before creating a shipment.',
        });
      }

      if (input.dispatchLocationId) {
        await this.validateDispatchLocation(tx, input.dispatchLocationId, order.warehouse_id);
      }

      if (input.loadId) {
        const load = await this.repo.lockLoadById(tx, input.loadId);
        if (!load || load.warehouse_id !== order.warehouse_id) {
          throw new AppError({ statusCode: 404, code: 'NOT_FOUND', message: 'Dispatch load not found in warehouse.' });
        }
        if (!['draft', 'loading'].includes(load.status)) {
          throw new AppError({
            statusCode: 409,
            code: 'CONFLICT',
            message: `Cannot attach shipment to load in status ${load.status}.`,
          });
        }
      }

      const shipment = await this.repo.insertShipment(tx, {
        shipmentNumber: generateCode('SHP'),
        warehouseId: order.warehouse_id,
        clientId: order.client_id,
        orderId: order.id,
        packTaskId: packTask.id,
        loadId: input.loadId ?? null,
        dispatchLocationId: input.dispatchLocationId ?? null,
        consigneeName: input.consigneeName ?? null,
        consigneePhone: input.consigneePhone ?? null,
        consigneeEmail: input.consigneeEmail ?? null,
        deliveryAddressLine1: input.deliveryAddressLine1 ?? null,
        deliveryAddressLine2: input.deliveryAddressLine2 ?? null,
        deliveryCity: input.deliveryCity ?? null,
        deliveryState: input.deliveryState ?? null,
        deliveryPostalCode: input.deliveryPostalCode ?? null,
        deliveryCountry: input.deliveryCountry ?? null,
        carrierName: input.carrierName ?? null,
        serviceLevel: input.serviceLevel ?? null,
        trackingNumber: input.trackingNumber ?? null,
        vehicleNumber: input.vehicleNumber ?? null,
        driverName: input.driverName ?? null,
        createdBy: principal.userId,
      });

      for (const pkg of packPackages) {
        const lockedPkg = await this.repo.lockPackPackageById(tx, pkg.id);
        if (!lockedPkg || lockedPkg.status !== 'sealed') {
          throw new AppError({ statusCode: 409, code: 'CONFLICT', message: 'Package is not sealed.' });
        }
        const activeAssign = await this.repo.findActiveShipmentPackageByPackageId(tx, lockedPkg.id);
        if (activeAssign) {
          throw new AppError({
            statusCode: 409,
            code: 'CONFLICT',
            message: `Package ${lockedPkg.lpn_code} is already assigned to an active shipment.`,
          });
        }
        await this.repo.insertShipmentPackage(tx, {
          shipmentId: shipment.id,
          packageId: lockedPkg.id,
          warehouseId: shipment.warehouse_id,
          clientId: shipment.client_id,
          lpnCode: lockedPkg.lpn_code,
        });
      }

      await this.wh06Repo.insertAuditLog(tx, {
        entityType: 'shipment',
        entityId: shipment.id,
        warehouseId: shipment.warehouse_id,
        action: 'shipment.created',
        actorId: actor.actorId,
        actorRole: actor.actorRole,
        sourceSystem: 'wh11',
        requestId: actor.requestId,
        previousValue: null,
        newValue: { orderId: order.id, packTaskId: packTask.id, packageCount: packPackages.length },
        reason: null,
      });

      return this.hydrateShipment(tx, shipment.id, false);
    });
  }

  async updateShipmentMetadata(
    principal: RequestPrincipal,
    shipmentId: string,
    input: UpdateShipmentMetadataInput,
    actor: AuditActorContext,
  ): Promise<Shipment> {
    assertHasRole(principal, WH11_EXECUTE_ROLES);

    return withTransaction(this.pool, async (tx) => {
      const shipment = await this.repo.lockShipmentById(tx, shipmentId);
      if (!shipment) {
        throw new AppError({ statusCode: 404, code: 'NOT_FOUND', message: 'Shipment not found.' });
      }
      assertWarehouseScope(principal, shipment.warehouse_id);
      if (shipment.version !== input.version) {
        throw new AppError({ statusCode: 409, code: 'CONFLICT', message: 'Shipment version conflict.' });
      }
      if (!['staged', 'loading'].includes(shipment.status)) {
        throw new AppError({
          statusCode: 409,
          code: 'CONFLICT',
          message: `Cannot update shipment in status ${shipment.status}.`,
        });
      }

      if (input.dispatchLocationId) {
        await this.validateDispatchLocation(tx, input.dispatchLocationId, shipment.warehouse_id);
      }
      if (input.loadId) {
        const load = await this.repo.lockLoadById(tx, input.loadId);
        if (!load || load.warehouse_id !== shipment.warehouse_id) {
          throw new AppError({ statusCode: 404, code: 'NOT_FOUND', message: 'Dispatch load not found.' });
        }
        if (!['draft', 'loading'].includes(load.status)) {
          throw new AppError({
            statusCode: 409,
            code: 'CONFLICT',
            message: `Cannot attach shipment to load in status ${load.status}.`,
          });
        }
      }

      await tx.query(
        `
        UPDATE shipments
        SET dispatch_location_id = CASE WHEN $2::boolean THEN $3 ELSE dispatch_location_id END,
            load_id = CASE WHEN $4::boolean THEN $5 ELSE load_id END,
            consignee_name = COALESCE($6, consignee_name),
            consignee_phone = COALESCE($7, consignee_phone),
            consignee_email = COALESCE($8, consignee_email),
            delivery_address_line1 = COALESCE($9, delivery_address_line1),
            delivery_address_line2 = COALESCE($10, delivery_address_line2),
            delivery_city = COALESCE($11, delivery_city),
            delivery_state = COALESCE($12, delivery_state),
            delivery_postal_code = COALESCE($13, delivery_postal_code),
            delivery_country = COALESCE($14, delivery_country),
            carrier_name = COALESCE($15, carrier_name),
            service_level = COALESCE($16, service_level),
            tracking_number = COALESCE($17, tracking_number),
            vehicle_number = COALESCE($18, vehicle_number),
            driver_name = COALESCE($19, driver_name),
            handover_notes = COALESCE($20, handover_notes),
            version = version + 1,
            updated_at = CURRENT_TIMESTAMP
        WHERE id = $1
        `,
        [
          shipment.id,
          input.dispatchLocationId !== undefined,
          input.dispatchLocationId ?? null,
          input.loadId !== undefined,
          input.loadId ?? null,
          input.consigneeName ?? null,
          input.consigneePhone ?? null,
          input.consigneeEmail ?? null,
          input.deliveryAddressLine1 ?? null,
          input.deliveryAddressLine2 ?? null,
          input.deliveryCity ?? null,
          input.deliveryState ?? null,
          input.deliveryPostalCode ?? null,
          input.deliveryCountry ?? null,
          input.carrierName ?? null,
          input.serviceLevel ?? null,
          input.trackingNumber ?? null,
          input.vehicleNumber ?? null,
          input.driverName ?? null,
          input.handoverNotes ?? null,
        ],
      );

      await this.wh06Repo.insertAuditLog(tx, {
        entityType: 'shipment',
        entityId: shipment.id,
        warehouseId: shipment.warehouse_id,
        action: 'shipment.metadata_updated',
        actorId: actor.actorId,
        actorRole: actor.actorRole,
        sourceSystem: 'wh11',
        requestId: actor.requestId,
        previousValue: null,
        newValue: { carrierName: input.carrierName ?? shipment.carrier_name, loadId: input.loadId ?? shipment.load_id },
        reason: null,
      });

      return this.hydrateShipment(tx, shipment.id);
    });
  }

  async assignShipment(
    principal: RequestPrincipal,
    shipmentId: string,
    input: AssignShipmentInput,
    actor: AuditActorContext,
  ): Promise<Shipment> {
    assertHasRole(principal, WH11_MANAGE_ROLES);

    return withTransaction(this.pool, async (tx) => {
      const shipment = await this.repo.lockShipmentById(tx, shipmentId);
      if (!shipment) {
        throw new AppError({ statusCode: 404, code: 'NOT_FOUND', message: 'Shipment not found.' });
      }
      assertWarehouseScope(principal, shipment.warehouse_id);
      if (shipment.version !== input.version) {
        throw new AppError({ statusCode: 409, code: 'CONFLICT', message: 'Shipment version conflict.' });
      }
      if (!['staged', 'loading'].includes(shipment.status)) {
        throw new AppError({ statusCode: 409, code: 'CONFLICT', message: `Cannot assign shipment in status ${shipment.status}.` });
      }
      const eligible = await this.repo.isEligibleDispatchOperator(tx, input.assignToUserId, shipment.warehouse_id);
      if (!eligible) {
        throw new AppError({ statusCode: 400, code: 'VALIDATION_ERROR', message: 'Target user is not an active operator in this warehouse.' });
      }

      await tx.query(
        `UPDATE shipments SET assigned_to = $2, assigned_at = CURRENT_TIMESTAMP, version = version + 1, updated_at = CURRENT_TIMESTAMP WHERE id = $1`,
        [shipment.id, input.assignToUserId],
      );

      await this.wh06Repo.insertAuditLog(tx, {
        entityType: 'shipment',
        entityId: shipment.id,
        warehouseId: shipment.warehouse_id,
        action: 'shipment.assigned',
        actorId: actor.actorId,
        actorRole: actor.actorRole,
        sourceSystem: 'wh11',
        requestId: actor.requestId,
        previousValue: { assignedTo: shipment.assigned_to },
        newValue: { assignedTo: input.assignToUserId },
        reason: null,
      });

      return this.hydrateShipment(tx, shipment.id);
    });
  }

  async startLoading(
    principal: RequestPrincipal,
    shipmentId: string,
    input: ShipmentVersionInput,
    actor: AuditActorContext,
  ): Promise<Shipment> {
    assertHasRole(principal, WH11_EXECUTE_ROLES);

    return withTransaction(this.pool, async (tx) => {
      const shipment = await this.repo.lockShipmentById(tx, shipmentId);
      if (!shipment) {
        throw new AppError({ statusCode: 404, code: 'NOT_FOUND', message: 'Shipment not found.' });
      }
      assertWarehouseScope(principal, shipment.warehouse_id);
      if (shipment.version !== input.version) {
        throw new AppError({ statusCode: 409, code: 'CONFLICT', message: 'Shipment version conflict.' });
      }
      if (shipment.status !== 'staged') {
        throw new AppError({ statusCode: 409, code: 'CONFLICT', message: `Cannot start loading shipment in status ${shipment.status}.` });
      }

      const assignedTo = shipment.assigned_to ?? principal.userId;
      await tx.query(
        `
        UPDATE shipments
        SET status = 'loading',
            assigned_to = $2,
            assigned_at = COALESCE(assigned_at, CURRENT_TIMESTAMP),
            started_at = COALESCE(started_at, CURRENT_TIMESTAMP),
            version = version + 1,
            updated_at = CURRENT_TIMESTAMP
        WHERE id = $1
        `,
        [shipment.id, assignedTo],
      );

      await this.wh06Repo.insertAuditLog(tx, {
        entityType: 'shipment',
        entityId: shipment.id,
        warehouseId: shipment.warehouse_id,
        action: 'shipment.loading_started',
        actorId: actor.actorId,
        actorRole: actor.actorRole,
        sourceSystem: 'wh11',
        requestId: actor.requestId,
        previousValue: { status: shipment.status },
        newValue: { status: 'loading', assignedTo },
        reason: null,
      });

      return this.hydrateShipment(tx, shipment.id);
    });
  }

  async assignPackages(
    principal: RequestPrincipal,
    shipmentId: string,
    input: AssignShipmentPackagesInput,
    actor: AuditActorContext,
  ): Promise<Shipment> {
    assertHasRole(principal, WH11_EXECUTE_ROLES);

    return withTransaction(this.pool, async (tx) => {
      const shipment = await this.repo.lockShipmentById(tx, shipmentId);
      if (!shipment) {
        throw new AppError({ statusCode: 404, code: 'NOT_FOUND', message: 'Shipment not found.' });
      }
      assertWarehouseScope(principal, shipment.warehouse_id);
      if (shipment.version !== input.version) {
        throw new AppError({ statusCode: 409, code: 'CONFLICT', message: 'Shipment version conflict.' });
      }
      if (!['staged', 'loading'].includes(shipment.status)) {
        throw new AppError({ statusCode: 409, code: 'CONFLICT', message: `Cannot assign packages to shipment in status ${shipment.status}.` });
      }

      for (const packageId of input.packageIds) {
        const pkg = await this.repo.lockPackPackageById(tx, packageId);
        if (!pkg || pkg.order_id !== shipment.order_id || pkg.warehouse_id !== shipment.warehouse_id) {
          throw new AppError({ statusCode: 400, code: 'VALIDATION_ERROR', message: 'Package does not belong to this shipment order/warehouse.' });
        }
        if (pkg.status !== 'sealed') {
          throw new AppError({ statusCode: 409, code: 'CONFLICT', message: `Package ${pkg.lpn_code} is not sealed.` });
        }
        const existingActive = await this.repo.findActiveShipmentPackageByPackageId(tx, pkg.id);
        if (existingActive) {
          if (existingActive.shipment_id === shipment.id) continue;
          throw new AppError({
            statusCode: 409,
            code: 'CONFLICT',
            message: `Package ${pkg.lpn_code} is already assigned to another active shipment.`,
          });
        }
        await this.repo.insertShipmentPackage(tx, {
          shipmentId: shipment.id,
          packageId: pkg.id,
          warehouseId: shipment.warehouse_id,
          clientId: shipment.client_id,
          lpnCode: pkg.lpn_code,
        });
      }

      await tx.query(`UPDATE shipments SET version = version + 1, updated_at = CURRENT_TIMESTAMP WHERE id = $1`, [
        shipment.id,
      ]);

      await this.wh06Repo.insertAuditLog(tx, {
        entityType: 'shipment',
        entityId: shipment.id,
        warehouseId: shipment.warehouse_id,
        action: 'shipment.packages_assigned',
        actorId: actor.actorId,
        actorRole: actor.actorRole,
        sourceSystem: 'wh11',
        requestId: actor.requestId,
        previousValue: null,
        newValue: { packageIds: input.packageIds },
        reason: null,
      });

      return this.hydrateShipment(tx, shipment.id);
    });
  }

  async verifyPackageLpn(
    principal: RequestPrincipal,
    shipmentId: string,
    input: VerifyShipmentPackageLpnInput,
    actor: AuditActorContext,
  ): Promise<Shipment> {
    assertHasRole(principal, WH11_EXECUTE_ROLES);

    return withTransaction(this.pool, async (tx) => {
      const shipment = await this.repo.lockShipmentById(tx, shipmentId);
      if (!shipment) {
        throw new AppError({ statusCode: 404, code: 'NOT_FOUND', message: 'Shipment not found.' });
      }
      assertWarehouseScope(principal, shipment.warehouse_id);
      if (shipment.version !== input.version) {
        throw new AppError({ statusCode: 409, code: 'CONFLICT', message: 'Shipment version conflict.' });
      }
      if (!['staged', 'loading'].includes(shipment.status)) {
        throw new AppError({ statusCode: 409, code: 'CONFLICT', message: `Cannot verify packages in status ${shipment.status}.` });
      }

      const sp = await this.repo.lockActiveShipmentPackage(tx, shipment.id, input.packageId);
      if (!sp) {
        throw new AppError({ statusCode: 404, code: 'NOT_FOUND', message: 'Active package assignment not found on shipment.' });
      }
      if (sp.lpn_code !== input.lpnCode) {
        throw new AppError({ statusCode: 400, code: 'VALIDATION_ERROR', message: 'Scanned LPN does not match assigned package LPN.' });
      }

      await tx.query(
        `
        UPDATE shipment_packages
        SET verified_lpn_code = $2,
            verified_by = $3,
            verified_at = CURRENT_TIMESTAMP
        WHERE id = $1
        `,
        [sp.id, input.lpnCode, principal.userId],
      );

      await tx.query(
        `
        UPDATE shipments
        SET status = 'loading',
            started_at = COALESCE(started_at, CURRENT_TIMESTAMP),
            version = version + 1,
            updated_at = CURRENT_TIMESTAMP
        WHERE id = $1
        `,
        [shipment.id],
      );

      await this.wh06Repo.insertAuditLog(tx, {
        entityType: 'shipment_package',
        entityId: sp.id,
        warehouseId: shipment.warehouse_id,
        action: 'shipment.package_lpn_verified',
        actorId: actor.actorId,
        actorRole: actor.actorRole,
        sourceSystem: 'wh11',
        requestId: actor.requestId,
        previousValue: null,
        newValue: { shipmentId: shipment.id, packageId: sp.package_id, lpnCode: input.lpnCode },
        reason: null,
      });

      return this.hydrateShipment(tx, shipment.id);
    });
  }

  async confirmDispatch(
    principal: RequestPrincipal,
    shipmentId: string,
    input: ConfirmDispatchInput,
    actor: AuditActorContext,
  ): Promise<Shipment> {
    assertHasRole(principal, WH11_EXECUTE_ROLES);
    const fingerprint = computeFingerprint({
      shipmentId,
      handoverNotes: input.handoverNotes ?? null,
    });

    return withTransaction(this.pool, async (tx) => {
      const shipment = await this.repo.lockShipmentById(tx, shipmentId);
      if (!shipment) {
        throw new AppError({ statusCode: 404, code: 'NOT_FOUND', message: 'Shipment not found.' });
      }
      assertWarehouseScope(principal, shipment.warehouse_id);

      const existingIdem = await this.repo.findShipmentByIdempotencyKey(
        tx,
        shipment.warehouse_id,
        input.idempotencyKey,
      );
      if (existingIdem) {
        if (existingIdem.request_fingerprint !== fingerprint || existingIdem.id !== shipment.id) {
          throw new AppError({
            statusCode: 409,
            code: 'CONFLICT',
            message: 'Idempotency key already used with a different dispatch payload.',
          });
        }
        return this.hydrateShipment(tx, shipment.id, true);
      }

      if (shipment.version !== input.version) {
        throw new AppError({ statusCode: 409, code: 'CONFLICT', message: 'Shipment version conflict.' });
      }
      if (!['staged', 'loading'].includes(shipment.status)) {
        throw new AppError({
          statusCode: 409,
          code: 'CONFLICT',
          message: `Cannot confirm dispatch in status ${shipment.status}.`,
        });
      }
      if (shipment.load_id) {
        throw new AppError({
          statusCode: 409,
          code: 'CONFLICT',
          message: 'Shipment belongs to a load and must be dispatched via the load.',
        });
      }

      await this.revalidateReadyForDispatch(tx, shipment);

      await tx.query(
        `
        UPDATE shipments
        SET status = 'dispatched',
            handover_notes = COALESCE($2, handover_notes),
            dispatched_by = $3,
            dispatched_at = CURRENT_TIMESTAMP,
            idempotency_key = $4,
            request_fingerprint = $5,
            version = version + 1,
            updated_at = CURRENT_TIMESTAMP
        WHERE id = $1
        `,
        [shipment.id, input.handoverNotes ?? null, principal.userId, input.idempotencyKey, fingerprint],
      );

      await this.wh06Repo.insertAuditLog(tx, {
        entityType: 'shipment',
        entityId: shipment.id,
        warehouseId: shipment.warehouse_id,
        action: 'shipment.dispatched',
        actorId: actor.actorId,
        actorRole: actor.actorRole,
        sourceSystem: 'wh11',
        requestId: actor.requestId,
        previousValue: { status: shipment.status },
        newValue: { status: 'dispatched', idempotencyKey: input.idempotencyKey },
        reason: null,
      });

      return this.hydrateShipment(tx, shipment.id, false);
    });
  }

  async cancelShipment(
    principal: RequestPrincipal,
    shipmentId: string,
    input: CancelShipmentInput,
    actor: AuditActorContext,
  ): Promise<Shipment> {
    assertHasRole(principal, WH11_MANAGE_ROLES);

    return withTransaction(this.pool, async (tx) => {
      const shipment = await this.repo.lockShipmentById(tx, shipmentId);
      if (!shipment) {
        throw new AppError({ statusCode: 404, code: 'NOT_FOUND', message: 'Shipment not found.' });
      }
      assertWarehouseScope(principal, shipment.warehouse_id);
      if (shipment.version !== input.version) {
        throw new AppError({ statusCode: 409, code: 'CONFLICT', message: 'Shipment version conflict.' });
      }
      if (['dispatched', 'cancelled'].includes(shipment.status)) {
        throw new AppError({
          statusCode: 409,
          code: 'CONFLICT',
          message: `Cannot cancel shipment in terminal status ${shipment.status}.`,
        });
      }

      await tx.query(
        `UPDATE shipment_packages SET is_active = false WHERE shipment_id = $1 AND is_active = true`,
        [shipment.id],
      );

      await tx.query(
        `UPDATE carrier_bookings
         SET booking_status = 'cancelled',
             carrier_tracking_status = 'cancelled',
             updated_at = CURRENT_TIMESTAMP
         WHERE shipment_id = $1
           AND booking_status NOT IN ('cancelled', 'failed')`,
        [shipment.id],
      );

      await tx.query(
        `
        UPDATE shipments
        SET status = 'cancelled',
            cancelled_by = $2,
            cancelled_at = CURRENT_TIMESTAMP,
            cancel_reason = $3,
            version = version + 1,
            updated_at = CURRENT_TIMESTAMP
        WHERE id = $1
        `,
        [shipment.id, principal.userId, input.cancelReason],
      );

      await this.wh06Repo.insertAuditLog(tx, {
        entityType: 'shipment',
        entityId: shipment.id,
        warehouseId: shipment.warehouse_id,
        action: 'shipment.cancelled',
        actorId: actor.actorId,
        actorRole: actor.actorRole,
        sourceSystem: 'wh11',
        requestId: actor.requestId,
        previousValue: { status: shipment.status },
        newValue: { status: 'cancelled' },
        reason: input.cancelReason,
      });

      return this.hydrateShipment(tx, shipment.id);
    });
  }

  async listExceptions(
    principal: RequestPrincipal,
    query: DispatchExceptionListQuery,
  ): Promise<{ items: DispatchException[]; total: number }> {
    assertHasRole(principal, WH11_READ_ROLES);
    const warehouseIds = getEffectiveWarehouseIds(principal, query.warehouseId);
    const { rows, total } = await this.repo.listExceptions(this.pool, warehouseIds, query);
    return { items: rows.map(mapException), total };
  }

  async reportException(
    principal: RequestPrincipal,
    shipmentId: string,
    input: ReportDispatchExceptionInput,
    actor: AuditActorContext,
  ): Promise<DispatchException> {
    assertHasRole(principal, WH11_EXECUTE_ROLES);

    return withTransaction(this.pool, async (tx) => {
      const shipment = await this.repo.lockShipmentById(tx, shipmentId);
      if (!shipment) {
        throw new AppError({ statusCode: 404, code: 'NOT_FOUND', message: 'Shipment not found.' });
      }
      assertWarehouseScope(principal, shipment.warehouse_id);
      if (shipment.version !== input.version) {
        throw new AppError({ statusCode: 409, code: 'CONFLICT', message: 'Shipment version conflict.' });
      }
      if (!['staged', 'loading', 'exception_hold'].includes(shipment.status)) {
        throw new AppError({
          statusCode: 409,
          code: 'CONFLICT',
          message: `Cannot report exception for shipment in status ${shipment.status}.`,
        });
      }

      if (input.packageId) {
        const sp = await this.repo.lockActiveShipmentPackage(tx, shipment.id, input.packageId);
        if (!sp) {
          throw new AppError({ statusCode: 404, code: 'NOT_FOUND', message: 'Package not active on shipment.' });
        }
      }

      const exc = await this.repo.insertException(tx, {
        shipmentId: shipment.id,
        packageId: input.packageId ?? null,
        warehouseId: shipment.warehouse_id,
        exceptionType: input.exceptionType,
        reason: input.reason,
        reportedBy: principal.userId,
      });

      await tx.query(
        `UPDATE shipments SET status = 'exception_hold', version = version + 1, updated_at = CURRENT_TIMESTAMP WHERE id = $1`,
        [shipment.id],
      );

      await this.wh06Repo.insertAuditLog(tx, {
        entityType: 'dispatch_exception',
        entityId: exc.id,
        warehouseId: shipment.warehouse_id,
        action: 'dispatch_exception.reported',
        actorId: actor.actorId,
        actorRole: actor.actorRole,
        sourceSystem: 'wh11',
        requestId: actor.requestId,
        previousValue: null,
        newValue: { shipmentId: shipment.id, exceptionType: input.exceptionType },
        reason: input.reason,
      });

      return mapException(exc);
    });
  }

  async resolveException(
    principal: RequestPrincipal,
    exceptionId: string,
    input: ResolveDispatchExceptionInput,
    actor: AuditActorContext,
  ): Promise<DispatchException> {
    assertHasRole(principal, WH11_MANAGE_ROLES);

    return withTransaction(this.pool, async (tx) => {
      const exc = await this.repo.lockExceptionById(tx, exceptionId);
      if (!exc) {
        throw new AppError({ statusCode: 404, code: 'NOT_FOUND', message: 'Dispatch exception not found.' });
      }
      assertWarehouseScope(principal, exc.warehouse_id);
      if (exc.resolution_status !== 'open') {
        throw new AppError({ statusCode: 409, code: 'CONFLICT', message: `Exception already resolved (${exc.resolution_status}).` });
      }
      if (exc.reported_by === principal.userId) {
        throw new AppError({
          statusCode: 403,
          code: 'PERMISSION_DENIED',
          message: 'Reporter cannot resolve their own dispatch exception.',
        });
      }

      const shipment = await this.repo.lockShipmentById(tx, exc.shipment_id);
      if (!shipment) {
        throw new AppError({ statusCode: 404, code: 'NOT_FOUND', message: 'Shipment not found.' });
      }

      const nextStatus = input.resolutionAction === 'reopen' ? 'reopened' : 'cancelled';
      const updatedRes = await tx.query<DispatchExceptionRow>(
        `
        UPDATE dispatch_exceptions
        SET resolution_status = $2,
            resolution_action = $3,
            resolved_by = $4,
            resolved_at = CURRENT_TIMESTAMP,
            resolution_notes = $5
        WHERE id = $1
        RETURNING *
        `,
        [exc.id, nextStatus, input.resolutionAction, principal.userId, input.resolutionNotes],
      );

      if (input.resolutionAction === 'cancel' && shipment.status !== 'cancelled') {
        await tx.query(
          `UPDATE shipment_packages SET is_active = false WHERE shipment_id = $1 AND is_active = true`,
          [shipment.id],
        );
        await tx.query(
          `UPDATE carrier_bookings
           SET booking_status = 'cancelled',
               carrier_tracking_status = 'cancelled',
               updated_at = CURRENT_TIMESTAMP
           WHERE shipment_id = $1
             AND booking_status NOT IN ('cancelled', 'failed')`,
          [shipment.id],
        );
        await tx.query(
          `
          UPDATE shipments
          SET status = 'cancelled',
              cancelled_by = $2,
              cancelled_at = CURRENT_TIMESTAMP,
              cancel_reason = $3,
              version = version + 1,
              updated_at = CURRENT_TIMESTAMP
          WHERE id = $1
          `,
          [shipment.id, principal.userId, input.resolutionNotes],
        );
      } else {
        const openExcRes = await tx.query<{ cnt: number }>(
          `SELECT COUNT(*)::int AS cnt FROM dispatch_exceptions WHERE shipment_id = $1 AND resolution_status = 'open'`,
          [shipment.id],
        );
        if ((openExcRes.rows[0]?.cnt ?? 0) === 0 && shipment.status === 'exception_hold') {
          const fallbackStatus = shipment.started_at ? 'loading' : 'staged';
          await tx.query(
            `UPDATE shipments SET status = $2, version = version + 1, updated_at = CURRENT_TIMESTAMP WHERE id = $1`,
            [shipment.id, fallbackStatus],
          );
        }
      }

      await this.wh06Repo.insertAuditLog(tx, {
        entityType: 'dispatch_exception',
        entityId: exc.id,
        warehouseId: exc.warehouse_id,
        action: `dispatch_exception.${input.resolutionAction}`,
        actorId: actor.actorId,
        actorRole: actor.actorRole,
        sourceSystem: 'wh11',
        requestId: actor.requestId,
        previousValue: { resolutionStatus: exc.resolution_status },
        newValue: { resolutionStatus: nextStatus },
        reason: input.resolutionNotes,
      });

      return mapException(updatedRes.rows[0]!);
    });
  }

  async listLoads(
    principal: RequestPrincipal,
    query: DispatchLoadListQuery,
  ): Promise<{ items: DispatchLoad[]; total: number }> {
    assertHasRole(principal, WH11_READ_ROLES);
    const warehouseIds = getEffectiveWarehouseIds(principal, query.warehouseId);
    const { rows, total } = await this.repo.listLoads(this.pool, warehouseIds, query);
    return { items: rows.map((r) => mapLoad(r)), total };
  }

  async getLoad(principal: RequestPrincipal, loadId: string): Promise<DispatchLoad> {
    assertHasRole(principal, WH11_READ_ROLES);
    const load = await this.hydrateLoad(this.pool, loadId);
    assertWarehouseScope(principal, load.warehouseId);
    return load;
  }

  async createLoad(
    principal: RequestPrincipal,
    input: CreateDispatchLoadInput,
    actor: AuditActorContext,
  ): Promise<DispatchLoad> {
    assertHasRole(principal, WH11_MANAGE_ROLES);
    assertWarehouseScope(principal, input.warehouseId);

    return withTransaction(this.pool, async (tx) => {
      if (input.dispatchLocationId) {
        await this.validateDispatchLocation(tx, input.dispatchLocationId, input.warehouseId);
      }

      const load = await this.repo.insertLoad(tx, {
        loadNumber: generateCode('LOD'),
        warehouseId: input.warehouseId,
        dispatchLocationId: input.dispatchLocationId ?? null,
        carrierName: input.carrierName ?? null,
        serviceLevel: input.serviceLevel ?? null,
        vehicleNumber: input.vehicleNumber ?? null,
        driverName: input.driverName ?? null,
        trackingReference: input.trackingReference ?? null,
        handoverNotes: input.handoverNotes ?? null,
        createdBy: principal.userId,
      });

      await this.wh06Repo.insertAuditLog(tx, {
        entityType: 'dispatch_load',
        entityId: load.id,
        warehouseId: load.warehouse_id,
        action: 'dispatch_load.created',
        actorId: actor.actorId,
        actorRole: actor.actorRole,
        sourceSystem: 'wh11',
        requestId: actor.requestId,
        previousValue: null,
        newValue: { loadNumber: load.load_number },
        reason: null,
      });

      return this.hydrateLoad(tx, load.id, false);
    });
  }

  async confirmLoadDispatch(
    principal: RequestPrincipal,
    loadId: string,
    input: ConfirmDispatchLoadInput,
    actor: AuditActorContext,
  ): Promise<DispatchLoad> {
    assertHasRole(principal, WH11_EXECUTE_ROLES);
    const fingerprint = computeFingerprint({
      loadId,
      handoverNotes: input.handoverNotes ?? null,
    });

    return withTransaction(this.pool, async (tx) => {
      const load = await this.repo.lockLoadById(tx, loadId);
      if (!load) {
        throw new AppError({ statusCode: 404, code: 'NOT_FOUND', message: 'Dispatch load not found.' });
      }
      assertWarehouseScope(principal, load.warehouse_id);

      const existingIdem = await this.repo.findLoadByIdempotencyKey(
        tx,
        load.warehouse_id,
        input.idempotencyKey,
      );
      if (existingIdem) {
        if (existingIdem.request_fingerprint !== fingerprint || existingIdem.id !== load.id) {
          throw new AppError({
            statusCode: 409,
            code: 'CONFLICT',
            message: 'Idempotency key already used with a different load dispatch payload.',
          });
        }
        return this.hydrateLoad(tx, load.id, true);
      }

      if (load.version !== input.version) {
        throw new AppError({ statusCode: 409, code: 'CONFLICT', message: 'Dispatch load version conflict.' });
      }
      if (!['draft', 'loading'].includes(load.status)) {
        throw new AppError({ statusCode: 409, code: 'CONFLICT', message: `Cannot dispatch load in status ${load.status}.` });
      }

      const shipments = await this.repo.lockShipmentsByLoadId(tx, load.id);
      if (shipments.length === 0) {
        throw new AppError({ statusCode: 409, code: 'CONFLICT', message: 'Dispatch load has no active shipments.' });
      }

      for (const s of shipments) {
        if (!['staged', 'loading'].includes(s.status)) {
          throw new AppError({
            statusCode: 409,
            code: 'CONFLICT',
            message: `Child shipment ${s.shipment_number} in status ${s.status} is not ready for load dispatch.`,
          });
        }
        await this.revalidateReadyForDispatch(tx, s);
        await tx.query(
          `
          UPDATE shipments
          SET status = 'dispatched',
              dispatched_by = $2,
              dispatched_at = CURRENT_TIMESTAMP,
              version = version + 1,
              updated_at = CURRENT_TIMESTAMP
          WHERE id = $1
          `,
          [s.id, principal.userId],
        );
      }

      await tx.query(
        `
        UPDATE dispatch_loads
        SET status = 'dispatched',
            handover_notes = COALESCE($2, handover_notes),
            dispatched_by = $3,
            dispatched_at = CURRENT_TIMESTAMP,
            idempotency_key = $4,
            request_fingerprint = $5,
            version = version + 1,
            updated_at = CURRENT_TIMESTAMP
        WHERE id = $1
        `,
        [load.id, input.handoverNotes ?? null, principal.userId, input.idempotencyKey, fingerprint],
      );

      await this.wh06Repo.insertAuditLog(tx, {
        entityType: 'dispatch_load',
        entityId: load.id,
        warehouseId: load.warehouse_id,
        action: 'dispatch_load.dispatched',
        actorId: actor.actorId,
        actorRole: actor.actorRole,
        sourceSystem: 'wh11',
        requestId: actor.requestId,
        previousValue: { status: load.status },
        newValue: { status: 'dispatched', shipmentCount: shipments.length },
        reason: null,
      });

      return this.hydrateLoad(tx, load.id, false);
    });
  }

  async cancelLoad(
    principal: RequestPrincipal,
    loadId: string,
    input: CancelDispatchLoadInput,
    actor: AuditActorContext,
  ): Promise<DispatchLoad> {
    assertHasRole(principal, WH11_MANAGE_ROLES);

    return withTransaction(this.pool, async (tx) => {
      const load = await this.repo.lockLoadById(tx, loadId);
      if (!load) {
        throw new AppError({ statusCode: 404, code: 'NOT_FOUND', message: 'Dispatch load not found.' });
      }
      assertWarehouseScope(principal, load.warehouse_id);
      if (load.version !== input.version) {
        throw new AppError({ statusCode: 409, code: 'CONFLICT', message: 'Dispatch load version conflict.' });
      }
      if (['dispatched', 'cancelled'].includes(load.status)) {
        throw new AppError({ statusCode: 409, code: 'CONFLICT', message: `Cannot cancel load in status ${load.status}.` });
      }

      await tx.query(
        `UPDATE shipments SET load_id = NULL, version = version + 1, updated_at = CURRENT_TIMESTAMP WHERE load_id = $1 AND status NOT IN ('dispatched', 'cancelled')`,
        [load.id],
      );

      await tx.query(
        `
        UPDATE dispatch_loads
        SET status = 'cancelled',
            cancelled_by = $2,
            cancelled_at = CURRENT_TIMESTAMP,
            cancel_reason = $3,
            version = version + 1,
            updated_at = CURRENT_TIMESTAMP
        WHERE id = $1
        `,
        [load.id, principal.userId, input.cancelReason],
      );

      await this.wh06Repo.insertAuditLog(tx, {
        entityType: 'dispatch_load',
        entityId: load.id,
        warehouseId: load.warehouse_id,
        action: 'dispatch_load.cancelled',
        actorId: actor.actorId,
        actorRole: actor.actorRole,
        sourceSystem: 'wh11',
        requestId: actor.requestId,
        previousValue: { status: load.status },
        newValue: { status: 'cancelled' },
        reason: input.cancelReason,
      });

      return this.hydrateLoad(tx, load.id);
    });
  }

  async listDispatchOperators(
    principal: RequestPrincipal,
    warehouseId: string,
  ): Promise<Array<{ id: string; fullName: string; email: string }>> {
    assertHasRole(principal, WH11_READ_ROLES);
    assertWarehouseScope(principal, warehouseId);
    return this.repo.listDispatchOperators(this.pool, warehouseId);
  }
}
