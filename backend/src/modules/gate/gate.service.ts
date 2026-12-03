import { randomUUID } from 'node:crypto';
import type {
  AssignDockInput,
  CheckInGatePassInput,
  CheckOutGatePassInput,
  CreateGatePassInput,
  DockSlotOverview,
  GatePass,
  GateSummary,
  ListGatePassesQuery,
  Role,
} from '@ops/contracts';
import {
  GATE_EXECUTE_ROLES,
  GATE_MANAGE_ROLES,
  GATE_READ_ROLES,
} from '@ops/contracts';
import type { DbPool } from '../../db/connection.js';
import { withTransaction } from '../../db/connection.js';
import type { RequestPrincipal } from '../../middleware/auth.js';
import { AppError } from '../../utils/errors.js';
import type { AuditActorContext } from '../wh01/wh01.service.js';
import {
  GateRepository,
  mapGateMovementRow,
  mapGatePassRow,
} from './gate.repository.js';

function assertWarehouseScope(principal: RequestPrincipal, warehouseId: string): void {
  if (principal.hasGlobalWarehouseAccess) return;
  if (principal.warehouseIds.length === 0 || !principal.warehouseIds.includes(warehouseId)) {
    throw new AppError({
      statusCode: 403,
      code: 'PERMISSION_DENIED',
      message: `User does not have access to warehouse ${warehouseId}.`,
    });
  }
}

function assertHasRole(principal: RequestPrincipal, allowedRoles: readonly Role[]): void {
  const match = principal.roles.some((r) => allowedRoles.includes(r as Role));
  if (!match) {
    throw new AppError({
      statusCode: 403,
      code: 'PERMISSION_DENIED',
      message: 'User does not have permission to perform this action.',
    });
  }
}

export class GateService {
  private repo = new GateRepository();

  constructor(private pool: DbPool) {}

  async createPass(
    principal: RequestPrincipal,
    input: CreateGatePassInput,
    actor: AuditActorContext,
  ): Promise<GatePass> {
    assertHasRole(principal, [...GATE_MANAGE_ROLES, ...GATE_EXECUTE_ROLES]);
    assertWarehouseScope(principal, input.warehouseId);

    return withTransaction(this.pool, async (tx) => {
      const id = randomUUID();
      const passNumber = await this.repo.getNextPassNumber(tx);
      const isAutoCheckIn = input.autoCheckIn === true;
      const initialStatus = isAutoCheckIn ? 'checked_in' : 'registered';
      const checkedInAt = isAutoCheckIn ? new Date() : null;

      const row = await this.repo.createPass(
        tx,
        id,
        passNumber,
        input,
        actor.actorId,
        initialStatus,
        checkedInAt,
      );

      // Record movement
      await this.repo.recordMovement(
        tx,
        randomUUID(),
        id,
        input.warehouseId,
        isAutoCheckIn ? 'checked_in' : 'registered',
        'none',
        initialStatus,
        actor.actorId,
        {
          toYardSlot: input.yardSlot,
          notes: isAutoCheckIn ? 'Gate pass created with immediate check-in' : 'Gate pass pre-registered',
          actorRole: actor.actorRole,
        },
      );

      // Also record audit log
      await tx.query(
        `INSERT INTO audit_logs (id, entity_type, entity_id, warehouse_id, action, actor_id, actor_role, request_id, new_value)
         VALUES ($1, 'gate_pass', $2, $3, $4, $5, $6, $7, $8::jsonb)`,
        [
          randomUUID(),
          id,
          input.warehouseId,
          isAutoCheckIn ? 'gate_check_in' : 'gate_pass_created',
          actor.actorId,
          actor.actorRole,
          actor.requestId,
          JSON.stringify({ passNumber, vehicleNumber: input.vehicleNumber, initialStatus }),
        ],
      );

      return mapGatePassRow(row);
    });
  }

  async getPass(principal: RequestPrincipal, passId: string): Promise<GatePass> {
    assertHasRole(principal, GATE_READ_ROLES);
    const pass = await this.repo.findPassById(this.pool, passId);
    if (!pass) {
      throw new AppError({
        statusCode: 404,
        code: 'NOT_FOUND',
        message: 'Gate pass not found.',
      });
    }
    assertWarehouseScope(principal, pass.warehouse_id);

    const movements = await this.repo.findMovementsByPassId(this.pool, passId);
    const mapped = mapGatePassRow(pass);
    mapped.movements = movements.map(mapGateMovementRow);
    return mapped;
  }

  async listPasses(
    principal: RequestPrincipal,
    params: ListGatePassesQuery,
  ): Promise<{ items: GatePass[]; total: number }> {
    assertHasRole(principal, GATE_READ_ROLES);

    let allowedWarehouses: string[] | undefined;
    if (params.warehouseId) {
      assertWarehouseScope(principal, params.warehouseId);
      allowedWarehouses = [params.warehouseId];
    } else if (!principal.hasGlobalWarehouseAccess) {
      if (principal.warehouseIds.length === 0) {
        return { items: [], total: 0 };
      }
      allowedWarehouses = principal.warehouseIds;
    }

    const { items, total } = await this.repo.listPasses(this.pool, params, allowedWarehouses);
    return { items: items.map(mapGatePassRow), total };
  }

  async checkIn(
    principal: RequestPrincipal,
    passId: string,
    input: CheckInGatePassInput,
    actor: AuditActorContext,
  ): Promise<GatePass> {
    assertHasRole(principal, GATE_EXECUTE_ROLES);

    return withTransaction(this.pool, async (tx) => {
      const pass = await this.repo.lockPassById(tx, passId);
      if (!pass) {
        throw new AppError({ statusCode: 404, code: 'NOT_FOUND', message: 'Gate pass not found.' });
      }
      assertWarehouseScope(principal, pass.warehouse_id);

      if (pass.status !== 'registered') {
        throw new AppError({
          statusCode: 409,
          code: 'CONFLICT',
          message: `Cannot check in gate pass in status ${pass.status}. Expected 'registered'.`,
        });
      }

      const updated = await this.repo.checkInPass(tx, passId, input, actor.actorId);

      await this.repo.recordMovement(
        tx,
        randomUUID(),
        passId,
        pass.warehouse_id,
        'checked_in',
        pass.status,
        'checked_in',
        actor.actorId,
        {
          fromYardSlot: pass.yard_slot,
          toYardSlot: input.yardSlot ?? pass.yard_slot,
          notes: input.notes ?? 'Vehicle arrived and checked in at gate',
          actorRole: actor.actorRole,
        },
      );

      return mapGatePassRow(updated);
    });
  }

  async assignDock(
    principal: RequestPrincipal,
    passId: string,
    input: AssignDockInput,
    actor: AuditActorContext,
  ): Promise<GatePass> {
    assertHasRole(principal, GATE_EXECUTE_ROLES);

    return withTransaction(this.pool, async (tx) => {
      const pass = await this.repo.lockPassById(tx, passId);
      if (!pass) {
        throw new AppError({ statusCode: 404, code: 'NOT_FOUND', message: 'Gate pass not found.' });
      }
      assertWarehouseScope(principal, pass.warehouse_id);

      if (!['checked_in', 'dock_assigned', 'at_dock'].includes(pass.status)) {
        throw new AppError({
          statusCode: 409,
          code: 'CONFLICT',
          message: `Cannot assign dock to gate pass in status ${pass.status}. Must be checked in or currently at yard/dock.`,
        });
      }

      if (input.dockLocationId) {
        const isDock = await this.repo.validateLocationIsDock(tx, input.dockLocationId, pass.warehouse_id);
        if (!isDock) {
          throw new AppError({
            statusCode: 400,
            code: 'VALIDATION_ERROR',
            message: 'Target location is not an active dock in this warehouse.',
          });
        }

        const occupant = await this.repo.findDockOccupant(tx, input.dockLocationId, passId);
        if (occupant) {
          throw new AppError({
            statusCode: 409,
            code: 'CONFLICT',
            message: `Dock is already occupied or reserved by pass ${occupant.pass_number} (${occupant.vehicle_number}).`,
          });
        }
      }

      const eventType = pass.status === 'dock_assigned' ? 'dock_reassigned' : 'dock_assigned';
      const updated = await this.repo.assignDock(tx, passId, input);

      await this.repo.recordMovement(
        tx,
        randomUUID(),
        passId,
        pass.warehouse_id,
        eventType,
        pass.status,
        'dock_assigned',
        actor.actorId,
        {
          fromLocationId: pass.dock_location_id,
          toLocationId: input.dockLocationId ?? pass.dock_location_id,
          fromYardSlot: pass.yard_slot,
          toYardSlot: input.yardSlot ?? pass.yard_slot,
          notes: input.notes ?? 'Dock assigned to vehicle',
          actorRole: actor.actorRole,
        },
      );

      return mapGatePassRow(updated);
    });
  }

  async dockArrived(
    principal: RequestPrincipal,
    passId: string,
    notes: string | undefined,
    actor: AuditActorContext,
  ): Promise<GatePass> {
    assertHasRole(principal, GATE_EXECUTE_ROLES);

    return withTransaction(this.pool, async (tx) => {
      const pass = await this.repo.lockPassById(tx, passId);
      if (!pass) {
        throw new AppError({ statusCode: 404, code: 'NOT_FOUND', message: 'Gate pass not found.' });
      }
      assertWarehouseScope(principal, pass.warehouse_id);

      if (pass.status !== 'dock_assigned') {
        throw new AppError({
          statusCode: 409,
          code: 'CONFLICT',
          message: `Cannot mark dock arrived for gate pass in status ${pass.status}. Expected 'dock_assigned'.`,
        });
      }

      const updated = await this.repo.dockArrived(tx, passId);

      await this.repo.recordMovement(
        tx,
        randomUUID(),
        passId,
        pass.warehouse_id,
        'dock_arrived',
        pass.status,
        'at_dock',
        actor.actorId,
        {
          fromLocationId: pass.dock_location_id,
          toLocationId: pass.dock_location_id,
          notes: notes ?? 'Vehicle spotted at dock bay; loading/unloading operations active',
          actorRole: actor.actorRole,
        },
      );

      return mapGatePassRow(updated);
    });
  }

  async completeWork(
    principal: RequestPrincipal,
    passId: string,
    notes: string | undefined,
    actor: AuditActorContext,
  ): Promise<GatePass> {
    assertHasRole(principal, GATE_EXECUTE_ROLES);

    return withTransaction(this.pool, async (tx) => {
      const pass = await this.repo.lockPassById(tx, passId);
      if (!pass) {
        throw new AppError({ statusCode: 404, code: 'NOT_FOUND', message: 'Gate pass not found.' });
      }
      assertWarehouseScope(principal, pass.warehouse_id);

      if (pass.status !== 'at_dock') {
        throw new AppError({
          statusCode: 409,
          code: 'CONFLICT',
          message: `Cannot complete work for gate pass in status ${pass.status}. Expected 'at_dock'.`,
        });
      }

      const updated = await this.repo.completeWork(tx, passId);

      await this.repo.recordMovement(
        tx,
        randomUUID(),
        passId,
        pass.warehouse_id,
        'work_completed',
        pass.status,
        'work_completed',
        actor.actorId,
        {
          fromLocationId: pass.dock_location_id,
          notes: notes ?? 'Loading/unloading work finished; dock released',
          actorRole: actor.actorRole,
        },
      );

      return mapGatePassRow(updated);
    });
  }

  async checkOut(
    principal: RequestPrincipal,
    passId: string,
    input: CheckOutGatePassInput,
    actor: AuditActorContext,
  ): Promise<GatePass> {
    assertHasRole(principal, GATE_EXECUTE_ROLES);

    return withTransaction(this.pool, async (tx) => {
      const pass = await this.repo.lockPassById(tx, passId);
      if (!pass) {
        throw new AppError({ statusCode: 404, code: 'NOT_FOUND', message: 'Gate pass not found.' });
      }
      assertWarehouseScope(principal, pass.warehouse_id);

      if (['checked_out', 'cancelled', 'registered'].includes(pass.status)) {
        throw new AppError({
          statusCode: 409,
          code: 'CONFLICT',
          message: `Cannot check out gate pass in status ${pass.status}. Must be checked in first.`,
        });
      }

      let dwellMinutes = 0;
      if (pass.checked_in_at) {
        const diffMs = Date.now() - new Date(pass.checked_in_at).getTime();
        dwellMinutes = Math.max(0, Math.round(diffMs / 60000));
      }

      const updated = await this.repo.checkOutPass(tx, passId, input, actor.actorId, dwellMinutes);

      await this.repo.recordMovement(
        tx,
        randomUUID(),
        passId,
        pass.warehouse_id,
        'checked_out',
        pass.status,
        'checked_out',
        actor.actorId,
        {
          fromLocationId: pass.dock_location_id,
          fromYardSlot: pass.yard_slot,
          notes: input.notes ?? `Vehicle departed premises. Total dwell time: ${dwellMinutes} mins.`,
          actorRole: actor.actorRole,
        },
      );

      return mapGatePassRow(updated);
    });
  }

  async cancelPass(
    principal: RequestPrincipal,
    passId: string,
    cancelReason: string,
    actor: AuditActorContext,
  ): Promise<GatePass> {
    assertHasRole(principal, GATE_MANAGE_ROLES);

    return withTransaction(this.pool, async (tx) => {
      const pass = await this.repo.lockPassById(tx, passId);
      if (!pass) {
        throw new AppError({ statusCode: 404, code: 'NOT_FOUND', message: 'Gate pass not found.' });
      }
      assertWarehouseScope(principal, pass.warehouse_id);

      if (['checked_out', 'cancelled'].includes(pass.status)) {
        throw new AppError({
          statusCode: 409,
          code: 'CONFLICT',
          message: `Cannot cancel gate pass in terminal status ${pass.status}.`,
        });
      }

      const updated = await this.repo.cancelPass(tx, passId, cancelReason, actor.actorId);

      await this.repo.recordMovement(
        tx,
        randomUUID(),
        passId,
        pass.warehouse_id,
        'cancelled',
        pass.status,
        'cancelled',
        actor.actorId,
        {
          notes: `Gate pass cancelled: ${cancelReason}`,
          actorRole: actor.actorRole,
        },
      );

      return mapGatePassRow(updated);
    });
  }

  async listDocks(principal: RequestPrincipal, warehouseId: string): Promise<DockSlotOverview[]> {
    assertHasRole(principal, GATE_READ_ROLES);
    assertWarehouseScope(principal, warehouseId);
    return this.repo.listDocks(this.pool, warehouseId);
  }

  async getSummary(principal: RequestPrincipal, warehouseId?: string): Promise<GateSummary> {
    assertHasRole(principal, GATE_READ_ROLES);
    if (warehouseId) {
      assertWarehouseScope(principal, warehouseId);
    }
    return this.repo.getGateSummary(this.pool, warehouseId);
  }
}
