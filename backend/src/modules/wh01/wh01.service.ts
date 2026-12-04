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
  type UpdateLocationInput,
  type UpdateWarehouseInput,
  type UpdateZoneInput,
  type Warehouse,
  type WarehouseListQuery,
  type WarehouseStatusChangeInput,
  type Zone,
  type ZoneStatusChangeInput,
} from '@ops/contracts';
import { withTransaction, type DbPool, type SqlQueryable } from '../../db/connection.js';
import { AppError } from '../../utils/errors.js';
import { Wh01Repository } from './wh01.repository.js';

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
    return withTransaction(pool, async (tx) => {
      const created = await this.repo.insertWarehouse(tx, {
        code: input.code,
        name: input.name,
        warehouseType: input.warehouseType,
        status: input.activateImmediately ? 'active' : 'draft',
        timezone: input.timezone,
        workingDays: input.workingDays,
        shifts: input.shifts,
        addressLine1: input.addressLine1,
        addressLine2: input.addressLine2 ?? null,
        city: input.city,
        state: input.state,
        postalCode: input.postalCode,
        country: input.country,
        dockCount: input.dockCount,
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
    return withTransaction(pool, async (tx) => {
      const existing = await this.repo.getWarehouseById(tx, id);
      if (!existing) {
        throw new AppError({ statusCode: 404, code: 'NOT_FOUND', message: 'Warehouse not found.' });
      }
      const updated = (await this.repo.updateWarehouse(tx, id, input))!;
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
      }
      const updated = (await this.repo.updateWarehouse(tx, id, { status: input.status }))!;
      await this.repo.insertAuditLog(tx, {
        entityType: 'warehouse',
        entityId: id,
        warehouseId: id,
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
  ): Promise<void> {
    const permittedParents = PERMITTED_PARENT_LEVELS[levelType];

    if (!parentLocationId) {
      if (!permittedParents.includes(null)) {
        throw new AppError({
          statusCode: 400,
          code: 'VALIDATION_ERROR',
          message: `Level type "${levelType}" requires a parent location of type: ${permittedParents.join(', ')}.`,
        });
      }
      return;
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
      await this.validateParentHierarchy(tx, warehouseId, zone.id, input.levelType, parentId);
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

    await this.validateParentHierarchy(
      pool,
      warehouseId,
      zone.id,
      input.levelType,
      input.parentLocationId ?? null,
    );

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

  public async listAuditLogs(
    warehouseId: string,
    query: AuditLogListQuery,
  ): Promise<{ items: AuditLog[]; totalItems: number }> {
    await this.getWarehouse(warehouseId);
    return this.repo.listAuditLogs(this.requirePool(), warehouseId, query);
  }
}
