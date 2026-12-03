import type {
  AuditLog,
  AuditLogListQuery,
  Client,
  ClientContact,
  ClientContract,
  ClientListQuery,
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
import { withTransaction, type DbPool } from '../../db/connection.js';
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

  public async listClients(query: ClientListQuery, principal?: RequestPrincipal) {
    return this.repo.listClients(this.requirePool(), query, principal);
  }

  public async getClient(clientId: string): Promise<Client> {
    const client = await this.repo.getClientById(this.requirePool(), clientId);
    if (!client) {
      throw new AppError({ statusCode: 404, code: 'NOT_FOUND', message: 'Client not found.' });
    }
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
      const allocation = await this.repo.upsertAllocation(
        tx,
        clientId,
        input.warehouseId,
        input.ownershipRule,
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
      if (overlaps.length > 0) {
        throw new AppError({
          statusCode: 409,
          code: 'CONFLICT',
          message: `Contract dates overlap with active contract "${overlaps[0]!.contractNumber}".`,
        });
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

  public async listClientAuditLogs(
    clientId: string,
    query: AuditLogListQuery,
  ): Promise<{ items: AuditLog[]; totalItems: number }> {
    await this.getClient(clientId);
    return this.repo.listClientAuditLogs(this.requirePool(), clientId, query);
  }
}
