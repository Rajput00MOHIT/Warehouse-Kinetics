import { randomUUID } from 'node:crypto';
import {
  EQUIPMENT_EXECUTE_ROLES,
  EQUIPMENT_MANAGE_ROLES,
  EQUIPMENT_READ_ROLES,
  type AssignEquipmentInput,
  type CreateEquipmentInput,
  type CreateInspectionInput,
  type CreateMaintenanceLogInput,
  type Equipment,
  type EquipmentAssignment,
  type EquipmentInspection,
  type EquipmentMaintenanceLog,
  type EquipmentSummary,
  type ListEquipmentQuery,
  type ReturnEquipmentInput,
  type Role,
  type UpdateEquipmentInput,
  type UpdateMaintenanceLogInput,
} from '@ops/contracts';
import { AppError } from '../../utils/errors.js';
import type { RequestPrincipal } from '../../middleware/auth.js';
import { withTransaction, type DbPool } from '../../db/connection.js';
import { EquipmentRepository } from './equipment.repository.js';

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

export class EquipmentService {
  private repo = new EquipmentRepository();

  constructor(private db: DbPool) {}

  async createEquipment(
    principal: RequestPrincipal,
    input: CreateEquipmentInput,
  ): Promise<Equipment> {
    assertHasRole(principal, EQUIPMENT_MANAGE_ROLES);
    assertWarehouseScope(principal, input.warehouseId);

    const existing = await this.repo.findEquipmentByAssetTag(
      this.db,
      input.warehouseId,
      input.assetTag,
    );
    if (existing) {
      throw new AppError({
        statusCode: 409,
        code: 'CONFLICT',
        message: `Equipment with asset tag "${input.assetTag}" already exists in warehouse ${input.warehouseId}.`,
      });
    }

    const id = randomUUID();
    return this.repo.createEquipment(this.db, id, input);
  }

  async getEquipment(principal: RequestPrincipal, id: string): Promise<Equipment> {
    assertHasRole(principal, EQUIPMENT_READ_ROLES);
    const equipment = await this.repo.findEquipmentById(this.db, id);
    if (!equipment) {
      throw new AppError({
        statusCode: 404,
        code: 'NOT_FOUND',
        message: `Equipment asset with ID "${id}" was not found.`,
      });
    }
    assertWarehouseScope(principal, equipment.warehouseId);
    return equipment;
  }

  async updateEquipment(
    principal: RequestPrincipal,
    id: string,
    input: UpdateEquipmentInput,
  ): Promise<Equipment> {
    assertHasRole(principal, EQUIPMENT_MANAGE_ROLES);
    const existing = await this.repo.findEquipmentById(this.db, id);
    if (!existing) {
      throw new AppError({
        statusCode: 404,
        code: 'NOT_FOUND',
        message: `Equipment asset with ID "${id}" was not found.`,
      });
    }
    assertWarehouseScope(principal, existing.warehouseId);

    const updated = await this.repo.updateEquipment(this.db, id, input);
    if (!updated) {
      throw new AppError({
        statusCode: 404,
        code: 'NOT_FOUND',
        message: `Equipment asset with ID "${id}" was not found.`,
      });
    }
    return updated;
  }

  async listEquipment(
    principal: RequestPrincipal,
    query: ListEquipmentQuery,
  ): Promise<{ items: Equipment[]; total: number; page: number; pageSize: number }> {
    assertHasRole(principal, EQUIPMENT_READ_ROLES);

    if (query.warehouseId) {
      assertWarehouseScope(principal, query.warehouseId);
    } else if (!principal.hasGlobalWarehouseAccess) {
      if (principal.warehouseIds.length === 1) {
        query.warehouseId = principal.warehouseIds[0];
      }
    }

    const { items, total } = await this.repo.listEquipment(this.db, query);
    return {
      items,
      total,
      page: query.page ?? 1,
      pageSize: query.pageSize ?? 25,
    };
  }

  async assignEquipment(
    principal: RequestPrincipal,
    equipmentId: string,
    input: AssignEquipmentInput,
  ): Promise<EquipmentAssignment> {
    assertHasRole(principal, EQUIPMENT_EXECUTE_ROLES);
    const equipment = await this.getEquipment(principal, equipmentId);

    if (equipment.status === 'decommissioned') {
      throw new AppError({
        statusCode: 400,
        code: 'VALIDATION_ERROR',
        message: `Equipment ${equipment.assetTag} is decommissioned and cannot be assigned.`,
      });
    }

    if (equipment.status === 'under_maintenance' || equipment.status === 'damaged') {
      throw new AppError({
        statusCode: 400,
        code: 'VALIDATION_ERROR',
        message: `Equipment ${equipment.assetTag} is currently "${equipment.status}" and cannot be assigned.`,
      });
    }

    const activeAssignment = await this.repo.findActiveAssignment(this.db, equipmentId);
    if (activeAssignment) {
      throw new AppError({
        statusCode: 400,
        code: 'VALIDATION_ERROR',
        message: `Equipment ${equipment.assetTag} is already assigned to another user (assignment: ${activeAssignment.id}).`,
      });
    }

    const assignmentId = randomUUID();
    return withTransaction(this.db, async (client) => {
      return this.repo.assignEquipment(client, assignmentId, equipmentId, equipment.warehouseId, input);
    });
  }

  async returnEquipment(
    principal: RequestPrincipal,
    equipmentId: string,
    input: ReturnEquipmentInput,
  ): Promise<EquipmentAssignment> {
    assertHasRole(principal, EQUIPMENT_EXECUTE_ROLES);
    const equipment = await this.getEquipment(principal, equipmentId);

    const activeAssignment = await this.repo.findActiveAssignment(this.db, equipmentId);
    if (!activeAssignment) {
      throw new AppError({
        statusCode: 400,
        code: 'VALIDATION_ERROR',
        message: `Equipment ${equipment.assetTag} has no active assignment to return.`,
      });
    }

    return withTransaction(this.db, async (client) => {
      return this.repo.returnEquipment(client, equipmentId, input);
    });
  }

  async listAssignments(
    principal: RequestPrincipal,
    equipmentId: string,
  ): Promise<EquipmentAssignment[]> {
    assertHasRole(principal, EQUIPMENT_READ_ROLES);
    await this.getEquipment(principal, equipmentId);
    return this.repo.listAssignments(this.db, equipmentId);
  }

  async createInspection(
    principal: RequestPrincipal,
    equipmentId: string,
    input: CreateInspectionInput,
  ): Promise<EquipmentInspection> {
    assertHasRole(principal, EQUIPMENT_EXECUTE_ROLES);
    const equipment = await this.getEquipment(principal, equipmentId);

    const inspectionId = randomUUID();
    return withTransaction(this.db, async (client) => {
      const inspection = await this.repo.createInspection(
        client,
        inspectionId,
        equipment.warehouseId,
        principal.userId,
        { ...input, equipmentId },
      );

      // If inspection failed, automatically update equipment condition and status
      if (input.result === 'fail') {
        await this.repo.updateEquipment(client, equipmentId, {
          status: 'damaged',
          condition: 'critical',
        });
      }

      return inspection;
    });
  }

  async listInspections(
    principal: RequestPrincipal,
    equipmentId: string,
  ): Promise<EquipmentInspection[]> {
    assertHasRole(principal, EQUIPMENT_READ_ROLES);
    await this.getEquipment(principal, equipmentId);
    return this.repo.listInspections(this.db, equipmentId);
  }

  async createMaintenanceLog(
    principal: RequestPrincipal,
    input: CreateMaintenanceLogInput,
  ): Promise<EquipmentMaintenanceLog> {
    assertHasRole(principal, EQUIPMENT_EXECUTE_ROLES);
    const equipment = await this.getEquipment(principal, input.equipmentId);

    const logId = randomUUID();
    return withTransaction(this.db, async (client) => {
      const log = await this.repo.createMaintenanceLog(
        client,
        logId,
        equipment.warehouseId,
        principal.userId,
        input,
      );

      // If breakdown or corrective, update equipment status to under_maintenance
      if (input.type === 'breakdown' || input.type === 'corrective') {
        await this.repo.updateEquipment(client, input.equipmentId, {
          status: 'under_maintenance',
        });
      }

      return log;
    });
  }

  async updateMaintenanceLog(
    principal: RequestPrincipal,
    id: string,
    input: UpdateMaintenanceLogInput,
  ): Promise<EquipmentMaintenanceLog> {
    assertHasRole(principal, EQUIPMENT_MANAGE_ROLES);
    const existing = await this.repo.findMaintenanceLogById(this.db, id);
    if (!existing) {
      throw new AppError({
        statusCode: 404,
        code: 'NOT_FOUND',
        message: `Maintenance log with ID "${id}" was not found.`,
      });
    }

    const equipment = await this.getEquipment(principal, existing.equipmentId);

    return withTransaction(this.db, async (client) => {
      const updated = await this.repo.updateMaintenanceLog(client, id, input);
      if (!updated) {
        throw new AppError({
          statusCode: 404,
          code: 'NOT_FOUND',
          message: `Maintenance log with ID "${id}" was not found.`,
        });
      }

      // If maintenance completed, restore equipment status to available
      if (input.status === 'completed' && equipment.status === 'under_maintenance') {
        await this.repo.updateEquipment(client, existing.equipmentId, {
          status: 'available',
          condition: 'good',
        });
      }

      return updated;
    });
  }

  async listMaintenanceLogs(
    principal: RequestPrincipal,
    query: {
      equipmentId?: string | undefined;
      warehouseId?: string | undefined;
      status?: string | undefined;
      priority?: string | undefined;
      limit?: number | undefined;
      offset?: number | undefined;
    },
  ): Promise<{ items: EquipmentMaintenanceLog[]; total: number }> {
    assertHasRole(principal, EQUIPMENT_READ_ROLES);

    if (query.warehouseId) {
      assertWarehouseScope(principal, query.warehouseId);
    } else if (query.equipmentId) {
      await this.getEquipment(principal, query.equipmentId);
    }

    return this.repo.listMaintenanceLogs(this.db, query);
  }

  async getEquipmentSummary(
    principal: RequestPrincipal,
    warehouseId?: string,
  ): Promise<EquipmentSummary> {
    assertHasRole(principal, EQUIPMENT_READ_ROLES);
    if (warehouseId) {
      assertWarehouseScope(principal, warehouseId);
    }
    return this.repo.getEquipmentSummary(this.db, warehouseId);
  }
}
