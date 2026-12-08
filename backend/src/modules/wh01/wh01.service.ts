import {
  PERMITTED_PARENT_LEVELS,
  STRUCTURAL_LEVEL_TYPES,
  type AuditLog,
  type AuditLogListQuery,
  type BulkLocationCreateInput,
  type BulkLocationPreviewInput,
  type BulkLocationPreviewResult,
  type CreateLocationInput,
  type CreateWarehouseInput,
  type CreateZoneInput,
  type Location,
  type LocationLevelType,
  type LocationListQuery,
  type LocationStatusChangeInput,
  type MultiTierLocationCreateInput,
  type MultiTierLocationPreviewInput,
  type MultiTierLocationPreviewResult,
  type UpdateLocationInput,
  type UpdateWarehouseInput,
  type UpdateZoneInput,
  type Warehouse,
  type WarehouseListQuery,
  type WarehouseReadinessIssue,
  type WarehouseReadinessReport,
  type WarehouseStatusChangeInput,
  type Zone,
  type ZoneStatusChangeInput,
} from '@ops/contracts';
import { withTransaction, type DbPool, type SqlQueryable } from '../../db/connection.js';
import { AppError } from '../../utils/errors.js';
import { Wh01Repository } from './wh01.repository.js';
import { renderBarcodeSvg } from '../wh03/wh03.barcode.utils.js';
import {
  computeShiftDurationMinutes,
  isOvernightShift,
  isValidIanaTimeZone,
} from '../labour/shift-time.utils.js';

function enrichWarehouseShifts(shifts: Warehouse['shifts']): Warehouse['shifts'] {
  return shifts.map((s) => ({
    ...s,
    name: s.name.trim(),
    isOvernight: isOvernightShift(s.startTime, s.endTime),
    durationMinutes: computeShiftDurationMinutes(s.startTime, s.endTime),
  }));
}

export interface AuditActorContext {
  actorId: string;
  actorRole: string;
  requestId: string;
}

export class Wh01Service {
  private readonly repo = new Wh01Repository();

  constructor(private readonly pool: DbPool | null) {}

  private requirePool(): DbPool {
    if (!this.pool) {
      throw new AppError({
        statusCode: 503,
        code: 'SERVICE_UNAVAILABLE',
        message: 'Database is not configured. Set DATABASE_URL to use WH-01 endpoints.',
      });
    }
    return this.pool;
  }

  public async listWarehouses(query: WarehouseListQuery, allowedWarehouseIds?: string[]) {
    return this.repo.listWarehouses(this.requirePool(), query, allowedWarehouseIds);
  }

  public async getWarehouse(id: string): Promise<Warehouse> {
    const wh = await this.repo.getWarehouseById(this.requirePool(), id);
    if (!wh) {
      throw new AppError({ statusCode: 404, code: 'NOT_FOUND', message: 'Warehouse not found.' });
    }
    return wh;
  }

  public async createWarehouse(
    input: CreateWarehouseInput,
    actor: AuditActorContext,
  ): Promise<Warehouse> {
    const pool = this.requirePool();
    if (!isValidIanaTimeZone(input.timezone)) {
      throw new AppError({
        statusCode: 400,
        code: 'VALIDATION_ERROR',
        message: `Invalid warehouse timezone: ${input.timezone}`,
      });
    }
    return withTransaction(pool, async (tx) => {
      const created = await this.repo.insertWarehouse(tx, {
        code: input.code,
        name: input.name,
        warehouseType: input.warehouseType,
        status: input.activateImmediately ? 'active' : 'draft',
        timezone: input.timezone,
        workingDays: input.workingDays,
        shifts: enrichWarehouseShifts(input.shifts),
        addressLine1: input.addressLine1,
        addressLine2: input.addressLine2 ?? null,
        city: input.city,
        state: input.state,
        postalCode: input.postalCode,
        country: input.country,
        dockCount: input.dockCount,
        ...(input.description !== undefined ? { description: input.description } : {}),
        ...(input.gln !== undefined ? { gln: input.gln } : {}),
        ...(input.contactName !== undefined ? { contactName: input.contactName } : {}),
        ...(input.contactEmail !== undefined ? { contactEmail: input.contactEmail } : {}),
        ...(input.contactPhone !== undefined ? { contactPhone: input.contactPhone } : {}),
      });

      await this.repo.insertAuditLog(tx, {
        entityType: 'warehouse',
        entityId: created.id,
        warehouseId: created.id,
        action: 'create',
        actorId: actor.actorId,
        actorRole: actor.actorRole,
        sourceSystem: 'web_api',
        requestId: actor.requestId,
        previousValue: null,
        newValue: created as unknown as Record<string, unknown>,
        reason: null,
      });
      return created;
    });
  }

  public async updateWarehouse(
    id: string,
    input: UpdateWarehouseInput,
    actor: AuditActorContext,
  ): Promise<Warehouse> {
    const pool = this.requirePool();
    if (input.timezone !== undefined && !isValidIanaTimeZone(input.timezone)) {
      throw new AppError({
        statusCode: 400,
        code: 'VALIDATION_ERROR',
        message: `Invalid warehouse timezone: ${input.timezone}`,
      });
    }
    const normalizedInput: UpdateWarehouseInput = input.shifts
      ? { ...input, shifts: enrichWarehouseShifts(input.shifts) }
      : input;
    return withTransaction(pool, async (tx) => {
      const existing = await this.repo.getWarehouseById(tx, id);
      if (!existing) {
        throw new AppError({ statusCode: 404, code: 'NOT_FOUND', message: 'Warehouse not found.' });
      }
      const updated = (await this.repo.updateWarehouse(tx, id, normalizedInput))!;
      await this.repo.insertAuditLog(tx, {
        entityType: 'warehouse',
        entityId: id,
        warehouseId: id,
        action: 'update',
        actorId: actor.actorId,
        actorRole: actor.actorRole,
        sourceSystem: 'web_api',
        requestId: actor.requestId,
        previousValue: existing as unknown as Record<string, unknown>,
        newValue: updated as unknown as Record<string, unknown>,
        reason: null,
      });
      return updated;
    });
  }

  public async changeWarehouseStatus(
    id: string,
    input: WarehouseStatusChangeInput,
    actor: AuditActorContext,
  ): Promise<Warehouse> {
    const pool = this.requirePool();
    return withTransaction(pool, async (tx) => {
      const existing = await this.repo.getWarehouseById(tx, id);
      if (!existing) {
        throw new AppError({ statusCode: 404, code: 'NOT_FOUND', message: 'Warehouse not found.' });
      }
      if (input.status === 'active' && existing.status === 'draft') {
        const readiness = await this.computeWarehouseReadiness(pool, existing);
        if (!readiness.canActivate) {
          const blockers = readiness.issues
            .filter((i) => i.severity === 'blocking')
            .map((i) => i.message)
            .join(' ');
          throw new AppError({
            statusCode: 409,
            code: 'CONFLICT',
            message: `Cannot activate warehouse until readiness blockers are resolved: ${blockers}`,
          });
        }
      }
      if (input.status === 'inactive') {
        const activeLocs = await this.repo.listLocations(tx, id, {
          page: 1,
          pageSize: 1,
          sortDir: 'asc',
          status: 'active',
        });
        if (activeLocs.totalItems > 0) {
          throw new AppError({
            statusCode: 409,
            code: 'CONFLICT',
            message: 'Cannot deactivate warehouse while active locations exist.',
          });
        }
        try {
          const stockRes = await pool.query<{ cnt: string }>(
            `SELECT COUNT(*)::text AS cnt FROM inventory_balances WHERE warehouse_id = $1 AND (on_hand_qty_base > 0 OR reserved_qty_base > 0)`,
            [id],
          );
          if (Number(stockRes.rows[0]?.cnt ?? 0) > 0) {
            throw new AppError({
              statusCode: 409,
              code: 'CONFLICT',
              message: 'Cannot deactivate warehouse while active or reserved inventory exists.',
            });
          }
        } catch (err) {
          if (err instanceof AppError) throw err;
          const pgCode = (err as { code?: string })?.code;
          const msg = err instanceof Error ? err.message : '';
          if (pgCode !== '42P01' && !msg.includes('does not exist')) throw err;
        }
      }
      if (input.status === 'maintenance' && input.maintenanceUntil) {
        const untilMs = new Date(input.maintenanceUntil).getTime();
        if (Number.isNaN(untilMs) || untilMs <= Date.now()) {
          throw new AppError({
            statusCode: 400,
            code: 'VALIDATION_ERROR',
            message: 'Maintenance end time must be in the future.',
          });
        }
      }
      const updateFields: Record<string, unknown> =
        input.status === 'maintenance'
          ? {
              status: input.status,
              maintenanceUntil: input.maintenanceUntil ?? null,
              maintenanceReason: input.reason,
            }
          : {
              status: input.status,
              clearMaintenance: true,
            };
      const updated = (await this.repo.updateWarehouse(tx, id, updateFields))!;
      await this.repo.insertAuditLog(tx, {
        entityType: 'warehouse',
        entityId: id,
        warehouseId: id,
        action: 'status_change',
        actorId: actor.actorId,
        actorRole: actor.actorRole,
        sourceSystem: 'web_api',
        requestId: actor.requestId,
        previousValue: {
          status: existing.status,
          maintenanceUntil: existing.maintenanceUntil ?? null,
        },
        newValue: {
          status: updated.status,
          maintenanceUntil: updated.maintenanceUntil ?? null,
        },
        reason: input.reason,
      });
      return updated;
    });
  }

  public async listZones(warehouseId: string): Promise<Zone[]> {
    await this.getWarehouse(warehouseId);
    return this.repo.listZones(this.requirePool(), warehouseId);
  }

  public async createZone(
    warehouseId: string,
    input: CreateZoneInput,
    actor: AuditActorContext,
  ): Promise<Zone> {
    const pool = this.requirePool();
    return withTransaction(pool, async (tx) => {
      const wh = await this.repo.getWarehouseById(tx, warehouseId);
      if (!wh) {
        throw new AppError({ statusCode: 404, code: 'NOT_FOUND', message: 'Warehouse not found.' });
      }
      const created = await this.repo.insertZone(tx, {
        warehouseId,
        code: input.code,
        name: input.name,
        environmentType: input.environmentType,
        hazardClass: input.hazardClass,
        clientAllocationMode: input.clientAllocationMode,
        defaultClientId: input.defaultClientId ?? null,
        status: 'active',
        blockReason: null,
        ...(input.zoneGroup !== undefined ? { zoneGroup: input.zoneGroup } : {}),
        ...(input.operationalPurpose !== undefined ? { operationalPurpose: input.operationalPurpose } : {}),
        ...(input.description !== undefined ? { description: input.description } : {}),
      });
      await this.repo.insertAuditLog(tx, {
        entityType: 'zone',
        entityId: created.id,
        warehouseId,
        action: 'create',
        actorId: actor.actorId,
        actorRole: actor.actorRole,
        sourceSystem: 'web_api',
        requestId: actor.requestId,
        previousValue: null,
        newValue: created as unknown as Record<string, unknown>,
        reason: null,
      });
      return created;
    });
  }

  public async updateZone(
    warehouseId: string,
    zoneId: string,
    input: UpdateZoneInput,
    actor: AuditActorContext,
  ): Promise<Zone> {
    const pool = this.requirePool();
    return withTransaction(pool, async (tx) => {
      const existing = await this.repo.getZoneById(tx, warehouseId, zoneId);
      if (!existing) {
        throw new AppError({ statusCode: 404, code: 'NOT_FOUND', message: 'Zone not found.' });
      }
      const updated = (await this.repo.updateZone(tx, warehouseId, zoneId, input))!;
      await this.repo.insertAuditLog(tx, {
        entityType: 'zone',
        entityId: zoneId,
        warehouseId,
        action: 'update',
        actorId: actor.actorId,
        actorRole: actor.actorRole,
        sourceSystem: 'web_api',
        requestId: actor.requestId,
        previousValue: existing as unknown as Record<string, unknown>,
        newValue: updated as unknown as Record<string, unknown>,
        reason: null,
      });
      return updated;
    });
  }

  public async changeZoneStatus(
    warehouseId: string,
    zoneId: string,
    input: ZoneStatusChangeInput,
    actor: AuditActorContext,
  ): Promise<Zone> {
    const pool = this.requirePool();
    return withTransaction(pool, async (tx) => {
      const existing = await this.repo.getZoneById(tx, warehouseId, zoneId);
      if (!existing) {
        throw new AppError({ statusCode: 404, code: 'NOT_FOUND', message: 'Zone not found.' });
      }
      const updated = (await this.repo.updateZone(tx, warehouseId, zoneId, {
        status: input.status,
        blockReason: input.status === 'active' ? null : input.reason,
      }))!;
      await this.repo.insertAuditLog(tx, {
        entityType: 'zone',
        entityId: zoneId,
        warehouseId,
        action: 'status_change',
        actorId: actor.actorId,
        actorRole: actor.actorRole,
        sourceSystem: 'web_api',
        requestId: actor.requestId,
        previousValue: { status: existing.status },
        newValue: { status: updated.status },
        reason: input.reason,
      });
      return updated;
    });
  }

  public async listLocations(warehouseId: string, query: LocationListQuery) {
    await this.getWarehouse(warehouseId);
    return this.repo.listLocations(this.requirePool(), warehouseId, query);
  }

  private async validateParentHierarchy(
    db: SqlQueryable,
    warehouseId: string,
    zoneId: string,
    levelType: LocationLevelType,
    parentLocationId: string | null,
    selfLocationId?: string,
  ): Promise<Location | null> {
    const permittedParents = PERMITTED_PARENT_LEVELS[levelType];

    if (!parentLocationId) {
      if (!permittedParents.includes(null)) {
        throw new AppError({
          statusCode: 400,
          code: 'VALIDATION_ERROR',
          message: `Level type "${levelType}" requires a parent location of type: ${permittedParents.join(', ')}.`,
        });
      }
      return null;
    }

    if (selfLocationId && parentLocationId === selfLocationId) {
      throw new AppError({
        statusCode: 409,
        code: 'CONFLICT',
        message: 'A location cannot be its own parent.',
      });
    }

    const parent = await this.repo.getLocationById(db, warehouseId, parentLocationId);
    if (!parent) {
      throw new AppError({
        statusCode: 404,
        code: 'NOT_FOUND',
        message: 'Parent location not found in this warehouse.',
      });
    }
    if (parent.zoneId !== zoneId) {
      throw new AppError({
        statusCode: 409,
        code: 'CONFLICT',
        message: 'Parent location must belong to the same zone.',
      });
    }
    if (parent.isLeafStorable) {
      throw new AppError({
        statusCode: 409,
        code: 'CONFLICT',
        message: `Storable leaf location "${parent.locationCode}" (${parent.levelType}) cannot have child locations.`,
      });
    }
    if (!permittedParents.includes(parent.levelType)) {
      throw new AppError({
        statusCode: 400,
        code: 'VALIDATION_ERROR',
        message: `Level type "${levelType}" cannot be placed under parent level "${parent.levelType}".`,
      });
    }

    // Multi-hop cycle guard when reparenting an existing location
    if (selfLocationId) {
      let cursorId: string | null = parent.parentLocationId;
      let hops = 0;
      while (cursorId && hops < 16) {
        if (cursorId === selfLocationId) {
          throw new AppError({
            statusCode: 409,
            code: 'CONFLICT',
            message: 'Circular parent-child location hierarchy detected.',
          });
        }
        const ancestor = await this.repo.getLocationById(db, warehouseId, cursorId);
        cursorId = ancestor?.parentLocationId ?? null;
        hops += 1;
      }
    }

    return parent;
  }

  private validateClientOwnershipConflict(
    zone: Zone,
    overrideMode: Location['clientAllocationOverride'],
    overrideClientId: string | null,
  ): void {
    if (
      zone.clientAllocationMode === 'dedicated' &&
      overrideMode === 'dedicated' &&
      overrideClientId &&
      zone.defaultClientId &&
      overrideClientId !== zone.defaultClientId
    ) {
      throw new AppError({
        statusCode: 409,
        code: 'CONFLICT',
        message: `Zone "${zone.code}" is dedicated to client "${zone.defaultClientId}" and cannot host a location dedicated to "${overrideClientId}".`,
      });
    }
  }

  public async createLocation(
    warehouseId: string,
    input: CreateLocationInput,
    actor: AuditActorContext,
  ): Promise<Location> {
    const pool = this.requirePool();
    return withTransaction(pool, async (tx) => {
      const wh = await this.repo.getWarehouseById(tx, warehouseId);
      if (!wh) {
        throw new AppError({ statusCode: 404, code: 'NOT_FOUND', message: 'Warehouse not found.' });
      }
      const zone = await this.repo.getZoneById(tx, warehouseId, input.zoneId);
      if (!zone) {
        throw new AppError({
          statusCode: 404,
          code: 'NOT_FOUND',
          message: 'Zone not found in this warehouse.',
        });
      }

      const parentId = input.parentLocationId ?? null;
      const parent = await this.validateParentHierarchy(tx, warehouseId, zone.id, input.levelType, parentId);
      if (parent && !input.locationCode.startsWith(`${parent.locationCode}-`)) {
        throw new AppError({
          statusCode: 400,
          code: 'VALIDATION_ERROR',
          message: `Child location code "${input.locationCode}" must start with parent location code "${parent.locationCode}-".`,
        });
      }
      this.validateClientOwnershipConflict(
        zone,
        input.clientAllocationOverride,
        input.overrideClientId ?? null,
      );

      const isStructural = STRUCTURAL_LEVEL_TYPES.includes(input.levelType);
      const barcodeValue = input.barcodeValue ?? input.locationCode;
      const qrPayload = `LOC:${wh.code}:${input.locationCode}`;
      const cap = input.capacity;

      const isStorageLike = input.locationType === 'storage' || input.locationType === 'picking';
      const created = await this.repo.insertLocation(tx, {
        warehouseId,
        zoneId: zone.id,
        parentLocationId: parentId,
        locationCode: input.locationCode,
        barcodeValue,
        qrPayload,
        levelType: input.levelType,
        locationType: input.locationType,
        isLeafStorable: !isStructural,
        isPutawayEligible: input.isPutawayEligible ?? (!isStructural && isStorageLike),
        isPickingEligible: input.isPickingEligible ?? (!isStructural && isStorageLike),
        isReplenishmentEligible: input.isReplenishmentEligible ?? (!isStructural && isStorageLike),
        isReceivingEligible:
          input.isReceivingEligible ??
          (!isStructural && (input.locationType === 'receiving' || input.locationType === 'dock')),
        isDispatchEligible:
          input.isDispatchEligible ??
          (!isStructural && (input.locationType === 'dispatch' || input.locationType === 'staging')),
        capacityEnforcement: cap?.capacityEnforcement ?? (isStructural ? 'none' : 'advisory'),
        maxWeight: cap?.maxWeight ?? null,
        weightUnit: cap?.weightUnit ?? null,
        maxVolume: cap?.maxVolume ?? null,
        volumeUnit: cap?.volumeUnit ?? null,
        maxUnits: cap?.maxUnits ?? null,
        unitOfMeasure: cap?.unitOfMeasure ?? null,
        lengthVal: cap?.lengthVal ?? null,
        widthVal: cap?.widthVal ?? null,
        heightVal: cap?.heightVal ?? null,
        dimensionUnit: cap?.dimensionUnit ?? null,
        clientAllocationOverride: input.clientAllocationOverride,
        overrideClientId: input.overrideClientId ?? null,
        status: 'active',
        blockReason: null,
        ...(input.buildingCode !== undefined ? { buildingCode: input.buildingCode } : {}),
        ...(input.floorCode !== undefined ? { floorCode: input.floorCode } : {}),
        ...(input.gln !== undefined ? { gln: input.gln } : {}),
      });

      await this.repo.insertAuditLog(tx, {
        entityType: 'location',
        entityId: created.id,
        warehouseId,
        action: 'create',
        actorId: actor.actorId,
        actorRole: actor.actorRole,
        sourceSystem: 'web_api',
        requestId: actor.requestId,
        previousValue: null,
        newValue: created as unknown as Record<string, unknown>,
        reason: null,
      });

      return created;
    });
  }

  public async updateLocation(
    warehouseId: string,
    locationId: string,
    input: UpdateLocationInput,
    actor: AuditActorContext,
  ): Promise<Location> {
    const pool = this.requirePool();
    return withTransaction(pool, async (tx) => {
      const existing = await this.repo.getLocationById(tx, warehouseId, locationId);
      if (!existing) {
        throw new AppError({ statusCode: 404, code: 'NOT_FOUND', message: 'Location not found.' });
      }
      const zone = (await this.repo.getZoneById(tx, warehouseId, existing.zoneId))!;

      if (input.parentLocationId !== undefined && input.parentLocationId !== existing.parentLocationId) {
        const childCount = await this.repo.countChildLocations(tx, locationId);
        if (childCount > 0) {
          throw new AppError({
            statusCode: 409,
            code: 'CONFLICT',
            message: 'Cannot reparent a location that has child locations.',
          });
        }
        await this.validateParentHierarchy(
          tx,
          warehouseId,
          existing.zoneId,
          existing.levelType,
          input.parentLocationId ?? null,
          locationId,
        );
      }

      if (input.clientAllocationOverride !== undefined) {
        this.validateClientOwnershipConflict(
          zone,
          input.clientAllocationOverride,
          input.overrideClientId ?? null,
        );
      }

      const cap = input.capacity;
      const updated = (await this.repo.updateLocation(tx, warehouseId, locationId, {
        ...(input.parentLocationId !== undefined ? { parentLocationId: input.parentLocationId } : {}),
        ...(input.barcodeValue !== undefined ? { barcodeValue: input.barcodeValue } : {}),
        ...(input.locationType !== undefined ? { locationType: input.locationType } : {}),
        ...(input.isPutawayEligible !== undefined ? { isPutawayEligible: input.isPutawayEligible } : {}),
        ...(input.isPickingEligible !== undefined ? { isPickingEligible: input.isPickingEligible } : {}),
        ...(input.isReplenishmentEligible !== undefined
          ? { isReplenishmentEligible: input.isReplenishmentEligible }
          : {}),
        ...(input.isReceivingEligible !== undefined
          ? { isReceivingEligible: input.isReceivingEligible }
          : {}),
        ...(input.isDispatchEligible !== undefined ? { isDispatchEligible: input.isDispatchEligible } : {}),
        ...(cap
          ? {
              capacityEnforcement: cap.capacityEnforcement,
              maxWeight: cap.maxWeight ?? null,
              weightUnit: cap.weightUnit ?? null,
              maxVolume: cap.maxVolume ?? null,
              volumeUnit: cap.volumeUnit ?? null,
              maxUnits: cap.maxUnits ?? null,
              unitOfMeasure: cap.unitOfMeasure ?? null,
              lengthVal: cap.lengthVal ?? null,
              widthVal: cap.widthVal ?? null,
              heightVal: cap.heightVal ?? null,
              dimensionUnit: cap.dimensionUnit ?? null,
            }
          : {}),
        ...(input.clientAllocationOverride !== undefined
          ? {
              clientAllocationOverride: input.clientAllocationOverride,
              overrideClientId: input.overrideClientId ?? null,
            }
          : {}),
      }))!;

      await this.repo.insertAuditLog(tx, {
        entityType: 'location',
        entityId: locationId,
        warehouseId,
        action: cap ? 'capacity_update' : 'update',
        actorId: actor.actorId,
        actorRole: actor.actorRole,
        sourceSystem: 'web_api',
        requestId: actor.requestId,
        previousValue: existing as unknown as Record<string, unknown>,
        newValue: updated as unknown as Record<string, unknown>,
        reason: input.capacityChangeReason ?? null,
      });

      return updated;
    });
  }

  public async changeLocationStatus(
    warehouseId: string,
    locationId: string,
    input: LocationStatusChangeInput,
    actor: AuditActorContext,
  ): Promise<Location> {
    const pool = this.requirePool();
    return withTransaction(pool, async (tx) => {
      const existing = await this.repo.getLocationById(tx, warehouseId, locationId);
      if (!existing) {
        throw new AppError({ statusCode: 404, code: 'NOT_FOUND', message: 'Location not found.' });
      }
      if (input.status === 'inactive') {
        const childCount = await this.repo.countChildLocations(tx, locationId);
        if (childCount > 0) {
          throw new AppError({
            statusCode: 409,
            code: 'CONFLICT',
            message: 'Cannot deactivate a structural location while child locations exist.',
          });
        }
        try {
          const stockRes = await pool.query<{ cnt: string }>(
            `SELECT COUNT(*)::text AS cnt FROM inventory_balances WHERE location_id = $1 AND (on_hand_qty_base > 0 OR reserved_qty_base > 0)`,
            [locationId],
          );
          if (Number(stockRes.rows[0]?.cnt ?? 0) > 0) {
            throw new AppError({
              statusCode: 409,
              code: 'CONFLICT',
              message: 'Cannot deactivate location while active or reserved stock exists. Block the location instead.',
            });
          }
        } catch (err) {
          if (err instanceof AppError) throw err;
          const pgCode = (err as { code?: string })?.code;
          const msg = err instanceof Error ? err.message : '';
          if (pgCode !== '42P01' && !msg.includes('does not exist')) throw err;
        }
      }
      const updated = (await this.repo.updateLocation(tx, warehouseId, locationId, {
        status: input.status,
        blockReason: input.status === 'active' ? null : input.reason,
      }))!;

      await this.repo.insertAuditLog(tx, {
        entityType: 'location',
        entityId: locationId,
        warehouseId,
        action: 'status_change',
        actorId: actor.actorId,
        actorRole: actor.actorRole,
        sourceSystem: 'web_api',
        requestId: actor.requestId,
        previousValue: { status: existing.status },
        newValue: { status: updated.status },
        reason: input.reason,
      });

      return updated;
    });
  }

  public async previewBulkLocations(
    warehouseId: string,
    input: BulkLocationPreviewInput,
  ): Promise<BulkLocationPreviewResult> {
    const pool = this.requirePool();
    if (input.rangeEnd < input.rangeStart) {
      throw new AppError({
        statusCode: 400,
        code: 'VALIDATION_ERROR',
        message: 'rangeEnd must be greater than or equal to rangeStart.',
      });
    }
    const count = input.rangeEnd - input.rangeStart + 1;
    if (count > 500) {
      throw new AppError({
        statusCode: 400,
        code: 'VALIDATION_ERROR',
        message: 'Bulk generation is capped at 500 locations per batch.',
      });
    }

    const wh = await this.repo.getWarehouseById(pool, warehouseId);
    if (!wh) {
      throw new AppError({ statusCode: 404, code: 'NOT_FOUND', message: 'Warehouse not found.' });
    }
    const zone = await this.repo.getZoneById(pool, warehouseId, input.zoneId);
    if (!zone) {
      throw new AppError({
        statusCode: 404,
        code: 'NOT_FOUND',
        message: 'Zone not found in this warehouse.',
      });
    }

    const parent = await this.validateParentHierarchy(
      pool,
      warehouseId,
      zone.id,
      input.levelType,
      input.parentLocationId ?? null,
    );
    if (parent && !input.prefix.startsWith(`${parent.locationCode}-`)) {
      throw new AppError({
        statusCode: 400,
        code: 'VALIDATION_ERROR',
        message: `Bulk location prefix "${input.prefix}" must start with parent location code "${parent.locationCode}-".`,
      });
    }

    const candidateCodes: string[] = [];
    for (let i = input.rangeStart; i <= input.rangeEnd; i += 1) {
      const suffix = String(i).padStart(input.padWidth, '0');
      candidateCodes.push(`${input.prefix}${suffix}`);
    }

    const existing = await this.repo.findExistingLocationCodes(pool, warehouseId, candidateCodes);
    const items = candidateCodes.map((code) => {
      const conflict = existing.has(code);
      return {
        locationCode: code,
        barcodeValue: code,
        qrPayload: `LOC:${wh.code}:${code}`,
        conflict,
        conflictReason: conflict ? 'Location code or barcode already exists' : null,
      };
    });

    return {
      totalCount: items.length,
      conflictCount: items.filter((i) => i.conflict).length,
      items,
    };
  }

  public async bulkCreateLocations(
    warehouseId: string,
    input: BulkLocationCreateInput,
    actor: AuditActorContext,
  ): Promise<{ createdCount: number; skippedCount: number; locations: Location[] }> {
    const preview = await this.previewBulkLocations(warehouseId, input);
    if (preview.conflictCount > 0 && !input.skipConflicts) {
      throw new AppError({
        statusCode: 409,
        code: 'CONFLICT',
        message: `${preview.conflictCount} generated location code(s) already exist. Enable skipConflicts or adjust the range.`,
      });
    }

    const pool = this.requirePool();
    return withTransaction(pool, async (tx) => {
      const isStructural = STRUCTURAL_LEVEL_TYPES.includes(input.levelType);
      const isQuarantine = input.locationType === 'quarantine';
      const cap = input.capacity;
      const createdLocations: Location[] = [];
      let skippedCount = 0;

      for (const item of preview.items) {
        if (item.conflict) {
          skippedCount += 1;
          continue;
        }
        const loc = await this.repo.insertLocation(tx, {
          warehouseId,
          zoneId: input.zoneId,
          parentLocationId: input.parentLocationId ?? null,
          locationCode: item.locationCode,
          barcodeValue: item.barcodeValue,
          qrPayload: item.qrPayload,
          levelType: input.levelType,
          locationType: input.locationType,
          isLeafStorable: !isStructural,
          isPutawayEligible: !isStructural,
          isPickingEligible: !(isStructural || isQuarantine),
          isReplenishmentEligible: !(isStructural || isQuarantine),
          isReceivingEligible: input.locationType === 'receiving' || input.locationType === 'dock',
          isDispatchEligible: input.locationType === 'dispatch' || input.locationType === 'staging',
          capacityEnforcement: cap?.capacityEnforcement ?? (isStructural ? 'none' : 'advisory'),
          maxWeight: cap?.maxWeight ?? null,
          weightUnit: cap?.weightUnit ?? null,
          maxVolume: cap?.maxVolume ?? null,
          volumeUnit: cap?.volumeUnit ?? null,
          maxUnits: cap?.maxUnits ?? null,
          unitOfMeasure: cap?.unitOfMeasure ?? null,
          lengthVal: cap?.lengthVal ?? null,
          widthVal: cap?.widthVal ?? null,
          heightVal: cap?.heightVal ?? null,
          dimensionUnit: cap?.dimensionUnit ?? null,
          clientAllocationOverride: 'inherit',
          overrideClientId: null,
          status: 'active',
          blockReason: null,
        });
        createdLocations.push(loc);
      }

      if (createdLocations.length > 0) {
        await this.repo.insertAuditLog(tx, {
          entityType: 'location',
          entityId: createdLocations[0]!.id,
          warehouseId,
          action: 'bulk_generate',
          actorId: actor.actorId,
          actorRole: actor.actorRole,
          sourceSystem: 'web_api',
          requestId: actor.requestId,
          previousValue: null,
          newValue: {
            createdCount: createdLocations.length,
            skippedCount,
            prefix: input.prefix,
            rangeStart: input.rangeStart,
            rangeEnd: input.rangeEnd,
          },
          reason: null,
        });
      }

      return {
        createdCount: createdLocations.length,
        skippedCount,
        locations: createdLocations,
      };
    });
  }

  public async computeWarehouseReadiness(
    db: SqlQueryable,
    wh: Warehouse,
  ): Promise<WarehouseReadinessReport> {
    const zones = await this.repo.listZones(db, wh.id);
    const activeZones = zones.filter((z) => z.status === 'active');
    const locsRes = await this.repo.listLocations(db, wh.id, {
      page: 1,
      pageSize: 500,
      sortDir: 'asc',
    });
    const activeLocs = locsRes.items.filter((l) => l.status === 'active');
    const storableLocs = activeLocs.filter((l) => l.isLeafStorable);
    const hasReceivingArea = activeLocs.some((l) => l.isReceivingEligible);
    const hasDispatchArea = activeLocs.some((l) => l.isDispatchEligible);
    const hasCapacityConfigured = storableLocs.some(
      (l) => l.maxWeight !== null || l.maxVolume !== null || l.maxUnits !== null,
    );

    const issues: WarehouseReadinessIssue[] = [];

    const identityOk = Boolean(wh.code && wh.name && wh.warehouseType);
    if (!identityOk) {
      issues.push({
        code: 'IDENTITY_INCOMPLETE',
        category: 'identity',
        severity: 'blocking',
        message: 'Warehouse code, name, or type is incomplete.',
        whyItMatters: 'Every warehouse requires a unique code, name, and operational type.',
        affectedWorkflow: 'all',
        recommendedCorrection: 'Complete warehouse code, name, and type.',
      });
    }

    const addressOk = Boolean(
      wh.addressLine1 &&
        wh.city &&
        wh.state &&
        wh.postalCode &&
        wh.country &&
        wh.timezone &&
        wh.workingDays.length > 0 &&
        wh.shifts.length > 0,
    );
    if (!addressOk) {
      issues.push({
        code: 'ADDRESS_OR_CALENDAR_INCOMPLETE',
        category: 'address_config',
        severity: 'blocking',
        message: 'Physical address, timezone, working days, or shift calendar is incomplete.',
        whyItMatters: 'Cutoffs, SLAs, and carrier dispatch require a valid address and working calendar.',
        affectedWorkflow: 'receiving,dispatch,labour',
        recommendedCorrection: 'Provide physical address, IANA timezone, working days, and at least one shift.',
      });
    }

    const zonesOk = activeZones.length > 0;
    if (!zonesOk) {
      issues.push({
        code: 'NO_ACTIVE_ZONES',
        category: 'zones',
        severity: 'blocking',
        message: 'No active zones are configured for this warehouse.',
        whyItMatters: 'All locations and environmental/hazard policies are organized under zones.',
        affectedWorkflow: 'putaway,inventory,picking',
        recommendedCorrection: 'Create at least one active zone before activating this warehouse.',
      });
    }

    const locationsOk = storableLocs.length > 0;
    if (!locationsOk) {
      issues.push({
        code: 'NO_STORABLE_LOCATIONS',
        category: 'locations',
        severity: 'blocking',
        message: 'No active storable locations (bins, floor bays, docks, or staging bays) exist.',
        whyItMatters: 'Inbound receiving and putaway cannot place stock without at least one active storable location.',
        affectedWorkflow: 'receiving,putaway,inventory',
        recommendedCorrection: 'Create locations manually or via the Multi-Tier Location Generator.',
      });
    }

    const operationalAreasOk = hasReceivingArea && hasDispatchArea;
    if (!hasReceivingArea) {
      issues.push({
        code: 'NO_RECEIVING_AREA',
        category: 'operational_areas',
        severity: 'warning',
        message: 'No active receiving or dock location is configured.',
        whyItMatters: 'WH-04 inbound receipts use receiving/dock locations for staging.',
        affectedWorkflow: 'receiving',
        recommendedCorrection: 'Add a Dock or Receiving Bay location with receiving eligibility.',
      });
    }
    if (!hasDispatchArea) {
      issues.push({
        code: 'NO_DISPATCH_AREA',
        category: 'operational_areas',
        severity: 'warning',
        message: 'No active dispatch or staging bay is configured.',
        whyItMatters: 'WH-11 outbound dispatch uses staging/dispatch locations for loading.',
        affectedWorkflow: 'dispatch',
        recommendedCorrection: 'Add a Staging Bay or Dispatch location with dispatch eligibility.',
      });
    }

    if (!hasCapacityConfigured && storableLocs.length > 0) {
      issues.push({
        code: 'CAPACITY_NOT_CONFIGURED',
        category: 'capacity',
        severity: 'informational',
        message: 'No physical weight, volume, or unit limits are set on storable locations.',
        whyItMatters: 'Strict capacity checks during putaway require location weight/volume/unit limits.',
        affectedWorkflow: 'putaway',
        recommendedCorrection: 'Configure maxWeight, maxVolume, or maxUnits on storage bins where known.',
      });
    }

    if (!wh.gln) {
      issues.push({
        code: 'GLN_NOT_RECORDED',
        category: 'identification',
        severity: 'informational',
        message: 'Optional GS1 Global Location Number (GLN) is not recorded.',
        whyItMatters: 'External EDI/GS1 partner integrations can use an officially assigned 13-digit GLN.',
        affectedWorkflow: 'integrations',
        recommendedCorrection: 'Enter an officially assigned GLN if required by trading partners (optional).',
      });
    }

    let clientAllocationOk = true;
    if (wh.warehouseType === '3pl_multi_client') {
      try {
        const allocRes = await db.query<{ cnt: string }>(
          `SELECT COUNT(*)::text AS cnt FROM client_warehouse_allocations WHERE warehouse_id = $1 AND is_active = true`,
          [wh.id],
        );
        if (Number(allocRes.rows[0]?.cnt ?? 0) === 0) {
          clientAllocationOk = false;
          issues.push({
            code: 'NO_CLIENT_ALLOCATIONS',
            category: 'client_allocation',
            severity: 'informational',
            message: 'No active 3PL client allocations are linked to this warehouse yet.',
            whyItMatters: 'Clients must be allocated in WH-02 before receiving or storing client inventory.',
            affectedWorkflow: 'receiving,inventory',
            recommendedCorrection: 'Allocate one or more clients to this warehouse in WH-02.',
          });
        }
      } catch {
        // client_warehouse_allocations may not exist in minimal 0001-only test harness
      }
    }

    const blockingCount = issues.filter((i) => i.severity === 'blocking').length;
    const warningCount = issues.filter((i) => i.severity === 'warning').length;
    const informationalCount = issues.filter((i) => i.severity === 'informational').length;

    return {
      warehouseId: wh.id,
      warehouseCode: wh.code,
      status: wh.status,
      canActivate: blockingCount === 0,
      blockingCount,
      warningCount,
      informationalCount,
      categories: {
        identity: identityOk,
        addressConfig: addressOk,
        zones: zonesOk,
        locations: locationsOk,
        operationalAreas: operationalAreasOk,
        capacity: hasCapacityConfigured,
        identification: Boolean(wh.gln),
        clientAllocation: clientAllocationOk,
      },
      issues,
    };
  }

  public async getWarehouseReadiness(warehouseId: string): Promise<WarehouseReadinessReport> {
    const pool = this.requirePool();
    const wh = await this.getWarehouse(warehouseId);
    return this.computeWarehouseReadiness(pool, wh);
  }

  private buildMultiTierPlan(input: MultiTierLocationPreviewInput) {
    if (input.aisleEnd < input.aisleStart) {
      throw new AppError({
        statusCode: 400,
        code: 'VALIDATION_ERROR',
        message: 'aisleEnd must be greater than or equal to aisleStart.',
      });
    }
    const aisleCount = input.aisleEnd - input.aisleStart + 1;
    const totalBins = aisleCount * input.rackCount * input.shelfCount * input.binCount;
    if (totalBins > 500) {
      throw new AppError({
        statusCode: 400,
        code: 'VALIDATION_ERROR',
        message: `Multi-tier generation is capped at 500 leaf bins per batch (requested ${totalBins}).`,
      });
    }

    const sep = input.separator;
    const pad = (n: number) => String(n).padStart(input.padWidth, '0');
    const nodes: Array<{
      code: string;
      levelType: LocationLevelType;
      parentCode: string | null;
    }> = [];

    for (let a = input.aisleStart; a <= input.aisleEnd; a += 1) {
      const aisleCode = `${input.aislePrefix}${pad(a)}`;
      nodes.push({ code: aisleCode, levelType: 'aisle', parentCode: null });
      for (let r = 1; r <= input.rackCount; r += 1) {
        const rackCode = `${aisleCode}${sep}${input.rackPrefix}${pad(r)}`;
        nodes.push({ code: rackCode, levelType: 'rack', parentCode: aisleCode });
        for (let s = 1; s <= input.shelfCount; s += 1) {
          const shelfCode = `${rackCode}${sep}${input.shelfPrefix}${pad(s)}`;
          nodes.push({ code: shelfCode, levelType: 'shelf', parentCode: rackCode });
          for (let b = 1; b <= input.binCount; b += 1) {
            const binCode = `${shelfCode}${sep}${input.binPrefix}${pad(b)}`;
            nodes.push({ code: binCode, levelType: 'bin', parentCode: shelfCode });
          }
        }
      }
    }

    return {
      aisleCount,
      rackCount: aisleCount * input.rackCount,
      shelfCount: aisleCount * input.rackCount * input.shelfCount,
      binCount: totalBins,
      nodes,
    };
  }

  public async previewMultiTierLocations(
    warehouseId: string,
    input: MultiTierLocationPreviewInput,
  ): Promise<MultiTierLocationPreviewResult> {
    const pool = this.requirePool();
    const wh = await this.repo.getWarehouseById(pool, warehouseId);
    if (!wh) {
      throw new AppError({ statusCode: 404, code: 'NOT_FOUND', message: 'Warehouse not found.' });
    }
    const zone = await this.repo.getZoneById(pool, warehouseId, input.zoneId);
    if (!zone) {
      throw new AppError({ statusCode: 404, code: 'NOT_FOUND', message: 'Zone not found in this warehouse.' });
    }

    const plan = this.buildMultiTierPlan(input);
    const allCodes = plan.nodes.map((n) => n.code);
    const existing = await this.repo.findExistingLocationCodes(pool, warehouseId, allCodes);
    const conflictingCodes = allCodes.filter((c) => existing.has(c));

    return {
      aisleCount: plan.aisleCount,
      rackCount: plan.rackCount,
      shelfCount: plan.shelfCount,
      binCount: plan.binCount,
      totalLocations: plan.nodes.length,
      conflictCount: conflictingCodes.length,
      sampleCodes: plan.nodes.filter((n) => n.levelType === 'bin').slice(0, 8).map((n) => n.code),
      conflictingCodes: conflictingCodes.slice(0, 20),
    };
  }

  public async createMultiTierLocations(
    warehouseId: string,
    input: MultiTierLocationCreateInput,
    actor: AuditActorContext,
  ): Promise<{ createdCount: number; skippedCount: number; locations: Location[] }> {
    const pool = this.requirePool();
    const wh = await this.repo.getWarehouseById(pool, warehouseId);
    if (!wh) {
      throw new AppError({ statusCode: 404, code: 'NOT_FOUND', message: 'Warehouse not found.' });
    }
    const zone = await this.repo.getZoneById(pool, warehouseId, input.zoneId);
    if (!zone) {
      throw new AppError({ statusCode: 404, code: 'NOT_FOUND', message: 'Zone not found in this warehouse.' });
    }

    const plan = this.buildMultiTierPlan(input);
    const allCodes = plan.nodes.map((n) => n.code);
    const existing = await this.repo.findExistingLocationCodes(pool, warehouseId, allCodes);
    if (existing.size > 0 && !input.skipConflicts) {
      throw new AppError({
        statusCode: 409,
        code: 'CONFLICT',
        message: `${existing.size} generated location code(s) already exist. Enable skipConflicts or adjust ranges.`,
      });
    }

    return withTransaction(pool, async (tx) => {
      const codeToId = new Map<string, string>();
      if (existing.size > 0) {
        const existingRows = await tx.query<{ id: string; location_code: string }>(
          `SELECT id, location_code FROM locations WHERE warehouse_id = $1 AND location_code = ANY($2::text[])`,
          [warehouseId, Array.from(existing)],
        );
        for (const r of existingRows.rows) {
          codeToId.set(r.location_code, r.id);
        }
      }

      const created: Location[] = [];
      let skippedCount = 0;
      const cap = input.capacity;
      const isQuarantine = input.locationType === 'quarantine';

      for (const node of plan.nodes) {
        if (existing.has(node.code)) {
          skippedCount += 1;
          continue;
        }
        const parentLocationId = node.parentCode ? (codeToId.get(node.parentCode) ?? null) : null;
        const isStructural = STRUCTURAL_LEVEL_TYPES.includes(node.levelType);
        const loc = await this.repo.insertLocation(tx, {
          warehouseId,
          zoneId: zone.id,
          parentLocationId,
          locationCode: node.code,
          barcodeValue: node.code,
          qrPayload: `LOC:${wh.code}:${node.code}`,
          levelType: node.levelType,
          locationType: input.locationType,
          isLeafStorable: !isStructural,
          isPutawayEligible: !isStructural,
          isPickingEligible: !(isStructural || isQuarantine),
          isReplenishmentEligible: !(isStructural || isQuarantine),
          isReceivingEligible: false,
          isDispatchEligible: false,
          capacityEnforcement: isStructural ? 'none' : (cap?.capacityEnforcement ?? 'advisory'),
          maxWeight: isStructural ? null : (cap?.maxWeight ?? null),
          weightUnit: isStructural ? null : (cap?.weightUnit ?? null),
          maxVolume: isStructural ? null : (cap?.maxVolume ?? null),
          volumeUnit: isStructural ? null : (cap?.volumeUnit ?? null),
          maxUnits: isStructural ? null : (cap?.maxUnits ?? null),
          unitOfMeasure: isStructural ? null : (cap?.unitOfMeasure ?? null),
          lengthVal: isStructural ? null : (cap?.lengthVal ?? null),
          widthVal: isStructural ? null : (cap?.widthVal ?? null),
          heightVal: isStructural ? null : (cap?.heightVal ?? null),
          dimensionUnit: isStructural ? null : (cap?.dimensionUnit ?? null),
          clientAllocationOverride: 'inherit',
          overrideClientId: null,
          status: 'active',
          blockReason: null,
          ...(input.buildingCode !== undefined ? { buildingCode: input.buildingCode } : {}),
          ...(input.floorCode !== undefined ? { floorCode: input.floorCode } : {}),
        });
        codeToId.set(node.code, loc.id);
        created.push(loc);
      }

      if (created.length > 0) {
        await this.repo.insertAuditLog(tx, {
          entityType: 'location',
          entityId: created[0]!.id,
          warehouseId,
          action: 'bulk_generate',
          actorId: actor.actorId,
          actorRole: actor.actorRole,
          sourceSystem: 'web_api',
          requestId: actor.requestId,
          previousValue: null,
          newValue: {
            mode: 'multi_tier',
            createdCount: created.length,
            skippedCount,
            aisleCount: plan.aisleCount,
            rackCount: plan.rackCount,
            shelfCount: plan.shelfCount,
            binCount: plan.binCount,
          },
          reason: null,
        });
      }

      return { createdCount: created.length, skippedCount, locations: created };
    });
  }

  public async getLocationLabelSvg(
    warehouseId: string,
    locationId: string,
  ): Promise<{ svgMarkup: string; location: Location; warehouseCode: string }> {
    const pool = this.requirePool();
    const wh = await this.getWarehouse(warehouseId);
    const location = await this.repo.getLocationById(pool, warehouseId, locationId);
    if (!location) {
      throw new AppError({ statusCode: 404, code: 'NOT_FOUND', message: 'Location not found.' });
    }
    const svgMarkup = renderBarcodeSvg({
      value: location.barcodeValue,
      barcodeType: 'CODE128',
      includeText: true,
    });
    return { svgMarkup, location, warehouseCode: wh.code };
  }

  public async listAuditLogs(
    warehouseId: string,
    query: AuditLogListQuery,
  ): Promise<{ items: AuditLog[]; totalItems: number }> {
    await this.getWarehouse(warehouseId);
    return this.repo.listAuditLogs(this.requirePool(), warehouseId, query);
  }
}
