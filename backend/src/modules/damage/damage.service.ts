import { randomUUID } from 'node:crypto';
import {
  DAMAGE_APPROVE_ROLES,
  DAMAGE_EXECUTE_ROLES,
  DAMAGE_INSPECT_ROLES,
  DAMAGE_READ_ROLES,
  DAMAGE_REPORT_ROLES,
  type AddDamageEvidenceInput,
  type ApproveDispositionInput,
  type DamageEvidence,
  type DamageIncident,
  type DamageSummary,
  type ExecuteDispositionInput,
  type InspectDamageInput,
  type ListDamageIncidentsQuery,
  type ReportDamageInput,
  type Role,
} from '@ops/contracts';
import { withTransaction, type DbPool } from '../../db/connection.js';
import type { RequestPrincipal } from '../../middleware/auth.js';
import { AppError } from '../../utils/errors.js';
import { DamageRepository } from './damage.repository.js';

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

export class DamageService {
  private repo = new DamageRepository();

  constructor(private db: DbPool) {}

  async listIncidents(
    principal: RequestPrincipal,
    query: ListDamageIncidentsQuery,
  ): Promise<{ items: DamageIncident[]; total: number }> {
    assertHasRole(principal, DAMAGE_READ_ROLES);

    if (query.warehouseId) {
      assertWarehouseScope(principal, query.warehouseId);
    }

    const warehouseIds = principal.hasGlobalWarehouseAccess ? undefined : principal.warehouseIds;
    return this.repo.listIncidents(this.db, query, warehouseIds);
  }

  async getIncidentById(principal: RequestPrincipal, id: string): Promise<DamageIncident> {
    assertHasRole(principal, DAMAGE_READ_ROLES);

    const incident = await this.repo.getIncidentById(this.db, id);
    if (!incident) {
      throw new AppError({
        statusCode: 404,
        code: 'NOT_FOUND',
        message: `Damage incident ${id} was not found.`,
      });
    }

    assertWarehouseScope(principal, incident.warehouseId);
    return incident;
  }

  async getSummary(principal: RequestPrincipal, warehouseId?: string): Promise<DamageSummary> {
    assertHasRole(principal, DAMAGE_READ_ROLES);

    let targetWarehouseId = warehouseId;
    if (targetWarehouseId) {
      assertWarehouseScope(principal, targetWarehouseId);
    } else if (!principal.hasGlobalWarehouseAccess) {
      targetWarehouseId = principal.warehouseIds[0];
    }

    return this.repo.getSummary(this.db, targetWarehouseId);
  }

  async reportDamage(
    principal: RequestPrincipal,
    input: ReportDamageInput,
  ): Promise<DamageIncident> {
    assertHasRole(principal, DAMAGE_REPORT_ROLES);
    assertWarehouseScope(principal, input.warehouseId);

    return withTransaction(this.db, async (client) => {
      // 1. Lock and verify available balance at source location
      const availBal = await this.repo.lockAndGetBalance(
        client,
        input.warehouseId,
        input.clientId,
        input.productId,
        input.locationId,
        'available',
        input.batchNumber,
        input.serialNumber,
        input.expiryDate,
      );

      if (!availBal || availBal.onHandQtyBase - availBal.reservedQtyBase < input.qtyDamagedBase) {
        throw new AppError({
          statusCode: 400,
          code: 'VALIDATION_ERROR',
          message: 'Insufficient available inventory balance at location to report damage.',
        });
      }

      // 2. Generate identifiers
      const incidentId = randomUUID();
      const ymd = new Date().toISOString().slice(0, 10).replace(/-/g, '');
      const incidentNumber = `INC-${ymd}-${incidentId.slice(0, 8).toUpperCase()}`;

      // 3. Upsert and lock target quarantine balance (quarantined location can be custom or same location)
      const quarantineLocationId = input.targetQuarantineLocationId ?? input.locationId;
      const quarBal = await this.repo.upsertAndLockBalance(
        client,
        input.warehouseId,
        input.clientId,
        input.productId,
        quarantineLocationId,
        'quarantined',
        availBal.baseUom,
        input.batchNumber,
        input.serialNumber,
        input.expiryDate,
      );

      // 4. Update on-hand balances
      const newAvailOnHand = availBal.onHandQtyBase - input.qtyDamagedBase;
      const newQuarOnHand = quarBal.onHandQtyBase + input.qtyDamagedBase;

      await this.repo.updateBalanceOnHand(client, availBal.id, newAvailOnHand);
      await this.repo.updateBalanceOnHand(client, quarBal.id, newQuarOnHand);

      // 5. Insert immutable state transfer ledger pair
      const { inId: quarantineLedgerEntryId } = await this.repo.insertStateTransferLedger(client, {
        warehouseId: input.warehouseId,
        clientId: input.clientId,
        productId: input.productId,
        fromLocationId: input.locationId,
        fromBalanceId: availBal.id,
        fromState: 'available',
        fromAfter: newAvailOnHand,
        toLocationId: quarantineLocationId,
        toBalanceId: quarBal.id,
        toState: 'quarantined',
        toAfter: newQuarOnHand,
        baseUom: availBal.baseUom,
        qtyBase: input.qtyDamagedBase,
        batchNumber: input.batchNumber,
        serialNumber: input.serialNumber,
        expiryDate: input.expiryDate,
        sourceEntityType: 'damage_incident',
        sourceEntityId: incidentId,
        reasonCode: 'damage_quarantine',
        reasonNotes: input.reasonDescription,
        actorId: principal.userId,
        actorRole: (principal.roles[0] as string) || 'operator',
      });

      // 6. Insert primary incident record
      await this.repo.createIncident(client, {
        id: incidentId,
        incidentNumber,
        warehouseId: input.warehouseId,
        clientId: input.clientId,
        productId: input.productId,
        locationId: input.locationId,
        targetLocationId: input.targetQuarantineLocationId,
        sourceWorkflow: input.sourceWorkflow,
        sourceReferenceId: input.sourceReferenceId,
        damageCategory: input.damageCategory,
        damageSeverity: input.damageSeverity,
        qtyDamagedBase: input.qtyDamagedBase,
        batchNumber: input.batchNumber,
        serialNumber: input.serialNumber,
        expiryDate: input.expiryDate,
        reasonDescription: input.reasonDescription,
        reportedBy: principal.userId,
        quarantineLedgerEntryId,
        estimatedLossAmount: input.estimatedLossAmount,
      });

      // 7. Add initial evidence if provided
      if (input.evidence && input.evidence.length > 0) {
        for (const ev of input.evidence) {
          await this.repo.addEvidence(client, incidentId, ev, principal.userId);
        }
      }

      // 8. Record audit timeline entry
      await this.repo.insertTimeline(client, {
        incidentId,
        action: 'incident_reported',
        toStatus: 'reported',
        actorId: principal.userId,
        actorRole: (principal.roles[0] as string) || 'operator',
        notes: input.reasonDescription,
        metadata: {
          incidentNumber,
          qtyDamaged: input.qtyDamagedBase,
          category: input.damageCategory,
          severity: input.damageSeverity,
        },
      });

      // 9. Return loaded incident
      const loaded = await this.repo.getIncidentById(client, incidentId);
      return loaded!;
    });
  }

  async inspectDamage(
    principal: RequestPrincipal,
    id: string,
    input: InspectDamageInput,
  ): Promise<DamageIncident> {
    assertHasRole(principal, DAMAGE_INSPECT_ROLES);

    return withTransaction(this.db, async (client) => {
      const incident = await this.repo.lockIncidentForUpdate(client, id);
      if (!incident) {
        throw new AppError({
          statusCode: 404,
          code: 'NOT_FOUND',
          message: `Damage incident ${id} was not found.`,
        });
      }

      assertWarehouseScope(principal, incident.warehouse_id);

      if (incident.status !== 'reported' && incident.status !== 'inspecting') {
        throw new AppError({
          statusCode: 400,
          code: 'CONFLICT',
          message: `Incident in status "${incident.status}" cannot be inspected.`,
        });
      }

      if (incident.version !== input.version) {
        throw new AppError({
          statusCode: 409,
          code: 'CONFLICT',
          message: 'Concurrent update conflict on incident inspection. Please reload and try again.',
        });
      }

      await this.repo.updateInspection(client, id, input.version, {
        inspectedBy: principal.userId,
        conditionGrade: input.conditionGrade,
        recommendedDisposition: input.recommendedDisposition,
        inspectionNotes: input.inspectionNotes,
      });

      await this.repo.insertTimeline(client, {
        incidentId: id,
        action: 'inspection_submitted',
        fromStatus: incident.status,
        toStatus: 'pending_approval',
        actorId: principal.userId,
        actorRole: (principal.roles[0] as string) || 'qa_inspector',
        notes: input.inspectionNotes,
        metadata: {
          conditionGrade: input.conditionGrade,
          recommendedDisposition: input.recommendedDisposition,
        },
      });

      const updated = await this.repo.getIncidentById(client, id);
      return updated!;
    });
  }

  async approveDisposition(
    principal: RequestPrincipal,
    id: string,
    input: ApproveDispositionInput,
  ): Promise<DamageIncident> {
    assertHasRole(principal, DAMAGE_APPROVE_ROLES);

    return withTransaction(this.db, async (client) => {
      const incident = await this.repo.lockIncidentForUpdate(client, id);
      if (!incident) {
        throw new AppError({
          statusCode: 404,
          code: 'NOT_FOUND',
          message: `Damage incident ${id} was not found.`,
        });
      }

      assertWarehouseScope(principal, incident.warehouse_id);

      if (incident.status !== 'pending_approval') {
        throw new AppError({
          statusCode: 400,
          code: 'CONFLICT',
          message: `Incident in status "${incident.status}" is not pending disposition approval.`,
        });
      }

      if (incident.version !== input.version) {
        throw new AppError({
          statusCode: 409,
          code: 'CONFLICT',
          message: 'Concurrent update conflict on disposition approval. Please reload and try again.',
        });
      }

      // STRICT NON-SELF APPROVAL CHECK
      if (
        principal.userId === incident.reported_by ||
        (incident.inspected_by && principal.userId === incident.inspected_by)
      ) {
        throw new AppError({
          statusCode: 403,
          code: 'PERMISSION_DENIED',
          message: 'Self-approval of damage disposition is not permitted. An independent supervisor must approve.',
        });
      }

      const approvedDisp =
        input.decision === 'approved'
          ? input.approvedDisposition ?? incident.recommended_disposition
          : null;

      if (input.decision === 'approved' && !approvedDisp) {
        throw new AppError({
          statusCode: 400,
          code: 'VALIDATION_ERROR',
          message: 'Approved disposition must be specified when approving incident.',
        });
      }

      await this.repo.updateApproval(client, id, input.version, {
        approvedBy: principal.userId,
        approvalStatus: input.decision,
        approvedDisposition: approvedDisp,
        approvalNotes: input.approvalNotes,
      });

      await this.repo.insertTimeline(client, {
        incidentId: id,
        action: input.decision === 'approved' ? 'approval_submitted' : 'approval_rejected',
        fromStatus: incident.status,
        toStatus: input.decision === 'approved' ? 'approved' : 'rejected',
        actorId: principal.userId,
        actorRole: (principal.roles[0] as string) || 'warehouse_manager',
        notes: input.approvalNotes,
        metadata: {
          decision: input.decision,
          approvedDisposition: approvedDisp,
        },
      });

      const updated = await this.repo.getIncidentById(client, id);
      return updated!;
    });
  }

  async executeDisposition(
    principal: RequestPrincipal,
    id: string,
    input: ExecuteDispositionInput,
  ): Promise<DamageIncident> {
    assertHasRole(principal, DAMAGE_EXECUTE_ROLES);

    return withTransaction(this.db, async (client) => {
      const incident = await this.repo.lockIncidentForUpdate(client, id);
      if (!incident) {
        throw new AppError({
          statusCode: 404,
          code: 'NOT_FOUND',
          message: `Damage incident ${id} was not found.`,
        });
      }

      assertWarehouseScope(principal, incident.warehouse_id);

      if (incident.status !== 'approved') {
        throw new AppError({
          statusCode: 400,
          code: 'CONFLICT',
          message: `Incident in status "${incident.status}" cannot be executed. It must be approved first.`,
        });
      }

      if (incident.version !== input.version) {
        throw new AppError({
          statusCode: 409,
          code: 'CONFLICT',
          message: 'Concurrent update conflict on disposition execution. Please reload and try again.',
        });
      }

      const qty = Number(incident.qty_damaged_base);
      const disp = incident.approved_disposition;
      const quarantineLoc = incident.target_location_id ?? incident.location_id;

      // Lock current quarantined balance
      const quarBal = await this.repo.lockAndGetBalance(
        client,
        incident.warehouse_id,
        incident.client_id,
        incident.product_id,
        quarantineLoc,
        'quarantined',
        incident.batch_number,
        incident.serial_number,
        incident.expiry_date
          ? typeof incident.expiry_date === 'string'
            ? incident.expiry_date
            : incident.expiry_date.toISOString().slice(0, 10)
          : null,
      );

      if (!quarBal || quarBal.onHandQtyBase < qty) {
        throw new AppError({
          statusCode: 400,
          code: 'CONFLICT',
          message: 'Quarantined inventory balance is less than required disposition quantity.',
        });
      }

      let dispositionLedgerEntryId: string | null = null;
      const targetLoc = input.targetLocationId ?? incident.location_id;

      if (disp === 'return_to_stock') {
        // State transfer: quarantined -> available
        const availBal = await this.repo.upsertAndLockBalance(
          client,
          incident.warehouse_id,
          incident.client_id,
          incident.product_id,
          targetLoc,
          'available',
          quarBal.baseUom,
          incident.batch_number,
          incident.serial_number,
          incident.expiry_date
            ? typeof incident.expiry_date === 'string'
              ? incident.expiry_date
              : incident.expiry_date.toISOString().slice(0, 10)
            : null,
        );

        const newQuarOnHand = quarBal.onHandQtyBase - qty;
        const newAvailOnHand = availBal.onHandQtyBase + qty;

        await this.repo.updateBalanceOnHand(client, quarBal.id, newQuarOnHand);
        await this.repo.updateBalanceOnHand(client, availBal.id, newAvailOnHand);

        const { inId } = await this.repo.insertStateTransferLedger(client, {
          warehouseId: incident.warehouse_id,
          clientId: incident.client_id,
          productId: incident.product_id,
          fromLocationId: quarantineLoc,
          fromBalanceId: quarBal.id,
          fromState: 'quarantined',
          fromAfter: newQuarOnHand,
          toLocationId: targetLoc,
          toBalanceId: availBal.id,
          toState: 'available',
          toAfter: newAvailOnHand,
          baseUom: quarBal.baseUom,
          qtyBase: qty,
          batchNumber: incident.batch_number,
          serialNumber: incident.serial_number,
          expiryDate: incident.expiry_date
            ? typeof incident.expiry_date === 'string'
              ? incident.expiry_date
              : incident.expiry_date.toISOString().slice(0, 10)
            : null,
          sourceEntityType: 'damage_incident',
          sourceEntityId: id,
          reasonCode: 'damage_disposition_restock',
          reasonNotes: input.dispositionNotes ?? 'Restocked from damage disposition',
          actorId: principal.userId,
          actorRole: (principal.roles[0] as string) || 'inventory_controller',
        });
        dispositionLedgerEntryId = inId;
      } else if (disp === 'repair_refurbish') {
        // State transfer: quarantined -> blocked
        const blockBal = await this.repo.upsertAndLockBalance(
          client,
          incident.warehouse_id,
          incident.client_id,
          incident.product_id,
          targetLoc,
          'blocked',
          quarBal.baseUom,
          incident.batch_number,
          incident.serial_number,
          incident.expiry_date
            ? typeof incident.expiry_date === 'string'
              ? incident.expiry_date
              : incident.expiry_date.toISOString().slice(0, 10)
            : null,
        );

        const newQuarOnHand = quarBal.onHandQtyBase - qty;
        const newBlockOnHand = blockBal.onHandQtyBase + qty;

        await this.repo.updateBalanceOnHand(client, quarBal.id, newQuarOnHand);
        await this.repo.updateBalanceOnHand(client, blockBal.id, newBlockOnHand);

        const { inId } = await this.repo.insertStateTransferLedger(client, {
          warehouseId: incident.warehouse_id,
          clientId: incident.client_id,
          productId: incident.product_id,
          fromLocationId: quarantineLoc,
          fromBalanceId: quarBal.id,
          fromState: 'quarantined',
          fromAfter: newQuarOnHand,
          toLocationId: targetLoc,
          toBalanceId: blockBal.id,
          toState: 'blocked',
          toAfter: newBlockOnHand,
          baseUom: quarBal.baseUom,
          qtyBase: qty,
          batchNumber: incident.batch_number,
          serialNumber: incident.serial_number,
          expiryDate: incident.expiry_date
            ? typeof incident.expiry_date === 'string'
              ? incident.expiry_date
              : incident.expiry_date.toISOString().slice(0, 10)
            : null,
          sourceEntityType: 'damage_incident',
          sourceEntityId: id,
          reasonCode: 'damage_disposition_repair',
          reasonNotes: input.dispositionNotes ?? 'Transferred to blocked for repair/rework',
          actorId: principal.userId,
          actorRole: (principal.roles[0] as string) || 'inventory_controller',
        });
        dispositionLedgerEntryId = inId;
      } else if (disp === 'scrap_dispose') {
        // Write-off decrement: adjustment_out
        const newQuarOnHand = quarBal.onHandQtyBase - qty;
        await this.repo.updateBalanceOnHand(client, quarBal.id, newQuarOnHand);

        dispositionLedgerEntryId = await this.repo.insertAdjustmentOutLedger(client, {
          warehouseId: incident.warehouse_id,
          clientId: incident.client_id,
          productId: incident.product_id,
          locationId: quarantineLoc,
          balanceId: quarBal.id,
          baseUom: quarBal.baseUom,
          stockState: 'quarantined',
          qtyBase: qty,
          balanceAfterBase: newQuarOnHand,
          batchNumber: incident.batch_number,
          serialNumber: incident.serial_number,
          expiryDate: incident.expiry_date
            ? typeof incident.expiry_date === 'string'
              ? incident.expiry_date
              : incident.expiry_date.toISOString().slice(0, 10)
            : null,
          sourceEntityType: 'damage_incident',
          sourceEntityId: id,
          reasonCode: 'damaged_writeoff',
          reasonNotes: input.dispositionNotes ?? 'Written off and scrapped',
          actorId: principal.userId,
          actorRole: (principal.roles[0] as string) || 'inventory_controller',
        });
      } else if (disp === 'supplier_return') {
        // Vendor claim decrement: adjustment_out
        const newQuarOnHand = quarBal.onHandQtyBase - qty;
        await this.repo.updateBalanceOnHand(client, quarBal.id, newQuarOnHand);

        dispositionLedgerEntryId = await this.repo.insertAdjustmentOutLedger(client, {
          warehouseId: incident.warehouse_id,
          clientId: incident.client_id,
          productId: incident.product_id,
          locationId: quarantineLoc,
          balanceId: quarBal.id,
          baseUom: quarBal.baseUom,
          stockState: 'quarantined',
          qtyBase: qty,
          balanceAfterBase: newQuarOnHand,
          batchNumber: incident.batch_number,
          serialNumber: incident.serial_number,
          expiryDate: incident.expiry_date
            ? typeof incident.expiry_date === 'string'
              ? incident.expiry_date
              : incident.expiry_date.toISOString().slice(0, 10)
            : null,
          sourceEntityType: 'damage_incident',
          sourceEntityId: id,
          reasonCode: 'supplier_return',
          reasonNotes: input.dispositionNotes ?? 'Returned to vendor/supplier',
          actorId: principal.userId,
          actorRole: (principal.roles[0] as string) || 'inventory_controller',
        });
      }

      await this.repo.updateDispositionExecution(client, id, input.version, {
        dispositionedBy: principal.userId,
        dispositionNotes: input.dispositionNotes ?? null,
        dispositionLedgerEntryId,
        targetLocationId: input.targetLocationId ?? null,
        qtyDispositionedBase: qty,
      });

      await this.repo.insertTimeline(client, {
        incidentId: id,
        action: 'disposition_executed',
        fromStatus: incident.status,
        toStatus: 'dispositioned',
        actorId: principal.userId,
        actorRole: (principal.roles[0] as string) || 'inventory_controller',
        notes: input.dispositionNotes ?? 'Disposition executed successfully',
        metadata: {
          dispositionType: disp,
          qtyDispositioned: qty,
          targetLocationId: input.targetLocationId,
          ledgerEntryId: dispositionLedgerEntryId,
        },
      });

      const updated = await this.repo.getIncidentById(client, id);
      return updated!;
    });
  }

  async cancelIncident(
    principal: RequestPrincipal,
    id: string,
    notes: string,
    version: number,
  ): Promise<DamageIncident> {
    assertHasRole(principal, DAMAGE_APPROVE_ROLES);

    return withTransaction(this.db, async (client) => {
      const incident = await this.repo.lockIncidentForUpdate(client, id);
      if (!incident) {
        throw new AppError({
          statusCode: 404,
          code: 'NOT_FOUND',
          message: `Damage incident ${id} was not found.`,
        });
      }

      assertWarehouseScope(principal, incident.warehouse_id);

      if (incident.status === 'dispositioned' || incident.status === 'cancelled') {
        throw new AppError({
          statusCode: 400,
          code: 'CONFLICT',
          message: `Incident in status "${incident.status}" cannot be cancelled.`,
        });
      }

      if (incident.version !== version) {
        throw new AppError({
          statusCode: 409,
          code: 'CONFLICT',
          message: 'Concurrent update conflict on incident cancellation. Please reload and try again.',
        });
      }

      const qty = Number(incident.qty_damaged_base);
      const quarantineLoc = incident.target_location_id ?? incident.location_id;

      // Reverse quarantine transfer back to available
      const quarBal = await this.repo.lockAndGetBalance(
        client,
        incident.warehouse_id,
        incident.client_id,
        incident.product_id,
        quarantineLoc,
        'quarantined',
        incident.batch_number,
        incident.serial_number,
        incident.expiry_date
          ? typeof incident.expiry_date === 'string'
            ? incident.expiry_date
            : incident.expiry_date.toISOString().slice(0, 10)
          : null,
      );

      if (quarBal && quarBal.onHandQtyBase >= qty) {
        const availBal = await this.repo.upsertAndLockBalance(
          client,
          incident.warehouse_id,
          incident.client_id,
          incident.product_id,
          incident.location_id,
          'available',
          quarBal.baseUom,
          incident.batch_number,
          incident.serial_number,
          incident.expiry_date
            ? typeof incident.expiry_date === 'string'
              ? incident.expiry_date
              : incident.expiry_date.toISOString().slice(0, 10)
            : null,
        );

        const newQuar = quarBal.onHandQtyBase - qty;
        const newAvail = availBal.onHandQtyBase + qty;
        await this.repo.updateBalanceOnHand(client, quarBal.id, newQuar);
        await this.repo.updateBalanceOnHand(client, availBal.id, newAvail);

        await this.repo.insertStateTransferLedger(client, {
          warehouseId: incident.warehouse_id,
          clientId: incident.client_id,
          productId: incident.product_id,
          fromLocationId: quarantineLoc,
          fromBalanceId: quarBal.id,
          fromState: 'quarantined',
          fromAfter: newQuar,
          toLocationId: incident.location_id,
          toBalanceId: availBal.id,
          toState: 'available',
          toAfter: newAvail,
          baseUom: quarBal.baseUom,
          qtyBase: qty,
          batchNumber: incident.batch_number,
          serialNumber: incident.serial_number,
          expiryDate: incident.expiry_date
            ? typeof incident.expiry_date === 'string'
              ? incident.expiry_date
              : incident.expiry_date.toISOString().slice(0, 10)
            : null,
          sourceEntityType: 'damage_incident',
          sourceEntityId: id,
          reasonCode: 'damage_incident_cancelled',
          reasonNotes: notes,
          actorId: principal.userId,
          actorRole: (principal.roles[0] as string) || 'warehouse_manager',
        });
      }

      await this.repo.cancelIncident(client, id, version, notes);

      await this.repo.insertTimeline(client, {
        incidentId: id,
        action: 'incident_cancelled',
        fromStatus: incident.status,
        toStatus: 'cancelled',
        actorId: principal.userId,
        actorRole: (principal.roles[0] as string) || 'warehouse_manager',
        notes,
      });

      const updated = await this.repo.getIncidentById(client, id);
      return updated!;
    });
  }

  async addEvidence(
    principal: RequestPrincipal,
    id: string,
    input: AddDamageEvidenceInput,
  ): Promise<DamageEvidence> {
    assertHasRole(principal, DAMAGE_REPORT_ROLES);

    const incident = await this.repo.getIncidentById(this.db, id);
    if (!incident) {
      throw new AppError({
        statusCode: 404,
        code: 'NOT_FOUND',
        message: `Damage incident ${id} was not found.`,
      });
    }

    assertWarehouseScope(principal, incident.warehouseId);

    const evidence = await this.repo.addEvidence(this.db, id, input, principal.userId);

    await this.repo.insertTimeline(this.db, {
      incidentId: id,
      action: 'evidence_added',
      actorId: principal.userId,
      actorRole: (principal.roles[0] as string) || 'operator',
      notes: `Evidence attached: ${input.fileName} (${input.evidenceType})`,
      metadata: {
        evidenceId: evidence.id,
        evidenceType: input.evidenceType,
        fileName: input.fileName,
      },
    });

    return evidence;
  }
}
