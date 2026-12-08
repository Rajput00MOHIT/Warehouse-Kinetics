import type {
  AmendContractInput,
  AuditLog,
  AuditLogListQuery,
  Client,
  ClientContact,
  ClientContract,
  ClientListQuery,
  ClientReadinessIssue,
  ClientReadinessReport,
  ClientStatusChangeInput,
  ClientWarehouseAllocation,
  ContractReasonInput,
  CreateClientAllocationInput,
  CreateClientContactInput,
  CreateClientContractInput,
  CreateClientInput,
  CreateRateCardRuleInput,
  RateCardRule,
  UpdateClientInput,
} from '@ops/contracts';
import { withTransaction, type DbPool, type SqlQueryable } from '../../db/connection.js';
import type { RequestPrincipal } from '../../middleware/auth.js';
import { AppError } from '../../utils/errors.js';
import { Wh01Repository } from '../wh01/wh01.repository.js';
import type { AuditActorContext } from '../wh01/wh01.service.js';
import { Wh02Repository } from './wh02.repository.js';

export class Wh02Service {
  private readonly repo = new Wh02Repository();
  private readonly wh01Repo = new Wh01Repository();

  constructor(private readonly pool: DbPool | null) {}

  private requirePool(): DbPool {
    if (!this.pool) {
      throw new AppError({
        statusCode: 503,
        code: 'SERVICE_UNAVAILABLE',
        message: 'Database is not configured. Set DATABASE_URL to use WH-02 endpoints.',
      });
    }
    return this.pool;
  }

  private async assertPrincipalClientAccess(
    db: SqlQueryable,
    clientId: string,
    principal?: RequestPrincipal,
  ): Promise<void> {
    if (!principal || principal.hasGlobalWarehouseAccess) return;
    const allowed = await this.repo.hasClientWarehouseAccess(db, clientId, principal.warehouseIds);
    if (!allowed) {
      throw new AppError({
        statusCode: 403,
        code: 'PERMISSION_DENIED',
        message: 'You do not have warehouse allocation access to this client.',
      });
    }
  }

  public async listClients(query: ClientListQuery, principal?: RequestPrincipal) {
    return this.repo.listClients(this.requirePool(), query, principal);
  }

  public async getClient(clientId: string, principal?: RequestPrincipal): Promise<Client> {
    const pool = this.requirePool();
    const client = await this.repo.getClientById(pool, clientId);
    if (!client) {
      throw new AppError({ statusCode: 404, code: 'NOT_FOUND', message: 'Client not found.' });
    }
    await this.assertPrincipalClientAccess(pool, clientId, principal);
    return client;
  }

  public async createClient(input: CreateClientInput, actor: AuditActorContext): Promise<Client> {
    const pool = this.requirePool();
    return withTransaction(pool, async (tx) => {
      const created = await this.repo.insertClient(tx, {
        code: input.code,
        legalName: input.legalName,
        displayName: input.displayName,
        status: 'onboarding',
        taxCountry: input.taxCountry ?? null,
        taxIdType: input.taxIdType ?? null,
        taxIdentifier: input.taxIdentifier ?? null,
        billingEmail: input.billingEmail,
        billingAddress: input.billingAddress,
        currency: input.currency,
        ...(input.registeredAddress !== undefined ? { registeredAddress: input.registeredAddress } : {}),
        ...(input.description !== undefined ? { description: input.description } : {}),
        ...(input.paymentTermsDays !== undefined ? { paymentTermsDays: input.paymentTermsDays } : {}),
        ...(input.slaConfig !== undefined ? { slaConfig: input.slaConfig } : {}),
      });

      await this.wh01Repo.insertAuditLog(tx, {
        entityType: 'client',
        entityId: created.id,
        warehouseId: null,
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

  public async updateClient(
    clientId: string,
    input: UpdateClientInput,
    actor: AuditActorContext,
  ): Promise<Client> {
    const pool = this.requirePool();
    return withTransaction(pool, async (tx) => {
      const existing = await this.repo.getClientById(tx, clientId);
      if (!existing) {
        throw new AppError({ statusCode: 404, code: 'NOT_FOUND', message: 'Client not found.' });
      }
      const updated = (await this.repo.updateClient(tx, clientId, input))!;
      await this.wh01Repo.insertAuditLog(tx, {
        entityType: 'client',
        entityId: clientId,
        warehouseId: null,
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

  public async changeClientStatus(
    clientId: string,
    input: ClientStatusChangeInput,
    actor: AuditActorContext,
  ): Promise<Client> {
    const pool = this.requirePool();
    return withTransaction(pool, async (tx) => {
      const existing = await this.repo.getClientById(tx, clientId);
      if (!existing) {
        throw new AppError({ statusCode: 404, code: 'NOT_FOUND', message: 'Client not found.' });
      }

      if (input.status === 'active' && (existing.allocationCount ?? 0) === 0) {
        throw new AppError({
          statusCode: 400,
          code: 'VALIDATION_ERROR',
          message: 'Client must have at least one active warehouse allocation before activation.',
        });
      }

      if (input.status === 'offboarded') {
        if ((existing.activeContractCount ?? 0) > 0) {
          throw new AppError({
            statusCode: 409,
            code: 'CONFLICT',
            message: 'Cannot offboard client while active contracts exist.',
          });
        }
        const wh01Refs = await this.repo.countWh01ClientReferences(tx, clientId);
        if (wh01Refs > 0) {
          throw new AppError({
            statusCode: 409,
            code: 'CONFLICT',
            message: `Cannot offboard client: ${wh01Refs} WH-01 zone/location reference(s) still point to this client.`,
          });
        }
        try {
          const stockRes = await pool.query<{ cnt: string }>(
            `SELECT COUNT(*)::text AS cnt FROM inventory_balances WHERE client_id = $1 AND (on_hand_qty_base > 0 OR reserved_qty_base > 0)`,
            [clientId],
          );
          if (Number(stockRes.rows[0]?.cnt ?? 0) > 0) {
            throw new AppError({
              statusCode: 409,
              code: 'CONFLICT',
              message: 'Cannot offboard client while active or reserved inventory exists.',
            });
          }
        } catch (err) {
          if (err instanceof AppError) throw err;
          const pgCode = (err as { code?: string })?.code;
          const msg = err instanceof Error ? err.message : '';
          if (pgCode !== '42P01' && !msg.includes('does not exist')) throw err;
        }
      }

      const updated = (await this.repo.updateClient(tx, clientId, { status: input.status }))!;
      await this.wh01Repo.insertAuditLog(tx, {
        entityType: 'client',
        entityId: clientId,
        warehouseId: null,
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

  public async listContacts(clientId: string): Promise<ClientContact[]> {
    await this.getClient(clientId);
    return this.repo.listContacts(this.requirePool(), clientId);
  }

  public async addContact(
    clientId: string,
    input: CreateClientContactInput,
    actor: AuditActorContext,
  ): Promise<ClientContact> {
    const pool = this.requirePool();
    return withTransaction(pool, async (tx) => {
      const client = await this.repo.getClientById(tx, clientId);
      if (!client) {
        throw new AppError({ statusCode: 404, code: 'NOT_FOUND', message: 'Client not found.' });
      }
      const created = await this.repo.insertContact(tx, {
        clientId,
        name: input.name,
        role: input.role,
        email: input.email,
        phone: input.phone ?? null,
        isPrimary: input.isPrimary,
      });
      await this.wh01Repo.insertAuditLog(tx, {
        entityType: 'client',
        entityId: clientId,
        warehouseId: null,
        action: 'contact_add',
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

  public async listAllocations(clientId: string): Promise<ClientWarehouseAllocation[]> {
    await this.getClient(clientId);
    return this.repo.listAllocations(this.requirePool(), clientId);
  }

  public async allocateWarehouse(
    clientId: string,
    input: CreateClientAllocationInput,
    actor: AuditActorContext,
  ): Promise<ClientWarehouseAllocation> {
    const pool = this.requirePool();
    return withTransaction(pool, async (tx) => {
      const client = await this.repo.getClientById(tx, clientId);
      if (!client) {
        throw new AppError({ statusCode: 404, code: 'NOT_FOUND', message: 'Client not found.' });
      }
      const warehouse = await this.wh01Repo.getWarehouseById(tx, input.warehouseId);
      if (!warehouse) {
        throw new AppError({ statusCode: 404, code: 'NOT_FOUND', message: 'Warehouse not found.' });
      }
      if (warehouse.status === 'inactive') {
        throw new AppError({
          statusCode: 409,
          code: 'CONFLICT',
          message: `Cannot allocate client to inactive warehouse "${warehouse.code}".`,
        });
      }
      const allocation = await this.repo.upsertAllocation(
        tx,
        clientId,
        input.warehouseId,
        input.ownershipRule,
        {
          ...(input.effectiveFrom !== undefined ? { effectiveFrom: input.effectiveFrom } : {}),
          ...(input.effectiveTo !== undefined ? { effectiveTo: input.effectiveTo } : {}),
          ...(input.notes !== undefined ? { notes: input.notes } : {}),
        },
      );
      await this.wh01Repo.insertAuditLog(tx, {
        entityType: 'client',
        entityId: clientId,
        warehouseId: input.warehouseId,
        action: 'allocation_upsert',
        actorId: actor.actorId,
        actorRole: actor.actorRole,
        sourceSystem: 'web_api',
        requestId: actor.requestId,
        previousValue: null,
        newValue: allocation as unknown as Record<string, unknown>,
        reason: null,
      });
      return allocation;
    });
  }

  public async listContracts(clientId: string): Promise<ClientContract[]> {
    await this.getClient(clientId);
    return this.repo.listContracts(this.requirePool(), clientId);
  }

  public async createContract(
    clientId: string,
    input: CreateClientContractInput,
    actor: AuditActorContext,
  ): Promise<ClientContract> {
    const pool = this.requirePool();
    return withTransaction(pool, async (tx) => {
      const client = await this.repo.getClientById(tx, clientId);
      if (!client) {
        throw new AppError({ statusCode: 404, code: 'NOT_FOUND', message: 'Client not found.' });
      }
      const allocation = await this.repo.getAllocation(tx, clientId, input.warehouseId);
      if (!allocation || !allocation.isActive) {
        throw new AppError({
          statusCode: 409,
          code: 'CONFLICT',
          message: 'Client must be allocated to the target warehouse before creating a contract.',
        });
      }

      const existingContracts = await this.repo.listContracts(tx, clientId);
      const maxVersion = existingContracts
        .filter((c) => c.warehouseId === input.warehouseId)
        .reduce((acc, c) => Math.max(acc, c.version), 0);

      const created = await this.repo.insertContract(tx, {
        clientId,
        warehouseId: input.warehouseId,
        contractNumber: input.contractNumber,
        version: maxVersion + 1,
        effectiveDate: input.effectiveDate,
        expiryDate: input.expiryDate ?? null,
        billingFrequency: input.billingFrequency,
        freeStorageDays: input.freeStorageDays,
        minimumBillingAmount: input.minimumBillingAmount,
        createdBy: actor.actorId,
      });

      for (const rule of input.rules) {
        await this.repo.insertRateRule(tx, created.id, {
          chargeCategory: rule.chargeCategory,
          activityType: rule.activityType,
          billingUnit: rule.billingUnit,
          rateAmount: rule.rateAmount,
          environmentFilter: rule.environmentFilter ?? null,
        });
      }

      const full = (await this.repo.getContractById(tx, clientId, created.id))!;
      await this.wh01Repo.insertAuditLog(tx, {
        entityType: 'client_contract',
        entityId: full.id,
        warehouseId: input.warehouseId,
        action: 'create',
        actorId: actor.actorId,
        actorRole: actor.actorRole,
        sourceSystem: 'web_api',
        requestId: actor.requestId,
        previousValue: null,
        newValue: full as unknown as Record<string, unknown>,
        reason: null,
      });
      return full;
    });
  }

  public async addRateRule(
    clientId: string,
    contractId: string,
    input: CreateRateCardRuleInput,
    actor: AuditActorContext,
  ): Promise<RateCardRule> {
    const pool = this.requirePool();
    return withTransaction(pool, async (tx) => {
      const contract = await this.repo.getContractById(tx, clientId, contractId);
      if (!contract) {
        throw new AppError({ statusCode: 404, code: 'NOT_FOUND', message: 'Contract not found.' });
      }
      if (contract.status !== 'draft') {
        throw new AppError({
          statusCode: 409,
          code: 'CONFLICT',
          message: `Cannot modify rate card rules when contract is "${contract.status}". Create a new contract version instead.`,
        });
      }

      const rule = await this.repo.insertRateRule(tx, contractId, {
        chargeCategory: input.chargeCategory,
        activityType: input.activityType,
        billingUnit: input.billingUnit,
        rateAmount: input.rateAmount,
        environmentFilter: input.environmentFilter ?? null,
      });

      await this.wh01Repo.insertAuditLog(tx, {
        entityType: 'client_contract',
        entityId: contractId,
        warehouseId: contract.warehouseId,
        action: 'rate_rule_add',
        actorId: actor.actorId,
        actorRole: actor.actorRole,
        sourceSystem: 'web_api',
        requestId: actor.requestId,
        previousValue: null,
        newValue: rule as unknown as Record<string, unknown>,
        reason: null,
      });

      return rule;
    });
  }

  public async submitContract(
    clientId: string,
    contractId: string,
    actor: AuditActorContext,
  ): Promise<ClientContract> {
    const pool = this.requirePool();
    return withTransaction(pool, async (tx) => {
      const contract = await this.repo.getContractById(tx, clientId, contractId);
      if (!contract) {
        throw new AppError({ statusCode: 404, code: 'NOT_FOUND', message: 'Contract not found.' });
      }
      if (contract.status !== 'draft') {
        throw new AppError({
          statusCode: 409,
          code: 'CONFLICT',
          message: 'Only draft contracts can be submitted for approval.',
        });
      }
      if (!contract.rules || contract.rules.length === 0) {
        throw new AppError({
          statusCode: 400,
          code: 'VALIDATION_ERROR',
          message: 'Contract must contain at least one rate card rule before submission.',
        });
      }
      await this.repo.updateContractStatus(tx, contractId, { status: 'pending_approval' });
      const updated = (await this.repo.getContractById(tx, clientId, contractId))!;
      await this.wh01Repo.insertAuditLog(tx, {
        entityType: 'client_contract',
        entityId: contractId,
        warehouseId: contract.warehouseId,
        action: 'submit_approval',
        actorId: actor.actorId,
        actorRole: actor.actorRole,
        sourceSystem: 'web_api',
        requestId: actor.requestId,
        previousValue: { status: contract.status },
        newValue: { status: updated.status },
        reason: null,
      });
      return updated;
    });
  }

  public async approveContract(
    clientId: string,
    contractId: string,
    actor: AuditActorContext,
  ): Promise<ClientContract> {
    const pool = this.requirePool();
    return withTransaction(pool, async (tx) => {
      const contract = await this.repo.getContractById(tx, clientId, contractId);
      if (!contract) {
        throw new AppError({ statusCode: 404, code: 'NOT_FOUND', message: 'Contract not found.' });
      }
      if (contract.status !== 'pending_approval') {
        throw new AppError({
          statusCode: 409,
          code: 'CONFLICT',
          message: 'Only pending_approval contracts can be approved.',
        });
      }
      if (contract.createdBy === actor.actorId) {
        throw new AppError({
          statusCode: 403,
          code: 'PERMISSION_DENIED',
          message: 'Separation of duties: contract creator cannot approve their own contract.',
        });
      }

      const overlaps = await this.repo.findOverlappingActiveContracts(
        tx,
        clientId,
        contract.warehouseId,
        contract.effectiveDate,
        contract.expiryDate,
        contract.id,
      );
      const amendLogRes = await tx.query<{ previous_value: { sourceContractId?: string } | null }>(
        `SELECT previous_value FROM audit_logs
         WHERE entity_type = 'client_contract' AND entity_id = $1 AND action = 'amend'
         LIMIT 1`,
        [contract.id],
      );
      const supersedesId = amendLogRes.rows[0]?.previous_value?.sourceContractId ?? null;
      const nonSupersededOverlaps = supersedesId
        ? overlaps.filter((o) => o.id !== supersedesId)
        : overlaps;
      if (nonSupersededOverlaps.length > 0) {
        throw new AppError({
          statusCode: 409,
          code: 'CONFLICT',
          message: `Contract dates overlap with active contract "${nonSupersededOverlaps[0]!.contractNumber}".`,
        });
      }
      if (supersedesId) {
        await this.repo.updateContractStatus(tx, supersedesId, { status: 'superseded' });
      }

      const approvedAt = new Date().toISOString();
      await this.repo.updateContractStatus(tx, contractId, {
        status: 'active',
        approvedBy: actor.actorId,
        approvedAt,
      });
      const updated = (await this.repo.getContractById(tx, clientId, contractId))!;

      await this.wh01Repo.insertAuditLog(tx, {
        entityType: 'client_contract',
        entityId: contractId,
        warehouseId: contract.warehouseId,
        action: 'approve',
        actorId: actor.actorId,
        actorRole: actor.actorRole,
        sourceSystem: 'web_api',
        requestId: actor.requestId,
        previousValue: { status: contract.status },
        newValue: {
          status: updated.status,
          version: updated.version,
          createdBy: updated.createdBy,
          approvedBy: updated.approvedBy,
          approvedAt: updated.approvedAt,
        },
        reason: null,
      });
      return updated;
    });
  }

  public async rejectContract(
    clientId: string,
    contractId: string,
    input: ContractReasonInput,
    actor: AuditActorContext,
  ): Promise<ClientContract> {
    const pool = this.requirePool();
    return withTransaction(pool, async (tx) => {
      const contract = await this.repo.getContractById(tx, clientId, contractId);
      if (!contract) {
        throw new AppError({ statusCode: 404, code: 'NOT_FOUND', message: 'Contract not found.' });
      }
      if (contract.status !== 'pending_approval') {
        throw new AppError({
          statusCode: 409,
          code: 'CONFLICT',
          message: 'Only pending_approval contracts can be rejected.',
        });
      }
      await this.repo.updateContractStatus(tx, contractId, {
        status: 'draft',
        rejectionReason: input.reason,
      });
      const updated = (await this.repo.getContractById(tx, clientId, contractId))!;
      await this.wh01Repo.insertAuditLog(tx, {
        entityType: 'client_contract',
        entityId: contractId,
        warehouseId: contract.warehouseId,
        action: 'reject',
        actorId: actor.actorId,
        actorRole: actor.actorRole,
        sourceSystem: 'web_api',
        requestId: actor.requestId,
        previousValue: { status: contract.status },
        newValue: { status: updated.status },
        reason: input.reason,
      });
      return updated;
    });
  }

  public async terminateContract(
    clientId: string,
    contractId: string,
    input: ContractReasonInput,
    actor: AuditActorContext,
  ): Promise<ClientContract> {
    const pool = this.requirePool();
    return withTransaction(pool, async (tx) => {
      const contract = await this.repo.getContractById(tx, clientId, contractId);
      if (!contract) {
        throw new AppError({ statusCode: 404, code: 'NOT_FOUND', message: 'Contract not found.' });
      }
      if (contract.status !== 'active') {
        throw new AppError({
          statusCode: 409,
          code: 'CONFLICT',
          message: 'Only active contracts can be terminated.',
        });
      }
      await this.repo.updateContractStatus(tx, contractId, {
        status: 'terminated',
        terminationReason: input.reason,
      });
      const updated = (await this.repo.getContractById(tx, clientId, contractId))!;
      await this.wh01Repo.insertAuditLog(tx, {
        entityType: 'client_contract',
        entityId: contractId,
        warehouseId: contract.warehouseId,
        action: 'terminate',
        actorId: actor.actorId,
        actorRole: actor.actorRole,
        sourceSystem: 'web_api',
        requestId: actor.requestId,
        previousValue: { status: contract.status },
        newValue: { status: updated.status },
        reason: input.reason,
      });
      return updated;
    });
  }

  public async deactivateAllocation(
    clientId: string,
    warehouseId: string,
    reason: string,
    actor: AuditActorContext,
    principal?: RequestPrincipal,
  ): Promise<ClientWarehouseAllocation> {
    const pool = this.requirePool();
    await this.assertPrincipalClientAccess(pool, clientId, principal);
    return withTransaction(pool, async (tx) => {
      const existing = await this.repo.getAllocation(tx, clientId, warehouseId);
      if (!existing) {
        throw new AppError({ statusCode: 404, code: 'NOT_FOUND', message: 'Allocation not found.' });
      }
      const contracts = await this.repo.listContracts(tx, clientId);
      if (contracts.some((c) => c.warehouseId === warehouseId && c.status === 'active')) {
        throw new AppError({
          statusCode: 409,
          code: 'CONFLICT',
          message: 'Cannot deactivate warehouse allocation while an active contract exists for this warehouse.',
        });
      }
      try {
        const stockRes = await pool.query<{ cnt: string }>(
          `SELECT COUNT(*)::text AS cnt FROM inventory_balances WHERE client_id = $1 AND warehouse_id = $2 AND (on_hand_qty_base > 0 OR reserved_qty_base > 0)`,
          [clientId, warehouseId],
        );
        if (Number(stockRes.rows[0]?.cnt ?? 0) > 0) {
          throw new AppError({
            statusCode: 409,
            code: 'CONFLICT',
            message: 'Cannot deactivate warehouse allocation while active or reserved inventory exists.',
          });
        }
      } catch (err) {
        if (err instanceof AppError) throw err;
        const pgCode = (err as { code?: string })?.code;
        const msg = err instanceof Error ? err.message : '';
        if (pgCode !== '42P01' && !msg.includes('does not exist')) throw err;
      }

      const updated = (await this.repo.deactivateAllocation(tx, clientId, warehouseId))!;
      await this.wh01Repo.insertAuditLog(tx, {
        entityType: 'client',
        entityId: clientId,
        warehouseId,
        action: 'allocation_deactivate',
        actorId: actor.actorId,
        actorRole: actor.actorRole,
        sourceSystem: 'web_api',
        requestId: actor.requestId,
        previousValue: existing as unknown as Record<string, unknown>,
        newValue: updated as unknown as Record<string, unknown>,
        reason,
      });
      return updated;
    });
  }

  public async amendContract(
    clientId: string,
    contractId: string,
    input: AmendContractInput,
    actor: AuditActorContext,
    principal?: RequestPrincipal,
  ): Promise<ClientContract> {
    const pool = this.requirePool();
    await this.assertPrincipalClientAccess(pool, clientId, principal);
    return withTransaction(pool, async (tx) => {
      const source = await this.repo.getContractById(tx, clientId, contractId);
      if (!source) {
        throw new AppError({ statusCode: 404, code: 'NOT_FOUND', message: 'Contract not found.' });
      }
      if (source.status !== 'active') {
        throw new AppError({
          statusCode: 409,
          code: 'CONFLICT',
          message: 'Only active contracts can be amended into a new version.',
        });
      }
      const existingContracts = await this.repo.listContracts(tx, clientId);
      const maxVersion = existingContracts
        .filter((c) => c.warehouseId === source.warehouseId)
        .reduce((acc, c) => Math.max(acc, c.version), 0);
      const nextVersion = maxVersion + 1;
      const baseNumber = source.contractNumber.replace(/-V\d+$/, '');
      const nextNumber = `${baseNumber}-V${nextVersion}`;

      const amended = await this.repo.insertContract(tx, {
        clientId,
        warehouseId: source.warehouseId,
        contractNumber: nextNumber,
        version: nextVersion,
        effectiveDate: input.effectiveDate,
        expiryDate: input.expiryDate !== undefined ? input.expiryDate : source.expiryDate,
        billingFrequency: input.billingFrequency ?? source.billingFrequency,
        freeStorageDays: input.freeStorageDays ?? source.freeStorageDays,
        minimumBillingAmount: input.minimumBillingAmount ?? source.minimumBillingAmount,
        createdBy: actor.actorId,
      });

      for (const rule of source.rules ?? []) {
        await this.repo.insertRateRule(tx, amended.id, {
          chargeCategory: rule.chargeCategory,
          activityType: rule.activityType,
          billingUnit: rule.billingUnit,
          rateAmount: rule.rateAmount,
          environmentFilter: rule.environmentFilter,
        });
      }

      const full = (await this.repo.getContractById(tx, clientId, amended.id))!;
      await this.wh01Repo.insertAuditLog(tx, {
        entityType: 'client_contract',
        entityId: full.id,
        warehouseId: source.warehouseId,
        action: 'amend',
        actorId: actor.actorId,
        actorRole: actor.actorRole,
        sourceSystem: 'web_api',
        requestId: actor.requestId,
        previousValue: { sourceContractId: source.id, version: source.version },
        newValue: { amendedContractId: full.id, version: full.version, contractNumber: full.contractNumber },
        reason: input.reason,
      });
      return full;
    });
  }

  public async getClientReadiness(
    clientId: string,
    principal?: RequestPrincipal,
  ): Promise<ClientReadinessReport> {
    const pool = this.requirePool();
    const client = await this.getClient(clientId, principal);
    const allocations = await this.repo.listAllocations(pool, clientId);
    const activeAllocs = allocations.filter((a) => a.isActive);
    const contracts = await this.repo.listContracts(pool, clientId);
    const activeContracts = contracts.filter((c) => c.status === 'active');
    const hasRateRules = activeContracts.some((c) => (c.rules?.length ?? 0) > 0);
    const contacts = await this.repo.listContacts(pool, clientId);

    let hasProducts = false;
    try {
      const prodRes = await pool.query<{ cnt: string }>(
        `SELECT COUNT(*)::text AS cnt FROM products WHERE client_id = $1 AND status = 'active'`,
        [clientId],
      );
      hasProducts = Number(prodRes.rows[0]?.cnt ?? 0) > 0;
    } catch {
      // products table may not exist in minimal 0003-only harness
    }

    const issues: ClientReadinessIssue[] = [];
    const identityOk = Boolean(client.legalName && client.billingEmail && client.billingAddress);
    if (!identityOk) {
      issues.push({
        code: 'CLIENT_IDENTITY_INCOMPLETE',
        category: 'identity',
        severity: 'blocking',
        message: 'Client legal name, billing email, or billing address is incomplete.',
        whyItMatters: 'Billing invoices and legal agreements require verified client identity.',
        recommendedCorrection: 'Update client legal name, billing email, and billing address.',
      });
    }

    const allocationsOk = activeAllocs.length > 0;
    if (!allocationsOk) {
      issues.push({
        code: 'NO_WAREHOUSE_ALLOCATION',
        category: 'allocations',
        severity: 'blocking',
        message: 'No active warehouse allocation is configured for this client.',
        whyItMatters: 'Client inventory, contracts, and receiving require at least one allocated warehouse.',
        recommendedCorrection: 'Allocate this client to an active warehouse.',
      });
    }

    const contractsOk = activeContracts.length > 0;
    if (!contractsOk) {
      issues.push({
        code: 'NO_ACTIVE_CONTRACT',
        category: 'contracts',
        severity: 'warning',
        message: 'No approved active commercial contract exists for this client.',
        whyItMatters: 'WH-13 billing cannot price storage or handling events without an active approved contract.',
        recommendedCorrection: 'Create a contract with rate rules, submit for approval, and have Finance/Owner approve it.',
      });
    }

    if (contractsOk && !hasRateRules) {
      issues.push({
        code: 'NO_RATE_RULES',
        category: 'rate_rules',
        severity: 'warning',
        message: 'Active contract has no rate card rules configured.',
        whyItMatters: 'Billable warehouse events will have no matching rate.',
        recommendedCorrection: 'Amend the contract to add approved rate card rules.',
      });
    }

    const contactsOk = contacts.length > 0;
    if (!contactsOk) {
      issues.push({
        code: 'NO_CLIENT_CONTACTS',
        category: 'contacts',
        severity: 'informational',
        message: 'No operational or billing contacts are recorded.',
        whyItMatters: 'Exception escalations and invoice notifications rely on recorded contacts.',
        recommendedCorrection: 'Add at least one operations or billing contact.',
      });
    }

    if (!hasProducts) {
      issues.push({
        code: 'NO_ACTIVE_PRODUCTS',
        category: 'products',
        severity: 'informational',
        message: 'No active SKUs are onboarded for this client yet.',
        whyItMatters: 'Inbound receiving requires active SKUs in WH-03.',
        recommendedCorrection: 'Onboard client SKUs in WH-03 before live receiving.',
      });
    }

    const blockingCount = issues.filter((i) => i.severity === 'blocking').length;
    const warningCount = issues.filter((i) => i.severity === 'warning').length;
    const informationalCount = issues.filter((i) => i.severity === 'informational').length;

    return {
      clientId: client.id,
      clientCode: client.code,
      status: client.status,
      canActivate: blockingCount === 0,
      blockingCount,
      warningCount,
      informationalCount,
      categories: {
        identity: identityOk,
        allocations: allocationsOk,
        contracts: contractsOk,
        rateRules: hasRateRules,
        contacts: contactsOk,
        products: hasProducts,
      },
      issues,
    };
  }

  public async listClientAuditLogs(
    clientId: string,
    query: AuditLogListQuery,
  ): Promise<{ items: AuditLog[]; totalItems: number }> {
    await this.getClient(clientId);
    return this.repo.listClientAuditLogs(this.requirePool(), clientId, query);
  }
}
