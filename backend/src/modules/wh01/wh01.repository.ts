import { randomUUID } from 'node:crypto';
import type {
  AuditEntityType,
  AuditLog,
  AuditLogListQuery,
  Location,
  LocationListQuery,
  Warehouse,
  WarehouseListQuery,
  Zone,
} from '@ops/contracts';
import type { SqlQueryable } from '../../db/connection.js';
import { AppError } from '../../utils/errors.js';

interface WarehouseRow {
  id: string;
  code: string;
  name: string;
  warehouse_type: Warehouse['warehouseType'];
  status: Warehouse['status'];
  timezone: string;
  working_days: Warehouse['workingDays'];
  shifts: Warehouse['shifts'];
  address_line1: string;
  address_line2: string | null;
  city: string;
  state: string;
  postal_code: string;
  country: string;
  dock_count: number;
  description?: string | null;
  gln?: string | null;
  contact_name?: string | null;
  contact_email?: string | null;
  contact_phone?: string | null;
  maintenance_until?: Date | string | null;
  maintenance_reason?: string | null;
  zone_count?: string | number;
  location_count?: string | number;
  created_at: Date | string;
  updated_at: Date | string;
}

interface ZoneRow {
  id: string;
  warehouse_id: string;
  code: string;
  name: string;
  environment_type: Zone['environmentType'];
  hazard_class: Zone['hazardClass'];
  client_allocation_mode: Zone['clientAllocationMode'];
  default_client_id: string | null;
  default_client_code?: string | null;
  status: Zone['status'];
  block_reason: string | null;
  zone_group?: string | null;
  operational_purpose?: string | null;
  description?: string | null;
  created_at: Date | string;
  updated_at: Date | string;
}

interface LocationRow {
  id: string;
  warehouse_id: string;
  zone_id: string;
  parent_location_id: string | null;
  location_code: string;
  barcode_value: string;
  qr_payload: string;
  level_type: Location['levelType'];
  location_type: Location['locationType'];
  is_leaf_storable: boolean;
  is_putaway_eligible: boolean;
  is_picking_eligible: boolean;
  is_replenishment_eligible: boolean;
  is_receiving_eligible: boolean;
  is_dispatch_eligible: boolean;
  capacity_enforcement: Location['capacityEnforcement'];
  max_weight: string | number | null;
  weight_unit: Location['weightUnit'];
  max_volume: string | number | null;
  volume_unit: Location['volumeUnit'];
  max_units: number | null;
  unit_of_measure: Location['unitOfMeasure'];
  length_val: string | number | null;
  width_val: string | number | null;
  height_val: string | number | null;
  dimension_unit: Location['dimensionUnit'];
  client_allocation_override: Location['clientAllocationOverride'];
  override_client_id: string | null;
  override_client_code?: string | null;
  zone_client_mode: Zone['clientAllocationMode'];
  zone_default_client_id: string | null;
  zone_default_client_code?: string | null;
  status: Location['status'];
  block_reason: string | null;
  building_code?: string | null;
  floor_code?: string | null;
  gln?: string | null;
  created_at: Date | string;
  updated_at: Date | string;
}

interface AuditRow {
  id: string;
  entity_type: AuditEntityType;
  entity_id: string;
  warehouse_id: string | null;
  action: string;
  actor_id: string;
  actor_role: string;
  source_system: string;
  request_id: string;
  previous_value: Record<string, unknown> | null;
  new_value: Record<string, unknown> | null;
  reason: string | null;
  created_at: Date | string;
}

function toIso(value: Date | string): string {
  return value instanceof Date ? value.toISOString() : new Date(value).toISOString();
}

function toNum(value: string | number | null): number | null {
  return value == null ? null : Number(value);
}

function mapWarehouse(row: WarehouseRow): Warehouse {
  return {
    id: row.id,
    code: row.code,
    name: row.name,
    warehouseType: row.warehouse_type,
    status: row.status,
    timezone: row.timezone,
    workingDays: row.working_days,
    shifts: row.shifts,
    addressLine1: row.address_line1,
    addressLine2: row.address_line2,
    city: row.city,
    state: row.state,
    postalCode: row.postal_code,
    country: row.country,
    dockCount: Number(row.dock_count),
    description: row.description ?? null,
    gln: row.gln ?? null,
    contactName: row.contact_name ?? null,
    contactEmail: row.contact_email ?? null,
    contactPhone: row.contact_phone ?? null,
    maintenanceUntil: row.maintenance_until ? toIso(row.maintenance_until) : null,
    maintenanceReason: row.maintenance_reason ?? null,
    ...(row.zone_count !== undefined ? { zoneCount: Number(row.zone_count) } : {}),
    ...(row.location_count !== undefined ? { locationCount: Number(row.location_count) } : {}),
    createdAt: toIso(row.created_at),
    updatedAt: toIso(row.updated_at),
  };
}

function mapZone(row: ZoneRow): Zone {
  return {
    id: row.id,
    warehouseId: row.warehouse_id,
    code: row.code,
    name: row.name,
    environmentType: row.environment_type,
    hazardClass: row.hazard_class,
    clientAllocationMode: row.client_allocation_mode,
    defaultClientId: row.default_client_id,
    defaultClientCode: row.default_client_code ?? null,
    status: row.status,
    blockReason: row.block_reason,
    zoneGroup: row.zone_group ?? null,
    operationalPurpose: row.operational_purpose ?? null,
    description: row.description ?? null,
    createdAt: toIso(row.created_at),
    updatedAt: toIso(row.updated_at),
  };
}

function mapLocation(row: LocationRow): Location {
  const effectiveClientMode =
    row.client_allocation_override === 'inherit'
      ? row.zone_client_mode
      : row.client_allocation_override;
  const effectiveClientId =
    row.client_allocation_override === 'inherit'
      ? row.zone_default_client_id
      : row.client_allocation_override === 'dedicated'
        ? row.override_client_id
        : null;
  const effectiveClientCode =
    row.client_allocation_override === 'inherit'
      ? (row.zone_default_client_code ?? null)
      : row.client_allocation_override === 'dedicated'
        ? (row.override_client_code ?? null)
        : null;

  return {
    id: row.id,
    warehouseId: row.warehouse_id,
    zoneId: row.zone_id,
    parentLocationId: row.parent_location_id,
    locationCode: row.location_code,
    barcodeValue: row.barcode_value,
    qrPayload: row.qr_payload,
    levelType: row.level_type,
    locationType: row.location_type,
    isLeafStorable: row.is_leaf_storable,
    isPutawayEligible: row.is_putaway_eligible,
    isPickingEligible: row.is_picking_eligible,
    isReplenishmentEligible: row.is_replenishment_eligible,
    isReceivingEligible: row.is_receiving_eligible,
    isDispatchEligible: row.is_dispatch_eligible,
    capacityEnforcement: row.capacity_enforcement,
    maxWeight: toNum(row.max_weight),
    weightUnit: row.weight_unit,
    maxVolume: toNum(row.max_volume),
    volumeUnit: row.volume_unit,
    maxUnits: row.max_units == null ? null : Number(row.max_units),
    unitOfMeasure: row.unit_of_measure,
    lengthVal: toNum(row.length_val),
    widthVal: toNum(row.width_val),
    heightVal: toNum(row.height_val),
    dimensionUnit: row.dimension_unit,
    clientAllocationOverride: row.client_allocation_override,
    overrideClientId: row.override_client_id,
    overrideClientCode: row.override_client_code ?? null,
    effectiveClientMode,
    effectiveClientId,
    effectiveClientCode,
    status: row.status,
    blockReason: row.block_reason,
    buildingCode: row.building_code ?? null,
    floorCode: row.floor_code ?? null,
    gln: row.gln ?? null,
    createdAt: toIso(row.created_at),
    updatedAt: toIso(row.updated_at),
  };
}

function mapAudit(row: AuditRow): AuditLog {
  return {
    id: row.id,
    entityType: row.entity_type,
    entityId: row.entity_id,
    warehouseId: row.warehouse_id,
    action: row.action,
    actorId: row.actor_id,
    actorRole: row.actor_role,
    sourceSystem: row.source_system,
    requestId: row.request_id,
    previousValue: row.previous_value,
    newValue: row.new_value,
    reason: row.reason,
    createdAt: toIso(row.created_at),
  };
}

export function handlePgError(err: unknown, contextMessage: string): never {
  const pgCode = (err as { code?: string })?.code;
  if (pgCode === '23505') {
    throw new AppError({
      statusCode: 409,
      code: 'CONFLICT',
      message: contextMessage,
    });
  }
  if (pgCode === '23503') {
    throw new AppError({
      statusCode: 400,
      code: 'VALIDATION_ERROR',
      message: contextMessage,
    });
  }
  throw err;
}

export class Wh01Repository {
  public async listWarehouses(
    db: SqlQueryable,
    query: WarehouseListQuery,
    allowedWarehouseIds?: string[],
  ): Promise<{ items: Warehouse[]; totalItems: number }> {
    const conditions: string[] = [];
    const params: unknown[] = [];

    if (allowedWarehouseIds !== undefined) {
      if (allowedWarehouseIds.length === 0) {
        return { items: [], totalItems: 0 };
      }
      params.push(allowedWarehouseIds);
      conditions.push(`w.id::text = ANY($${params.length}::text[])`);
    }

    if (query.status) {
      params.push(query.status);
      conditions.push(`w.status = $${params.length}`);
    }
    if (query.warehouseType) {
      params.push(query.warehouseType);
      conditions.push(`w.warehouse_type = $${params.length}`);
    }
    if (query.clientId) {
      params.push(query.clientId);
      conditions.push(
        `EXISTS (
          SELECT 1 FROM client_warehouse_allocations cwa
          WHERE cwa.warehouse_id = w.id AND cwa.client_id = $${params.length} AND cwa.is_active = true
        )`,
      );
    }
    if (query.search) {
      params.push(`%${query.search}%`);
      conditions.push(`(w.code ILIKE $${params.length} OR w.name ILIKE $${params.length})`);
    }

    const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
    const countRes = await db.query<{ count: string }>(
      `SELECT COUNT(*)::text AS count FROM warehouses w ${whereClause}`,
      params,
    );
    const totalItems = Number(countRes.rows[0]?.count ?? 0);

    const offset = (query.page - 1) * query.pageSize;
    params.push(query.pageSize, offset);

    const rowsRes = await db.query<WarehouseRow>(
      `SELECT w.*,
              COALESCE(zc.cnt, 0) AS zone_count,
              COALESCE(lc.cnt, 0) AS location_count
       FROM warehouses w
       LEFT JOIN (SELECT warehouse_id, COUNT(*) AS cnt FROM zones GROUP BY warehouse_id) zc
         ON zc.warehouse_id = w.id
       LEFT JOIN (SELECT warehouse_id, COUNT(*) AS cnt FROM locations GROUP BY warehouse_id) lc
         ON lc.warehouse_id = w.id
       ${whereClause}
       ORDER BY w.created_at DESC, w.id ASC
       LIMIT $${params.length - 1} OFFSET $${params.length}`,
      params,
    );

    return { items: rowsRes.rows.map(mapWarehouse), totalItems };
  }

  public async getWarehouseById(db: SqlQueryable, id: string): Promise<Warehouse | null> {
    const res = await db.query<WarehouseRow>(
      `SELECT w.*,
              COALESCE(zc.cnt, 0) AS zone_count,
              COALESCE(lc.cnt, 0) AS location_count
       FROM warehouses w
       LEFT JOIN (SELECT warehouse_id, COUNT(*) AS cnt FROM zones GROUP BY warehouse_id) zc
         ON zc.warehouse_id = w.id
       LEFT JOIN (SELECT warehouse_id, COUNT(*) AS cnt FROM locations GROUP BY warehouse_id) lc
         ON lc.warehouse_id = w.id
       WHERE w.id = $1`,
      [id],
    );
    return res.rows[0] ? mapWarehouse(res.rows[0]) : null;
  }

  public async insertWarehouse(
    db: SqlQueryable,
    data: Omit<Warehouse, 'id' | 'createdAt' | 'updatedAt' | 'zoneCount' | 'locationCount'>,
  ): Promise<Warehouse> {
    const id = randomUUID();
    const hasExtended =
      data.description !== undefined ||
      data.gln !== undefined ||
      data.contactName !== undefined ||
      data.contactEmail !== undefined ||
      data.contactPhone !== undefined;
    try {
      const res = hasExtended
        ? await db.query<WarehouseRow>(
            `INSERT INTO warehouses (
               id, code, name, warehouse_type, status, timezone, working_days, shifts,
               address_line1, address_line2, city, state, postal_code, country, dock_count,
               description, gln, contact_name, contact_email, contact_phone
             ) VALUES ($1,$2,$3,$4,$5,$6,$7::jsonb,$8::jsonb,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20)
             RETURNING *`,
            [
              id,
              data.code,
              data.name,
              data.warehouseType,
              data.status,
              data.timezone,
              JSON.stringify(data.workingDays),
              JSON.stringify(data.shifts),
              data.addressLine1,
              data.addressLine2,
              data.city,
              data.state,
              data.postalCode,
              data.country,
              data.dockCount,
              data.description ?? null,
              data.gln ?? null,
              data.contactName ?? null,
              data.contactEmail ?? null,
              data.contactPhone ?? null,
            ],
          )
        : await db.query<WarehouseRow>(
            `INSERT INTO warehouses (
               id, code, name, warehouse_type, status, timezone, working_days, shifts,
               address_line1, address_line2, city, state, postal_code, country, dock_count
             ) VALUES ($1,$2,$3,$4,$5,$6,$7::jsonb,$8::jsonb,$9,$10,$11,$12,$13,$14,$15)
             RETURNING *`,
            [
              id,
              data.code,
              data.name,
              data.warehouseType,
              data.status,
              data.timezone,
              JSON.stringify(data.workingDays),
              JSON.stringify(data.shifts),
              data.addressLine1,
              data.addressLine2,
              data.city,
              data.state,
              data.postalCode,
              data.country,
              data.dockCount,
            ],
          );
      return mapWarehouse(res.rows[0]!);
    } catch (err) {
      handlePgError(err, `Warehouse code "${data.code}" or GLN already exists.`);
    }
  }

  public async updateWarehouse(
    db: SqlQueryable,
    id: string,
    fields: Record<string, unknown>,
  ): Promise<Warehouse | null> {
    const res = await db.query<WarehouseRow>(
      `UPDATE warehouses
       SET name = COALESCE($2, name),
           warehouse_type = COALESCE($3, warehouse_type),
           timezone = COALESCE($4, timezone),
           working_days = COALESCE($5::jsonb, working_days),
           shifts = COALESCE($6::jsonb, shifts),
           address_line1 = COALESCE($7, address_line1),
           address_line2 = COALESCE($8, address_line2),
           city = COALESCE($9, city),
           state = COALESCE($10, state),
           postal_code = COALESCE($11, postal_code),
           country = COALESCE($12, country),
           dock_count = COALESCE($13, dock_count),
           status = COALESCE($14, status),
           maintenance_until = CASE
             WHEN $15::boolean THEN NULL
             WHEN $16::boolean THEN $17::timestamptz
             ELSE maintenance_until
           END,
           maintenance_reason = CASE
             WHEN $15::boolean THEN NULL
             WHEN $18::boolean THEN $19::text
             ELSE maintenance_reason
           END,
           updated_at = now()
       WHERE id = $1
       RETURNING *`,
      [
        id,
        fields.name ?? null,
        fields.warehouseType ?? null,
        fields.timezone ?? null,
        fields.workingDays ? JSON.stringify(fields.workingDays) : null,
        fields.shifts ? JSON.stringify(fields.shifts) : null,
        fields.addressLine1 ?? null,
        fields.addressLine2 ?? null,
        fields.city ?? null,
        fields.state ?? null,
        fields.postalCode ?? null,
        fields.country ?? null,
        fields.dockCount ?? null,
        fields.status ?? null,
        Boolean(fields.clearMaintenance),
        Object.prototype.hasOwnProperty.call(fields, 'maintenanceUntil'),
        fields.maintenanceUntil ?? null,
        Object.prototype.hasOwnProperty.call(fields, 'maintenanceReason'),
        fields.maintenanceReason ?? null,
      ],
    );
    return res.rows[0] ? mapWarehouse(res.rows[0]) : null;
  }

  public async listZones(db: SqlQueryable, warehouseId: string): Promise<Zone[]> {
    const res = await db.query<ZoneRow>(
      `SELECT z.*, c.code AS default_client_code
       FROM zones z
       LEFT JOIN clients c ON c.id::text = z.default_client_id::text
       WHERE z.warehouse_id = $1
       ORDER BY z.code ASC`,
      [warehouseId],
    );
    return res.rows.map(mapZone);
  }

  public async getZoneById(
    db: SqlQueryable,
    warehouseId: string,
    zoneId: string,
  ): Promise<Zone | null> {
    const res = await db.query<ZoneRow>(
      `SELECT z.*, c.code AS default_client_code
       FROM zones z
       LEFT JOIN clients c ON c.id::text = z.default_client_id::text
       WHERE z.warehouse_id = $1 AND z.id = $2`,
      [warehouseId, zoneId],
    );
    return res.rows[0] ? mapZone(res.rows[0]) : null;
  }

  public async insertZone(
    db: SqlQueryable,
    data: Omit<Zone, 'id' | 'createdAt' | 'updatedAt'>,
  ): Promise<Zone> {
    const id = randomUUID();
    const hasExtended =
      data.zoneGroup !== undefined ||
      data.operationalPurpose !== undefined ||
      data.description !== undefined;
    try {
      await db.query<ZoneRow>(
        hasExtended
          ? `INSERT INTO zones (
               id, warehouse_id, code, name, environment_type, hazard_class,
               client_allocation_mode, default_client_id, status, block_reason,
               zone_group, operational_purpose, description
             ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)`
          : `INSERT INTO zones (
               id, warehouse_id, code, name, environment_type, hazard_class,
               client_allocation_mode, default_client_id, status, block_reason
             ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
        hasExtended
          ? [
              id,
              data.warehouseId,
              data.code,
              data.name,
              data.environmentType,
              data.hazardClass,
              data.clientAllocationMode,
              data.defaultClientId,
              data.status,
              data.blockReason,
              data.zoneGroup ?? null,
              data.operationalPurpose ?? null,
              data.description ?? null,
            ]
          : [
              id,
              data.warehouseId,
              data.code,
              data.name,
              data.environmentType,
              data.hazardClass,
              data.clientAllocationMode,
              data.defaultClientId,
              data.status,
              data.blockReason,
            ],
      );
      return (await this.getZoneById(db, data.warehouseId, id))!;
    } catch (err) {
      handlePgError(err, `Zone code "${data.code}" already exists in this warehouse.`);
    }
  }

  public async updateZone(
    db: SqlQueryable,
    warehouseId: string,
    zoneId: string,
    fields: {
      name?: string | undefined;
      environmentType?: Zone['environmentType'] | undefined;
      hazardClass?: Zone['hazardClass'] | undefined;
      clientAllocationMode?: Zone['clientAllocationMode'] | undefined;
      defaultClientId?: string | null | undefined;
      status?: Zone['status'] | undefined;
      blockReason?: string | null | undefined;
    },
  ): Promise<Zone | null> {
    const res = await db.query<ZoneRow>(
      `UPDATE zones
       SET name = COALESCE($3, name),
           environment_type = COALESCE($4, environment_type),
           hazard_class = COALESCE($5, hazard_class),
           client_allocation_mode = COALESCE($6, client_allocation_mode),
           default_client_id = CASE WHEN $6 = 'shared' THEN NULL ELSE COALESCE($7, default_client_id) END,
           status = COALESCE($8, status),
           block_reason = COALESCE($9, block_reason),
           updated_at = now()
       WHERE warehouse_id = $1 AND id = $2
       RETURNING *`,
      [
        warehouseId,
        zoneId,
        fields.name ?? null,
        fields.environmentType ?? null,
        fields.hazardClass ?? null,
        fields.clientAllocationMode ?? null,
        fields.defaultClientId ?? null,
        fields.status ?? null,
        fields.blockReason ?? null,
      ],
    );
    return res.rows[0] ? mapZone(res.rows[0]) : null;
  }

  public async listLocations(
    db: SqlQueryable,
    warehouseId: string,
    query: LocationListQuery,
  ): Promise<{ items: Location[]; totalItems: number }> {
    const conditions: string[] = ['l.warehouse_id = $1'];
    const params: unknown[] = [warehouseId];

    if (query.zoneId) {
      params.push(query.zoneId);
      conditions.push(`l.zone_id = $${params.length}`);
    }
    if (query.parentLocationId) {
      params.push(query.parentLocationId);
      conditions.push(`l.parent_location_id = $${params.length}`);
    }
    if (query.locationType) {
      params.push(query.locationType);
      conditions.push(`l.location_type = $${params.length}`);
    }
    if (query.levelType) {
      params.push(query.levelType);
      conditions.push(`l.level_type = $${params.length}`);
    }
    if (query.status) {
      params.push(query.status);
      conditions.push(`l.status = $${params.length}`);
    }
    if (query.search) {
      params.push(`%${query.search}%`);
      conditions.push(
        `(l.location_code ILIKE $${params.length} OR l.barcode_value ILIKE $${params.length})`,
      );
    }

    const whereClause = `WHERE ${conditions.join(' AND ')}`;
    const countRes = await db.query<{ count: string }>(
      `SELECT COUNT(*)::text AS count FROM locations l ${whereClause}`,
      params,
    );
    const totalItems = Number(countRes.rows[0]?.count ?? 0);

    const offset = (query.page - 1) * query.pageSize;
    params.push(query.pageSize, offset);

    const rowsRes = await db.query<LocationRow>(
      `SELECT l.*,
              z.client_allocation_mode AS zone_client_mode,
              z.default_client_id AS zone_default_client_id,
              zc.code AS zone_default_client_code,
              oc.code AS override_client_code
       FROM locations l
       JOIN zones z ON z.id = l.zone_id AND z.warehouse_id = l.warehouse_id
       LEFT JOIN clients zc ON zc.id::text = z.default_client_id::text
       LEFT JOIN clients oc ON oc.id::text = l.override_client_id::text
       ${whereClause}
       ORDER BY l.location_code ASC
       LIMIT $${params.length - 1} OFFSET $${params.length}`,
      params,
    );

    return { items: rowsRes.rows.map(mapLocation), totalItems };
  }

  public async getLocationById(
    db: SqlQueryable,
    warehouseId: string,
    locationId: string,
  ): Promise<Location | null> {
    const res = await db.query<LocationRow>(
      `SELECT l.*,
              z.client_allocation_mode AS zone_client_mode,
              z.default_client_id AS zone_default_client_id,
              zc.code AS zone_default_client_code,
              oc.code AS override_client_code
       FROM locations l
       JOIN zones z ON z.id = l.zone_id AND z.warehouse_id = l.warehouse_id
       LEFT JOIN clients zc ON zc.id::text = z.default_client_id::text
       LEFT JOIN clients oc ON oc.id::text = l.override_client_id::text
       WHERE l.warehouse_id = $1 AND l.id = $2`,
      [warehouseId, locationId],
    );
    return res.rows[0] ? mapLocation(res.rows[0]) : null;
  }

  public async countChildLocations(db: SqlQueryable, locationId: string): Promise<number> {
    const res = await db.query<{ count: string }>(
      `SELECT COUNT(*)::text AS count FROM locations WHERE parent_location_id = $1`,
      [locationId],
    );
    return Number(res.rows[0]?.count ?? 0);
  }

  public async findExistingLocationCodes(
    db: SqlQueryable,
    warehouseId: string,
    codes: string[],
  ): Promise<Set<string>> {
    if (codes.length === 0) return new Set();
    const res = await db.query<{ location_code: string; barcode_value: string }>(
      `SELECT location_code, barcode_value
       FROM locations
       WHERE warehouse_id = $1
         AND (location_code = ANY($2::text[]) OR barcode_value = ANY($2::text[]))`,
      [warehouseId, codes],
    );
    const existing = new Set<string>();
    for (const row of res.rows) {
      existing.add(row.location_code);
      existing.add(row.barcode_value);
    }
    return existing;
  }

  public async insertLocation(
    db: SqlQueryable,
    data: Omit<
      Location,
      'id' | 'effectiveClientMode' | 'effectiveClientId' | 'createdAt' | 'updatedAt'
    >,
  ): Promise<Location> {
    const id = randomUUID();
    const hasExtended =
      data.buildingCode !== undefined ||
      data.floorCode !== undefined ||
      data.gln !== undefined;
    try {
      await db.query(
        hasExtended
          ? `INSERT INTO locations (
               id, warehouse_id, zone_id, parent_location_id,
               location_code, barcode_value, qr_payload, level_type, location_type,
               is_leaf_storable, is_putaway_eligible, is_picking_eligible,
               is_replenishment_eligible, is_receiving_eligible, is_dispatch_eligible,
               capacity_enforcement, max_weight, weight_unit, max_volume, volume_unit,
               max_units, unit_of_measure, length_val, width_val, height_val, dimension_unit,
               client_allocation_override, override_client_id, status, block_reason,
               building_code, floor_code, gln
             ) VALUES (
               $1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24,$25,$26,$27,$28,$29,$30,$31,$32,$33
             )`
          : `INSERT INTO locations (
               id, warehouse_id, zone_id, parent_location_id,
               location_code, barcode_value, qr_payload, level_type, location_type,
               is_leaf_storable, is_putaway_eligible, is_picking_eligible,
               is_replenishment_eligible, is_receiving_eligible, is_dispatch_eligible,
               capacity_enforcement, max_weight, weight_unit, max_volume, volume_unit,
               max_units, unit_of_measure, length_val, width_val, height_val, dimension_unit,
               client_allocation_override, override_client_id, status, block_reason
             ) VALUES (
               $1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24,$25,$26,$27,$28,$29,$30
             )`,
        [
          id,
          data.warehouseId,
          data.zoneId,
          data.parentLocationId,
          data.locationCode,
          data.barcodeValue,
          data.qrPayload,
          data.levelType,
          data.locationType,
          data.isLeafStorable,
          data.isPutawayEligible,
          data.isPickingEligible,
          data.isReplenishmentEligible,
          data.isReceivingEligible,
          data.isDispatchEligible,
          data.capacityEnforcement,
          data.maxWeight,
          data.weightUnit,
          data.maxVolume,
          data.volumeUnit,
          data.maxUnits,
          data.unitOfMeasure,
          data.lengthVal,
          data.widthVal,
          data.heightVal,
          data.dimensionUnit,
          data.clientAllocationOverride,
          data.overrideClientId,
          data.status,
          data.blockReason,
          ...(hasExtended
            ? [data.buildingCode ?? null, data.floorCode ?? null, data.gln ?? null]
            : []),
        ],
      );
      return (await this.getLocationById(db, data.warehouseId, id))!;
    } catch (err) {
      handlePgError(
        err,
        `Location code "${data.locationCode}" or barcode "${data.barcodeValue}" already exists in this warehouse.`,
      );
    }
  }

  public async updateLocation(
    db: SqlQueryable,
    warehouseId: string,
    locationId: string,
    patch: {
      parentLocationId?: string | null;
      barcodeValue?: string;
      locationType?: Location['locationType'];
      isPutawayEligible?: boolean;
      isPickingEligible?: boolean;
      isReplenishmentEligible?: boolean;
      isReceivingEligible?: boolean;
      isDispatchEligible?: boolean;
      capacityEnforcement?: Location['capacityEnforcement'];
      maxWeight?: number | null;
      weightUnit?: Location['weightUnit'];
      maxVolume?: number | null;
      volumeUnit?: Location['volumeUnit'];
      maxUnits?: number | null;
      unitOfMeasure?: Location['unitOfMeasure'];
      lengthVal?: number | null;
      widthVal?: number | null;
      heightVal?: number | null;
      dimensionUnit?: Location['dimensionUnit'];
      clientAllocationOverride?: Location['clientAllocationOverride'];
      overrideClientId?: string | null;
      status?: Location['status'];
      blockReason?: string | null;
    },
  ): Promise<Location | null> {
    try {
      await db.query(
        `UPDATE locations
         SET parent_location_id = CASE WHEN $3::boolean THEN $4 ELSE parent_location_id END,
             barcode_value = COALESCE($5, barcode_value),
             location_type = COALESCE($6, location_type),
             is_putaway_eligible = COALESCE($7, is_putaway_eligible),
             is_picking_eligible = COALESCE($8, is_picking_eligible),
             is_replenishment_eligible = COALESCE($9, is_replenishment_eligible),
             is_receiving_eligible = COALESCE($10, is_receiving_eligible),
             is_dispatch_eligible = COALESCE($11, is_dispatch_eligible),
             capacity_enforcement = COALESCE($12, capacity_enforcement),
             max_weight = CASE WHEN $13::boolean THEN $14 ELSE max_weight END,
             weight_unit = CASE WHEN $13::boolean THEN $15 ELSE weight_unit END,
             max_volume = CASE WHEN $13::boolean THEN $16 ELSE max_volume END,
             volume_unit = CASE WHEN $13::boolean THEN $17 ELSE volume_unit END,
             max_units = CASE WHEN $13::boolean THEN $18 ELSE max_units END,
             unit_of_measure = CASE WHEN $13::boolean THEN $19 ELSE unit_of_measure END,
             length_val = CASE WHEN $13::boolean THEN $20 ELSE length_val END,
             width_val = CASE WHEN $13::boolean THEN $21 ELSE width_val END,
             height_val = CASE WHEN $13::boolean THEN $22 ELSE height_val END,
             dimension_unit = CASE WHEN $13::boolean THEN $23 ELSE dimension_unit END,
             client_allocation_override = COALESCE($24, client_allocation_override),
             override_client_id = CASE
               WHEN $24 IN ('inherit', 'shared') THEN NULL
               ELSE COALESCE($25, override_client_id)
             END,
             status = COALESCE($26, status),
             block_reason = COALESCE($27, block_reason),
             updated_at = now()
         WHERE warehouse_id = $1 AND id = $2`,
        [
          warehouseId,
          locationId,
          patch.parentLocationId !== undefined,
          patch.parentLocationId ?? null,
          patch.barcodeValue ?? null,
          patch.locationType ?? null,
          patch.isPutawayEligible ?? null,
          patch.isPickingEligible ?? null,
          patch.isReplenishmentEligible ?? null,
          patch.isReceivingEligible ?? null,
          patch.isDispatchEligible ?? null,
          patch.capacityEnforcement ?? null,
          patch.capacityEnforcement !== undefined,
          patch.maxWeight ?? null,
          patch.weightUnit ?? null,
          patch.maxVolume ?? null,
          patch.volumeUnit ?? null,
          patch.maxUnits ?? null,
          patch.unitOfMeasure ?? null,
          patch.lengthVal ?? null,
          patch.widthVal ?? null,
          patch.heightVal ?? null,
          patch.dimensionUnit ?? null,
          patch.clientAllocationOverride ?? null,
          patch.overrideClientId ?? null,
          patch.status ?? null,
          patch.blockReason ?? null,
        ],
      );
      return await this.getLocationById(db, warehouseId, locationId);
    } catch (err) {
      handlePgError(err, 'Location update violated uniqueness or hierarchy constraints.');
    }
  }

  public async insertAuditLog(
    db: SqlQueryable,
    entry: Omit<AuditLog, 'id' | 'createdAt'>,
  ): Promise<void> {
    await db.query(
      `INSERT INTO audit_logs (
         id, entity_type, entity_id, warehouse_id, action,
         actor_id, actor_role, source_system, request_id,
         previous_value, new_value, reason
       ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10::jsonb,$11::jsonb,$12)`,
      [
        randomUUID(),
        entry.entityType,
        entry.entityId,
        entry.warehouseId,
        entry.action,
        entry.actorId,
        entry.actorRole,
        entry.sourceSystem,
        entry.requestId,
        entry.previousValue ? JSON.stringify(entry.previousValue) : null,
        entry.newValue ? JSON.stringify(entry.newValue) : null,
        entry.reason,
      ],
    );
  }

  public async listAuditLogs(
    db: SqlQueryable,
    warehouseId: string,
    query: AuditLogListQuery,
  ): Promise<{ items: AuditLog[]; totalItems: number }> {
    const conditions: string[] = ['warehouse_id = $1'];
    const params: unknown[] = [warehouseId];

    if (query.entityType) {
      params.push(query.entityType);
      conditions.push(`entity_type = $${params.length}`);
    }
    if (query.entityId) {
      params.push(query.entityId);
      conditions.push(`entity_id = $${params.length}`);
    }

    const whereClause = `WHERE ${conditions.join(' AND ')}`;
    const countRes = await db.query<{ count: string }>(
      `SELECT COUNT(*)::text AS count FROM audit_logs ${whereClause}`,
      params,
    );
    const totalItems = Number(countRes.rows[0]?.count ?? 0);

    const offset = (query.page - 1) * query.pageSize;
    params.push(query.pageSize, offset);

    const rowsRes = await db.query<AuditRow>(
      `SELECT * FROM audit_logs
       ${whereClause}
       ORDER BY created_at DESC
       LIMIT $${params.length - 1} OFFSET $${params.length}`,
      params,
    );

    return { items: rowsRes.rows.map(mapAudit), totalItems };
  }
}
