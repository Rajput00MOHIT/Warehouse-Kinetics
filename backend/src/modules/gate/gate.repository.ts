import type { SqlQueryable } from '../../db/connection.js';
import type {
  AssignDockInput,
  CheckInGatePassInput,
  CheckOutGatePassInput,
  CreateGatePassInput,
  DockSlotOverview,
  GateMovement,
  GatePass,
  GateSummary,
  ListGatePassesQuery,
} from '@ops/contracts';

type DbExecutor = SqlQueryable;

export interface GatePassRow {
  id: string;
  pass_number: string;
  warehouse_id: string;
  warehouse_code?: string;
  direction: 'inbound' | 'outbound' | 'both' | 'internal_transfer';
  vehicle_number: string;
  trailer_number: string | null;
  vehicle_type: 'truck' | 'container' | 'van' | 'trailer' | 'other';
  carrier_name: string | null;
  driver_name: string;
  driver_phone: string | null;
  driver_license_number: string | null;
  status: 'registered' | 'checked_in' | 'dock_assigned' | 'at_dock' | 'work_completed' | 'checked_out' | 'cancelled';
  dock_location_id: string | null;
  dock_location_code: string | null;
  yard_slot: string | null;
  inbound_order_id: string | null;
  inbound_number: string | null;
  dispatch_load_id: string | null;
  load_number: string | null;
  purpose_description: string | null;
  security_seal_in: string | null;
  security_seal_out: string | null;
  odometer_in: number | null;
  odometer_out: number | null;
  registered_at: Date | string;
  checked_in_at: Date | string | null;
  dock_assigned_at: Date | string | null;
  dock_arrived_at: Date | string | null;
  work_completed_at: Date | string | null;
  checked_out_at: Date | string | null;
  dwell_time_minutes: number | null;
  checked_in_by: string | null;
  checked_out_by: string | null;
  cancelled_by: string | null;
  cancel_reason: string | null;
  remarks: string | null;
  version: number;
  created_by: string;
  created_at: Date | string;
  updated_at: Date | string;
}

export interface GateMovementRow {
  id: string;
  gate_pass_id: string;
  warehouse_id: string;
  event_type: string;
  from_status: string;
  to_status: string;
  from_location_id: string | null;
  to_location_id: string | null;
  from_yard_slot: string | null;
  to_yard_slot: string | null;
  notes: string | null;
  actor_id: string;
  actor_name?: string;
  actor_role?: string;
  created_at: Date | string;
}

function toIso(val: Date | string | null | undefined): string | null {
  if (!val) return null;
  return val instanceof Date ? val.toISOString() : new Date(val).toISOString();
}

export function mapGatePassRow(row: GatePassRow): GatePass {
  return {
    id: row.id,
    passNumber: row.pass_number,
    warehouseId: row.warehouse_id,
    warehouseCode: row.warehouse_code,
    direction: row.direction,
    vehicleNumber: row.vehicle_number,
    trailerNumber: row.trailer_number,
    vehicleType: row.vehicle_type,
    carrierName: row.carrier_name,
    driverName: row.driver_name,
    driverPhone: row.driver_phone,
    driverLicenseNumber: row.driver_license_number,
    status: row.status,
    dockLocationId: row.dock_location_id,
    dockLocationCode: row.dock_location_code,
    yardSlot: row.yard_slot,
    inboundOrderId: row.inbound_order_id,
    inboundNumber: row.inbound_number,
    dispatchLoadId: row.dispatch_load_id,
    loadNumber: row.load_number,
    purposeDescription: row.purpose_description,
    securitySealIn: row.security_seal_in,
    securitySealOut: row.security_seal_out,
    odometerIn: row.odometer_in,
    odometerOut: row.odometer_out,
    registeredAt: toIso(row.registered_at)!,
    checkedInAt: toIso(row.checked_in_at),
    dockAssignedAt: toIso(row.dock_assigned_at),
    dockArrivedAt: toIso(row.dock_arrived_at),
    workCompletedAt: toIso(row.work_completed_at),
    checkedOutAt: toIso(row.checked_out_at),
    dwellTimeMinutes: row.dwell_time_minutes,
    checkedInBy: row.checked_in_by,
    checkedOutBy: row.checked_out_by,
    cancelledBy: row.cancelled_by,
    cancelReason: row.cancel_reason,
    remarks: row.remarks,
    version: row.version,
    createdBy: row.created_by,
    createdAt: toIso(row.created_at)!,
    updatedAt: toIso(row.updated_at)!,
  };
}

export function mapGateMovementRow(row: GateMovementRow): GateMovement {
  return {
    id: row.id,
    gatePassId: row.gate_pass_id,
    warehouseId: row.warehouse_id,
    eventType: row.event_type as GateMovement['eventType'],
    fromStatus: row.from_status as GateMovement['fromStatus'],
    toStatus: row.to_status as GateMovement['toStatus'],
    fromLocationId: row.from_location_id,
    toLocationId: row.to_location_id,
    fromYardSlot: row.from_yard_slot,
    toYardSlot: row.to_yard_slot,
    notes: row.notes,
    actorId: row.actor_id,
    actorName: row.actor_name,
    actorRole: row.actor_role,
    createdAt: toIso(row.created_at)!,
  };
}

export class GateRepository {
  async getNextPassNumber(client: DbExecutor): Promise<string> {
    const today = new Date().toISOString().slice(0, 10).replace(/-/g, '');
    const rand = Math.floor(1000 + Math.random() * 9000);
    const res = await client.query<{ count: string }>(
      `SELECT count(*)::text as count FROM gate_passes WHERE pass_number LIKE $1`,
      [`GP-${today}-%`],
    );
    const seq = (parseInt(res.rows[0]?.count ?? '0', 10) + 1).toString().padStart(4, '0');
    return `GP-${today}-${seq}${rand.toString().slice(0, 2)}`;
  }

  async createPass(
    client: DbExecutor,
    id: string,
    passNumber: string,
    input: CreateGatePassInput,
    actorId: string,
    initialStatus: 'registered' | 'checked_in',
    checkedInAt: Date | null,
  ): Promise<GatePassRow> {
    const res = await client.query<GatePassRow>(
      `INSERT INTO gate_passes (
        id, pass_number, warehouse_id, direction, vehicle_number, trailer_number,
        vehicle_type, carrier_name, driver_name, driver_phone, driver_license_number,
        status, yard_slot, inbound_order_id, dispatch_load_id, purpose_description,
        security_seal_in, odometer_in, registered_at, checked_in_at, checked_in_by,
        created_by, created_at, updated_at
      ) VALUES (
        $1, $2, $3, $4, $5, $6,
        $7, $8, $9, $10, $11,
        $12, $13, $14, $15, $16,
        $17, $18, CURRENT_TIMESTAMP, $19, $20,
        $21, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
      )
      RETURNING *`,
      [
        id,
        passNumber,
        input.warehouseId,
        input.direction,
        input.vehicleNumber.trim().toUpperCase(),
        input.trailerNumber?.trim() || null,
        input.vehicleType,
        input.carrierName?.trim() || null,
        input.driverName.trim(),
        input.driverPhone?.trim() || null,
        input.driverLicenseNumber?.trim() || null,
        initialStatus,
        input.yardSlot?.trim() || null,
        input.inboundOrderId || null,
        input.dispatchLoadId || null,
        input.purposeDescription?.trim() || null,
        input.securitySealIn?.trim() || null,
        input.odometerIn ?? null,
        checkedInAt,
        checkedInAt ? actorId : null,
        actorId,
      ],
    );
    return res.rows[0]!;
  }

  async recordMovement(
    client: DbExecutor,
    id: string,
    gatePassId: string,
    warehouseId: string,
    eventType: string,
    fromStatus: string,
    toStatus: string,
    actorId: string,
    opts: {
      fromLocationId?: string | null | undefined;
      toLocationId?: string | null | undefined;
      fromYardSlot?: string | null | undefined;
      toYardSlot?: string | null | undefined;
      notes?: string | null | undefined;
      actorRole?: string | null | undefined;
    } = {},
  ): Promise<GateMovementRow> {
    const res = await client.query<GateMovementRow>(
      `INSERT INTO gate_movements (
        id, gate_pass_id, warehouse_id, event_type, from_status, to_status,
        from_location_id, to_location_id, from_yard_slot, to_yard_slot, notes, actor_id, actor_role, created_at
      ) VALUES (
        $1, $2, $3, $4, $5, $6,
        $7, $8, $9, $10, $11, $12, $13, CURRENT_TIMESTAMP
      )
      RETURNING *`,
      [
        id,
        gatePassId,
        warehouseId,
        eventType,
        fromStatus,
        toStatus,
        opts.fromLocationId || null,
        opts.toLocationId || null,
        opts.fromYardSlot || null,
        opts.toYardSlot || null,
        opts.notes || null,
        actorId,
        opts.actorRole || null,
      ],
    );
    return res.rows[0]!;
  }

  async findPassById(client: DbExecutor, id: string): Promise<GatePassRow | null> {
    const res = await client.query<GatePassRow>(
      `SELECT
        gp.*,
        w.code as warehouse_code,
        l.location_code as dock_location_code,
        io.inbound_number,
        dl.load_number
      FROM gate_passes gp
      JOIN warehouses w ON w.id = gp.warehouse_id
      LEFT JOIN locations l ON l.id = gp.dock_location_id
      LEFT JOIN inbound_orders io ON io.id = gp.inbound_order_id
      LEFT JOIN dispatch_loads dl ON dl.id = gp.dispatch_load_id
      WHERE gp.id = $1`,
      [id],
    );
    return res.rows[0] || null;
  }

  async lockPassById(client: DbExecutor, id: string): Promise<GatePassRow | null> {
    const res = await client.query<GatePassRow>(
      `SELECT * FROM gate_passes WHERE id = $1 FOR UPDATE`,
      [id],
    );
    return res.rows[0] || null;
  }

  async findMovementsByPassId(client: DbExecutor, passId: string): Promise<GateMovementRow[]> {
    const res = await client.query<GateMovementRow>(
      `SELECT
        gm.*,
        u.full_name as actor_name,
        COALESCE(gm.actor_role, '') as actor_role
      FROM gate_movements gm
      JOIN users u ON u.id = gm.actor_id
      WHERE gm.gate_pass_id = $1
      ORDER BY gm.created_at ASC`,
      [passId],
    );
    return res.rows;
  }

  async listPasses(
    client: DbExecutor,
    params: ListGatePassesQuery,
    allowedWarehouseIds?: string[],
  ): Promise<{ items: GatePassRow[]; total: number }> {
    const conditions: string[] = ['1=1'];
    const values: unknown[] = [];

    if (allowedWarehouseIds && allowedWarehouseIds.length > 0) {
      values.push(allowedWarehouseIds);
      conditions.push(`gp.warehouse_id = ANY($${values.length})`);
    }

    if (params.warehouseId) {
      values.push(params.warehouseId);
      conditions.push(`gp.warehouse_id = $${values.length}`);
    }

    if (params.status) {
      values.push(params.status);
      conditions.push(`gp.status = $${values.length}`);
    }

    if (params.direction) {
      values.push(params.direction);
      conditions.push(`gp.direction = $${values.length}`);
    }

    if (params.dateFrom) {
      values.push(params.dateFrom);
      conditions.push(`gp.created_at >= $${values.length}`);
    }

    if (params.dateTo) {
      values.push(params.dateTo);
      conditions.push(`gp.created_at <= $${values.length}`);
    }

    if (params.search && params.search.trim()) {
      values.push(`%${params.search.trim()}%`);
      conditions.push(`(
        gp.pass_number ILIKE $${values.length} OR
        gp.vehicle_number ILIKE $${values.length} OR
        gp.driver_name ILIKE $${values.length} OR
        gp.carrier_name ILIKE $${values.length}
      )`);
    }

    const whereClause = conditions.join(' AND ');

    const countRes = await client.query<{ count: string }>(
      `SELECT count(*)::text as count FROM gate_passes gp WHERE ${whereClause}`,
      values,
    );
    const total = parseInt(countRes.rows[0]?.count ?? '0', 10);

    const limit = params.pageSize;
    const offset = (params.page - 1) * limit;

    const dataValues = [...values, limit, offset];
    const dataRes = await client.query<GatePassRow>(
      `SELECT
        gp.*,
        w.code as warehouse_code,
        l.location_code as dock_location_code,
        io.inbound_number,
        dl.load_number
      FROM gate_passes gp
      JOIN warehouses w ON w.id = gp.warehouse_id
      LEFT JOIN locations l ON l.id = gp.dock_location_id
      LEFT JOIN inbound_orders io ON io.id = gp.inbound_order_id
      LEFT JOIN dispatch_loads dl ON dl.id = gp.dispatch_load_id
      WHERE ${whereClause}
      ORDER BY gp.created_at DESC
      LIMIT $${dataValues.length - 1} OFFSET $${dataValues.length}`,
      dataValues,
    );

    return { items: dataRes.rows, total };
  }

  async checkInPass(
    client: DbExecutor,
    id: string,
    input: CheckInGatePassInput,
    actorId: string,
  ): Promise<GatePassRow> {
    const res = await client.query<GatePassRow>(
      `UPDATE gate_passes
       SET status = 'checked_in',
           checked_in_at = CURRENT_TIMESTAMP,
           checked_in_by = $2,
           security_seal_in = COALESCE($3, security_seal_in),
           odometer_in = COALESCE($4, odometer_in),
           yard_slot = COALESCE($5, yard_slot),
           version = version + 1,
           updated_at = CURRENT_TIMESTAMP
       WHERE id = $1
       RETURNING *`,
      [
        id,
        actorId,
        input.securitySealIn || null,
        input.odometerIn ?? null,
        input.yardSlot || null,
      ],
    );
    return res.rows[0]!;
  }

  async assignDock(
    client: DbExecutor,
    id: string,
    input: AssignDockInput,
  ): Promise<GatePassRow> {
    const res = await client.query<GatePassRow>(
      `UPDATE gate_passes
       SET status = 'dock_assigned',
           dock_location_id = $2,
           yard_slot = COALESCE($3, yard_slot),
           dock_assigned_at = CURRENT_TIMESTAMP,
           version = version + 1,
           updated_at = CURRENT_TIMESTAMP
       WHERE id = $1
       RETURNING *`,
      [id, input.dockLocationId || null, input.yardSlot || null],
    );
    return res.rows[0]!;
  }

  async dockArrived(client: DbExecutor, id: string): Promise<GatePassRow> {
    const res = await client.query<GatePassRow>(
      `UPDATE gate_passes
       SET status = 'at_dock',
           dock_arrived_at = CURRENT_TIMESTAMP,
           version = version + 1,
           updated_at = CURRENT_TIMESTAMP
       WHERE id = $1
       RETURNING *`,
      [id],
    );
    return res.rows[0]!;
  }

  async completeWork(client: DbExecutor, id: string): Promise<GatePassRow> {
    const res = await client.query<GatePassRow>(
      `UPDATE gate_passes
       SET status = 'work_completed',
           work_completed_at = CURRENT_TIMESTAMP,
           version = version + 1,
           updated_at = CURRENT_TIMESTAMP
       WHERE id = $1
       RETURNING *`,
      [id],
    );
    return res.rows[0]!;
  }

  async checkOutPass(
    client: DbExecutor,
    id: string,
    input: CheckOutGatePassInput,
    actorId: string,
    dwellMinutes: number,
  ): Promise<GatePassRow> {
    const res = await client.query<GatePassRow>(
      `UPDATE gate_passes
       SET status = 'checked_out',
           checked_out_at = CURRENT_TIMESTAMP,
           checked_out_by = $2,
           security_seal_out = COALESCE($3, security_seal_out),
           odometer_out = COALESCE($4, odometer_out),
           dwell_time_minutes = $5,
           version = version + 1,
           updated_at = CURRENT_TIMESTAMP
       WHERE id = $1
       RETURNING *`,
      [
        id,
        actorId,
        input.securitySealOut || null,
        input.odometerOut ?? null,
        dwellMinutes,
      ],
    );
    return res.rows[0]!;
  }

  async cancelPass(
    client: DbExecutor,
    id: string,
    cancelReason: string,
    actorId: string,
  ): Promise<GatePassRow> {
    const res = await client.query<GatePassRow>(
      `UPDATE gate_passes
       SET status = 'cancelled',
           cancelled_by = $2,
           cancel_reason = $3,
           version = version + 1,
           updated_at = CURRENT_TIMESTAMP
       WHERE id = $1
       RETURNING *`,
      [id, actorId, cancelReason],
    );
    return res.rows[0]!;
  }

  async findDockOccupant(client: DbExecutor, dockLocationId: string, excludePassId?: string): Promise<GatePassRow | null> {
    const res = await client.query<GatePassRow>(
      `SELECT * FROM gate_passes
       WHERE dock_location_id = $1
         AND status IN ('dock_assigned', 'at_dock')
         AND ($2::uuid IS NULL OR id <> $2)
       LIMIT 1`,
      [dockLocationId, excludePassId || null],
    );
    return res.rows[0] || null;
  }

  async listDocks(client: DbExecutor, warehouseId: string): Promise<DockSlotOverview[]> {
    const res = await client.query<{
      id: string;
      warehouse_id: string;
      location_code: string;
      barcode_value: string | null;
      zone_code: string | null;
      status: 'active' | 'blocked' | 'inactive';
      pass_id: string | null;
      pass_number: string | null;
      vehicle_number: string | null;
      driver_name: string | null;
      carrier_name: string | null;
      direction: string | null;
      pass_status: string | null;
      dock_assigned_at: Date | string | null;
      dock_arrived_at: Date | string | null;
    }>(
      `SELECT
        l.id,
        l.warehouse_id,
        l.location_code,
        l.barcode_value,
        z.code as zone_code,
        l.status,
        gp.id as pass_id,
        gp.pass_number,
        gp.vehicle_number,
        gp.driver_name,
        gp.carrier_name,
        gp.direction,
        gp.status as pass_status,
        gp.dock_assigned_at,
        gp.dock_arrived_at
      FROM locations l
      LEFT JOIN zones z ON z.id = l.zone_id
      LEFT JOIN gate_passes gp ON gp.dock_location_id = l.id AND gp.status IN ('dock_assigned', 'at_dock')
      WHERE l.warehouse_id = $1 AND l.level_type = 'dock'
      ORDER BY l.location_code ASC`,
      [warehouseId],
    );

    return res.rows.map((row) => {
      let occupancyStatus: DockSlotOverview['occupancyStatus'] = 'available';
      if (row.status === 'blocked' || row.status === 'inactive') {
        occupancyStatus = 'blocked';
      } else if (row.pass_id) {
        occupancyStatus = row.pass_status === 'at_dock' ? 'occupied' : 'reserved';
      }

      return {
        id: row.id,
        warehouseId: row.warehouse_id,
        locationCode: row.location_code,
        barcodeValue: row.barcode_value,
        zoneCode: row.zone_code ?? undefined,
        locationStatus: row.status,
        occupancyStatus,
        currentPass: row.pass_id
          ? ({
              id: row.pass_id,
              passNumber: row.pass_number!,
              warehouseId: row.warehouse_id,
              vehicleNumber: row.vehicle_number!,
              driverName: row.driver_name!,
              carrierName: row.carrier_name,
              direction: row.direction as GatePass['direction'],
              status: row.pass_status as GatePass['status'],
              dockAssignedAt: toIso(row.dock_assigned_at),
              dockArrivedAt: toIso(row.dock_arrived_at),
            } as GatePass)
          : null,
      };
    });
  }

  async getGateSummary(client: DbExecutor, warehouseId?: string): Promise<GateSummary> {
    const whFilter = warehouseId ? `AND warehouse_id = $1` : '';
    const params = warehouseId ? [warehouseId] : [];

    const res = await client.query<{
      active_in_yard: string;
      waiting_checkin: string;
      at_dock: string;
      checked_out_today: string;
      avg_dwell_minutes: string | null;
    }>(
      `SELECT
        count(*) FILTER (WHERE status IN ('checked_in', 'dock_assigned', 'at_dock', 'work_completed')) as active_in_yard,
        count(*) FILTER (WHERE status = 'registered') as waiting_checkin,
        count(*) FILTER (WHERE status = 'at_dock') as at_dock,
        count(*) FILTER (WHERE status = 'checked_out' AND checked_out_at >= CURRENT_DATE) as checked_out_today,
        AVG(dwell_time_minutes) FILTER (WHERE status = 'checked_out' AND checked_out_at >= CURRENT_DATE - INTERVAL '7 days') as avg_dwell_minutes
      FROM gate_passes
      WHERE 1=1 ${whFilter}`,
      params,
    );

    const r = res.rows[0];
    return {
      totalActiveInYard: parseInt(r?.active_in_yard ?? '0', 10),
      waitingCheckIn: parseInt(r?.waiting_checkin ?? '0', 10),
      atDock: parseInt(r?.at_dock ?? '0', 10),
      checkedOutToday: parseInt(r?.checked_out_today ?? '0', 10),
      avgDwellTimeMinutes: Math.round(parseFloat(r?.avg_dwell_minutes ?? '0') || 0),
    };
  }

  async validateLocationIsDock(client: DbExecutor, locationId: string, warehouseId: string): Promise<boolean> {
    const res = await client.query<{ id: string; status: string; level_type: string }>(
      `SELECT id, status, level_type FROM locations WHERE id = $1 AND warehouse_id = $2`,
      [locationId, warehouseId],
    );
    if (!res.rows[0]) return false;
    const loc = res.rows[0];
    return loc.status === 'active' && (loc.level_type === 'dock' || loc.level_type === 'staging_bay');
  }
}
