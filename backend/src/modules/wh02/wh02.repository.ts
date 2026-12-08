import { randomUUID } from 'node:crypto';
import type {
  AuditLog,
  AuditLogListQuery,
  Client,
  ClientContact,
  ClientContract,
  ClientListQuery,
  ClientWarehouseAllocation,
  RateCardRule,
} from '@ops/contracts';
import type { SqlQueryable } from '../../db/connection.js';
import { handlePgError } from '../wh01/wh01.repository.js';

interface ClientRow {
  id: string;
  code: string;
  legal_name: string;
  display_name: string;
  status: Client['status'];
  tax_country: string | null;
  tax_id_type: Client['taxIdType'];
  tax_identifier: string | null;
  billing_email: string;
  billing_address: string;
  currency: string;
  registered_address?: string | null;
  description?: string | null;
  payment_terms_days?: number | null;
  sla_config?: Record<string, unknown> | null;
  allocation_count?: string | number;
  active_contract_count?: string | number;
  created_at: Date | string;
  updated_at: Date | string;
}

interface ContactRow {
  id: string;
  client_id: string;
  name: string;
  role: ClientContact['role'];
  email: string;
  phone: string | null;
  is_primary: boolean;
  created_at: Date | string;
}

interface AllocationRow {
  id: string;
  client_id: string;
  warehouse_id: string;
  warehouse_code?: string;
  warehouse_name?: string;
  ownership_rule: ClientWarehouseAllocation['ownershipRule'];
  is_active: boolean;
  effective_from?: Date | string | null;
  effective_to?: Date | string | null;
  notes?: string | null;
  created_at: Date | string;
  updated_at: Date | string;
}

interface ContractRow {
  id: string;
  client_id: string;
  warehouse_id: string;
  warehouse_code?: string;
  contract_number: string;
  version: number;
  status: ClientContract['status'];
  effective_date: Date | string;
  expiry_date: Date | string | null;
  billing_frequency: ClientContract['billingFrequency'];
  free_storage_days: number;
  minimum_billing_amount: string | number;
  created_by: string;
  approved_by: string | null;
  approved_at: Date | string | null;
  rejection_reason: string | null;
  termination_reason: string | null;
  created_at: Date | string;
  updated_at: Date | string;
}

interface RateRuleRow {
  id: string;
  contract_id: string;
  charge_category: RateCardRule['chargeCategory'];
  activity_type: string;
  billing_unit: RateCardRule['billingUnit'];
  rate_amount: string | number;
  environment_filter: RateCardRule['environmentFilter'];
  created_at: Date | string;
}

function toIso(v: Date | string): string {
  return v instanceof Date ? v.toISOString() : new Date(v).toISOString();
}

function toIsoDate(v: Date | string): string {
  if (v instanceof Date) return v.toISOString().slice(0, 10);
  return String(v).slice(0, 10);
}

function mapClient(row: ClientRow): Client {
  return {
    id: row.id,
    code: row.code,
    legalName: row.legal_name,
    displayName: row.display_name,
    status: row.status,
    taxCountry: row.tax_country,
    taxIdType: row.tax_id_type,
    taxIdentifier: row.tax_identifier,
    billingEmail: row.billing_email,
    billingAddress: row.billing_address,
    currency: row.currency,
    registeredAddress: row.registered_address ?? null,
    description: row.description ?? null,
    paymentTermsDays: row.payment_terms_days ?? null,
    slaConfig: row.sla_config ?? {},
    ...(row.allocation_count !== undefined ? { allocationCount: Number(row.allocation_count) } : {}),
    ...(row.active_contract_count !== undefined
      ? { activeContractCount: Number(row.active_contract_count) }
      : {}),
    createdAt: toIso(row.created_at),
    updatedAt: toIso(row.updated_at),
  };
}

function mapContact(row: ContactRow): ClientContact {
  return {
    id: row.id,
    clientId: row.client_id,
    name: row.name,
    role: row.role,
    email: row.email,
    phone: row.phone,
    isPrimary: row.is_primary,
    createdAt: toIso(row.created_at),
  };
}

function mapAllocation(row: AllocationRow): ClientWarehouseAllocation {
  return {
    id: row.id,
    clientId: row.client_id,
    warehouseId: row.warehouse_id,
    ...(row.warehouse_code !== undefined ? { warehouseCode: row.warehouse_code } : {}),
    ...(row.warehouse_name !== undefined ? { warehouseName: row.warehouse_name } : {}),
    ownershipRule: row.ownership_rule,
    isActive: row.is_active,
    effectiveFrom: row.effective_from ? toIsoDate(row.effective_from) : null,
    effectiveTo: row.effective_to ? toIsoDate(row.effective_to) : null,
    notes: row.notes ?? null,
    createdAt: toIso(row.created_at),
    updatedAt: toIso(row.updated_at),
  };
}

function mapRule(row: RateRuleRow): RateCardRule {
  return {
    id: row.id,
    contractId: row.contract_id,
    chargeCategory: row.charge_category,
    activityType: row.activity_type,
    billingUnit: row.billing_unit,
    rateAmount: Number(row.rate_amount),
    environmentFilter: row.environment_filter,
    createdAt: toIso(row.created_at),
  };
}

function mapContract(row: ContractRow, rules?: RateCardRule[]): ClientContract {
  return {
    id: row.id,
    clientId: row.client_id,
    warehouseId: row.warehouse_id,
    ...(row.warehouse_code !== undefined ? { warehouseCode: row.warehouse_code } : {}),
    contractNumber: row.contract_number,
    version: Number(row.version),
    status: row.status,
    effectiveDate: toIsoDate(row.effective_date),
    expiryDate: row.expiry_date ? toIsoDate(row.expiry_date) : null,
    billingFrequency: row.billing_frequency,
    freeStorageDays: Number(row.free_storage_days),
    minimumBillingAmount: Number(row.minimum_billing_amount),
    createdBy: row.created_by,
    approvedBy: row.approved_by,
    approvedAt: row.approved_at ? toIso(row.approved_at) : null,
    rejectionReason: row.rejection_reason,
    terminationReason: row.termination_reason,
    ...(rules ? { rules } : {}),
    createdAt: toIso(row.created_at),
    updatedAt: toIso(row.updated_at),
  };
}

export class Wh02Repository {
  public async listClients(
    db: SqlQueryable,
    query: ClientListQuery,
    principal?: { hasGlobalWarehouseAccess: boolean; warehouseIds: string[] },
  ): Promise<{ items: Client[]; totalItems: number }> {
    const conditions: string[] = [];
    const params: unknown[] = [];

    if (query.status) {
      params.push(query.status);
      conditions.push(`c.status = $${params.length}`);
    }
    if (query.search) {
      params.push(`%${query.search}%`);
      conditions.push(
        `(c.code ILIKE $${params.length} OR c.legal_name ILIKE $${params.length} OR c.display_name ILIKE $${params.length})`,
      );
    }
    if (query.warehouseId) {
      params.push(query.warehouseId);
      conditions.push(
        `EXISTS (
           SELECT 1 FROM client_warehouse_allocations cwa
           WHERE cwa.client_id = c.id
             AND cwa.is_active = true
             AND cwa.warehouse_id = $${params.length}
         )`,
      );
    }
    if (query.allocatedToMyWarehouses && principal && !principal.hasGlobalWarehouseAccess) {
      if (principal.warehouseIds.length === 0) {
        return { items: [], totalItems: 0 };
      }
      params.push(principal.warehouseIds);
      conditions.push(
        `EXISTS (
           SELECT 1 FROM client_warehouse_allocations cwa
           WHERE cwa.client_id = c.id
             AND cwa.is_active = true
             AND cwa.warehouse_id = ANY($${params.length})
         )`,
      );
    }

    const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
    const countRes = await db.query<{ count: string }>(
      `SELECT COUNT(*)::text AS count FROM clients c ${whereClause}`,
      params,
    );
    const totalItems = Number(countRes.rows[0]?.count ?? 0);

    const offset = (query.page - 1) * query.pageSize;
    params.push(query.pageSize, offset);

    const rowsRes = await db.query<ClientRow>(
      `SELECT c.*,
              COALESCE(ac.cnt, 0) AS allocation_count,
              COALESCE(cc.cnt, 0) AS active_contract_count
       FROM clients c
       LEFT JOIN (SELECT client_id, COUNT(*) AS cnt FROM client_warehouse_allocations WHERE is_active = true GROUP BY client_id) ac
         ON ac.client_id = c.id
       LEFT JOIN (SELECT client_id, COUNT(*) AS cnt FROM client_contracts WHERE status = 'active' GROUP BY client_id) cc
         ON cc.client_id = c.id
       ${whereClause}
       ORDER BY c.created_at DESC, c.id ASC
       LIMIT $${params.length - 1} OFFSET $${params.length}`,
      params,
    );

    return { items: rowsRes.rows.map(mapClient), totalItems };
  }

  public async getClientById(db: SqlQueryable, id: string): Promise<Client | null> {
    const res = await db.query<ClientRow>(
      `SELECT c.*,
              COALESCE(ac.cnt, 0) AS allocation_count,
              COALESCE(cc.cnt, 0) AS active_contract_count
       FROM clients c
       LEFT JOIN (SELECT client_id, COUNT(*) AS cnt FROM client_warehouse_allocations WHERE is_active = true GROUP BY client_id) ac
         ON ac.client_id = c.id
       LEFT JOIN (SELECT client_id, COUNT(*) AS cnt FROM client_contracts WHERE status = 'active' GROUP BY client_id) cc
         ON cc.client_id = c.id
       WHERE c.id = $1`,
      [id],
    );
    return res.rows[0] ? mapClient(res.rows[0]) : null;
  }

  public async insertClient(
    db: SqlQueryable,
    data: Omit<Client, 'id' | 'createdAt' | 'updatedAt' | 'allocationCount' | 'activeContractCount'>,
  ): Promise<Client> {
    const id = randomUUID();
    const hasExtended =
      data.registeredAddress !== undefined ||
      data.description !== undefined ||
      data.paymentTermsDays !== undefined ||
      data.slaConfig !== undefined;
    try {
      const res = hasExtended
        ? await db.query<ClientRow>(
            `INSERT INTO clients (
               id, code, legal_name, display_name, status,
               tax_country, tax_id_type, tax_identifier,
               billing_email, billing_address, currency,
               registered_address, description, payment_terms_days, sla_config
             ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15::jsonb)
             RETURNING *`,
            [
              id,
              data.code,
              data.legalName,
              data.displayName,
              data.status,
              data.taxCountry,
              data.taxIdType,
              data.taxIdentifier,
              data.billingEmail,
              data.billingAddress,
              data.currency,
              data.registeredAddress ?? null,
              data.description ?? null,
              data.paymentTermsDays ?? null,
              JSON.stringify(data.slaConfig ?? {}),
            ],
          )
        : await db.query<ClientRow>(
            `INSERT INTO clients (
               id, code, legal_name, display_name, status,
               tax_country, tax_id_type, tax_identifier,
               billing_email, billing_address, currency
             ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)
             RETURNING *`,
            [
              id,
              data.code,
              data.legalName,
              data.displayName,
              data.status,
              data.taxCountry,
              data.taxIdType,
              data.taxIdentifier,
              data.billingEmail,
              data.billingAddress,
              data.currency,
            ],
          );
      return mapClient(res.rows[0]!);
    } catch (err) {
      handlePgError(err, `Client code "${data.code}" already exists.`);
    }
  }

  public async updateClient(
    db: SqlQueryable,
    id: string,
    fields: Record<string, unknown>,
  ): Promise<Client | null> {
    const res = await db.query<ClientRow>(
      `UPDATE clients
       SET legal_name = COALESCE($2, legal_name),
           display_name = COALESCE($3, display_name),
           tax_country = COALESCE($4, tax_country),
           tax_id_type = COALESCE($5, tax_id_type),
           tax_identifier = COALESCE($6, tax_identifier),
           billing_email = COALESCE($7, billing_email),
           billing_address = COALESCE($8, billing_address),
           currency = COALESCE($9, currency),
           status = COALESCE($10, status),
           updated_at = CURRENT_TIMESTAMP
       WHERE id = $1
       RETURNING *`,
      [
        id,
        fields.legalName ?? null,
        fields.displayName ?? null,
        fields.taxCountry ?? null,
        fields.taxIdType ?? null,
        fields.taxIdentifier ?? null,
        fields.billingEmail ?? null,
        fields.billingAddress ?? null,
        fields.currency ?? null,
        fields.status ?? null,
      ],
    );
    return res.rows[0] ? mapClient(res.rows[0]) : null;
  }

  public async listContacts(db: SqlQueryable, clientId: string): Promise<ClientContact[]> {
    const res = await db.query<ContactRow>(
      `SELECT * FROM client_contacts WHERE client_id = $1 ORDER BY is_primary DESC, created_at ASC`,
      [clientId],
    );
    return res.rows.map(mapContact);
  }

  public async insertContact(
    db: SqlQueryable,
    data: Omit<ClientContact, 'id' | 'createdAt'>,
  ): Promise<ClientContact> {
    const id = randomUUID();
    const res = await db.query<ContactRow>(
      `INSERT INTO client_contacts (id, client_id, name, role, email, phone, is_primary)
       VALUES ($1,$2,$3,$4,$5,$6,$7)
       RETURNING *`,
      [id, data.clientId, data.name, data.role, data.email, data.phone, data.isPrimary],
    );
    return mapContact(res.rows[0]!);
  }

  public async listAllocations(
    db: SqlQueryable,
    clientId: string,
  ): Promise<ClientWarehouseAllocation[]> {
    const res = await db.query<AllocationRow>(
      `SELECT a.*, w.code AS warehouse_code, w.name AS warehouse_name
       FROM client_warehouse_allocations a
       JOIN warehouses w ON w.id = a.warehouse_id
       WHERE a.client_id = $1
       ORDER BY w.code ASC`,
      [clientId],
    );
    return res.rows.map(mapAllocation);
  }

  public async getAllocation(
    db: SqlQueryable,
    clientId: string,
    warehouseId: string,
  ): Promise<ClientWarehouseAllocation | null> {
    const res = await db.query<AllocationRow>(
      `SELECT a.*, w.code AS warehouse_code, w.name AS warehouse_name
       FROM client_warehouse_allocations a
       JOIN warehouses w ON w.id = a.warehouse_id
       WHERE a.client_id = $1 AND a.warehouse_id = $2`,
      [clientId, warehouseId],
    );
    return res.rows[0] ? mapAllocation(res.rows[0]) : null;
  }

  public async upsertAllocation(
    db: SqlQueryable,
    clientId: string,
    warehouseId: string,
    ownershipRule: ClientWarehouseAllocation['ownershipRule'],
    extra?: {
      effectiveFrom?: string | null;
      effectiveTo?: string | null;
      notes?: string | null;
    },
  ): Promise<ClientWarehouseAllocation> {
    const existing = await this.getAllocation(db, clientId, warehouseId);
    const hasExtra =
      extra?.effectiveFrom !== undefined ||
      extra?.effectiveTo !== undefined ||
      extra?.notes !== undefined;
    if (existing) {
      if (hasExtra) {
        await db.query(
          `UPDATE client_warehouse_allocations
           SET ownership_rule = $3,
               is_active = true,
               effective_from = COALESCE($4::date, effective_from),
               effective_to = COALESCE($5::date, effective_to),
               notes = COALESCE($6, notes),
               updated_at = CURRENT_TIMESTAMP
           WHERE client_id = $1 AND warehouse_id = $2`,
          [
            clientId,
            warehouseId,
            ownershipRule,
            extra?.effectiveFrom ?? null,
            extra?.effectiveTo ?? null,
            extra?.notes ?? null,
          ],
        );
      } else {
        await db.query(
          `UPDATE client_warehouse_allocations
           SET ownership_rule = $3, is_active = true, updated_at = CURRENT_TIMESTAMP
           WHERE client_id = $1 AND warehouse_id = $2`,
          [clientId, warehouseId, ownershipRule],
        );
      }
      return (await this.getAllocation(db, clientId, warehouseId))!;
    }

    const id = randomUUID();
    try {
      await db.query(
        hasExtra
          ? `INSERT INTO client_warehouse_allocations (
               id, client_id, warehouse_id, ownership_rule, is_active,
               effective_from, effective_to, notes
             ) VALUES ($1,$2,$3,$4,true,$5,$6,$7)`
          : `INSERT INTO client_warehouse_allocations (id, client_id, warehouse_id, ownership_rule, is_active)
             VALUES ($1,$2,$3,$4,true)`,
        hasExtra
          ? [
              id,
              clientId,
              warehouseId,
              ownershipRule,
              extra?.effectiveFrom ?? null,
              extra?.effectiveTo ?? null,
              extra?.notes ?? null,
            ]
          : [id, clientId, warehouseId, ownershipRule],
      );
      return (await this.getAllocation(db, clientId, warehouseId))!;
    } catch (err) {
      handlePgError(err, 'Invalid client or warehouse for allocation.');
    }
  }

  public async deactivateAllocation(
    db: SqlQueryable,
    clientId: string,
    warehouseId: string,
  ): Promise<ClientWarehouseAllocation | null> {
    await db.query(
      `UPDATE client_warehouse_allocations
       SET is_active = false, updated_at = CURRENT_TIMESTAMP
       WHERE client_id = $1 AND warehouse_id = $2`,
      [clientId, warehouseId],
    );
    return this.getAllocation(db, clientId, warehouseId);
  }

  public async hasClientWarehouseAccess(
    db: SqlQueryable,
    clientId: string,
    warehouseIds: string[],
  ): Promise<boolean> {
    if (warehouseIds.length === 0) return false;
    const res = await db.query<{ exists: boolean }>(
      `SELECT EXISTS(
         SELECT 1 FROM client_warehouse_allocations
         WHERE client_id = $1 AND warehouse_id::text = ANY($2::text[])
       ) AS exists`,
      [clientId, warehouseIds],
    );
    return Boolean(res.rows[0]?.exists);
  }

  public async countWh01ClientReferences(db: SqlQueryable, clientId: string): Promise<number> {
    const zRes = await db.query<{ count: string }>(
      `SELECT COUNT(*)::text AS count FROM zones WHERE default_client_id::text = $1`,
      [clientId],
    );
    const lRes = await db.query<{ count: string }>(
      `SELECT COUNT(*)::text AS count FROM locations WHERE override_client_id::text = $1`,
      [clientId],
    );
    return Number(zRes.rows[0]?.count ?? 0) + Number(lRes.rows[0]?.count ?? 0);
  }

  public async listContracts(db: SqlQueryable, clientId: string): Promise<ClientContract[]> {
    const res = await db.query<ContractRow>(
      `SELECT c.*, w.code AS warehouse_code
       FROM client_contracts c
       JOIN warehouses w ON w.id = c.warehouse_id
       WHERE c.client_id = $1
       ORDER BY c.created_at DESC`,
      [clientId],
    );

    const results: ClientContract[] = [];
    for (const row of res.rows) {
      const rules = await this.listRateRules(db, row.id);
      results.push(mapContract(row, rules));
    }
    return results;
  }

  public async getContractById(
    db: SqlQueryable,
    clientId: string,
    contractId: string,
  ): Promise<ClientContract | null> {
    const res = await db.query<ContractRow>(
      `SELECT c.*, w.code AS warehouse_code
       FROM client_contracts c
       JOIN warehouses w ON w.id = c.warehouse_id
       WHERE c.client_id = $1 AND c.id = $2`,
      [clientId, contractId],
    );
    if (!res.rows[0]) return null;
    const rules = await this.listRateRules(db, contractId);
    return mapContract(res.rows[0], rules);
  }

  public async listRateRules(db: SqlQueryable, contractId: string): Promise<RateCardRule[]> {
    const res = await db.query<RateRuleRow>(
      `SELECT * FROM rate_card_rules WHERE contract_id = $1 ORDER BY charge_category ASC, activity_type ASC`,
      [contractId],
    );
    return res.rows.map(mapRule);
  }

  public async insertContract(
    db: SqlQueryable,
    data: {
      clientId: string;
      warehouseId: string;
      contractNumber: string;
      version: number;
      effectiveDate: string;
      expiryDate: string | null;
      billingFrequency: ClientContract['billingFrequency'];
      freeStorageDays: number;
      minimumBillingAmount: number;
      createdBy: string;
    },
  ): Promise<ClientContract> {
    const id = randomUUID();
    try {
      await db.query(
        `INSERT INTO client_contracts (
           id, client_id, warehouse_id, contract_number, version, status,
           effective_date, expiry_date, billing_frequency, free_storage_days,
           minimum_billing_amount, created_by
         ) VALUES ($1,$2,$3,$4,$5,'draft',$6,$7,$8,$9,$10,$11)`,
        [
          id,
          data.clientId,
          data.warehouseId,
          data.contractNumber,
          data.version,
          data.effectiveDate,
          data.expiryDate,
          data.billingFrequency,
          data.freeStorageDays,
          data.minimumBillingAmount,
          data.createdBy,
        ],
      );
      return (await this.getContractById(db, data.clientId, id))!;
    } catch (err) {
      handlePgError(err, `Contract number "${data.contractNumber}" already exists.`);
    }
  }

  public async insertRateRule(
    db: SqlQueryable,
    contractId: string,
    rule: Omit<RateCardRule, 'id' | 'contractId' | 'createdAt'>,
  ): Promise<RateCardRule> {
    const id = randomUUID();
    const scopeKey = `${rule.chargeCategory}:${rule.activityType.toLowerCase()}:${rule.billingUnit}:${rule.environmentFilter ?? 'ALL'}`;
    try {
      const res = await db.query<RateRuleRow>(
        `INSERT INTO rate_card_rules (
           id, contract_id, charge_category, activity_type, billing_unit,
           rate_amount, environment_filter, scope_key
         ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)
         RETURNING *`,
        [
          id,
          contractId,
          rule.chargeCategory,
          rule.activityType,
          rule.billingUnit,
          rule.rateAmount,
          rule.environmentFilter,
          scopeKey,
        ],
      );
      return mapRule(res.rows[0]!);
    } catch (err) {
      handlePgError(
        err,
        `Duplicate rate rule for ${rule.chargeCategory}/${rule.activityType}/${rule.billingUnit}.`,
      );
    }
  }

  public async findOverlappingActiveContracts(
    db: SqlQueryable,
    clientId: string,
    warehouseId: string,
    effectiveDate: string,
    expiryDate: string | null,
    excludeContractId?: string,
  ): Promise<ClientContract[]> {
    const res = await db.query<ContractRow>(
      `SELECT c.*, w.code AS warehouse_code
       FROM client_contracts c
       JOIN warehouses w ON w.id = c.warehouse_id
       WHERE c.client_id = $1
         AND c.warehouse_id = $2
         AND c.status = 'active'
         AND ($5::uuid IS NULL OR c.id <> $5)
         AND (c.expiry_date IS NULL OR c.expiry_date >= $3::date)
         AND ($4::date IS NULL OR c.effective_date <= $4::date)`,
      [clientId, warehouseId, effectiveDate, expiryDate, excludeContractId ?? null],
    );
    return res.rows.map((r) => mapContract(r));
  }

  public async updateContractStatus(
    db: SqlQueryable,
    contractId: string,
    patch: {
      status: ClientContract['status'];
      approvedBy?: string;
      approvedAt?: string;
      rejectionReason?: string;
      terminationReason?: string;
    },
  ): Promise<void> {
    await db.query(
      `UPDATE client_contracts
       SET status = $2,
           approved_by = COALESCE($3, approved_by),
           approved_at = COALESCE($4::timestamptz, approved_at),
           rejection_reason = COALESCE($5, rejection_reason),
           termination_reason = COALESCE($6, termination_reason),
           updated_at = CURRENT_TIMESTAMP
       WHERE id = $1`,
      [
        contractId,
        patch.status,
        patch.approvedBy ?? null,
        patch.approvedAt ?? null,
        patch.rejectionReason ?? null,
        patch.terminationReason ?? null,
      ],
    );
  }

  public async listClientAuditLogs(
    db: SqlQueryable,
    clientId: string,
    query: AuditLogListQuery,
  ): Promise<{ items: AuditLog[]; totalItems: number }> {
    const countRes = await db.query<{ count: string }>(
      `SELECT COUNT(*)::text AS count
       FROM audit_logs
       WHERE (entity_type = 'client' AND entity_id = $1)
          OR (entity_type = 'client_contract' AND entity_id IN (SELECT id FROM client_contracts WHERE client_id = $1))`,
      [clientId],
    );
    const totalItems = Number(countRes.rows[0]?.count ?? 0);

    const offset = (query.page - 1) * query.pageSize;
    const rowsRes = await db.query<{
      id: string;
      entity_type: AuditLog['entityType'];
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
    }>(
      `SELECT *
       FROM audit_logs
       WHERE (entity_type = 'client' AND entity_id = $1)
          OR (entity_type = 'client_contract' AND entity_id IN (SELECT id FROM client_contracts WHERE client_id = $1))
       ORDER BY created_at DESC
       LIMIT $2 OFFSET $3`,
      [clientId, query.pageSize, offset],
    );

    return {
      items: rowsRes.rows.map((r) => ({
        id: r.id,
        entityType: r.entity_type,
        entityId: r.entity_id,
        warehouseId: r.warehouse_id,
        action: r.action,
        actorId: r.actor_id,
        actorRole: r.actor_role,
        sourceSystem: r.source_system,
        requestId: r.request_id,
        previousValue: r.previous_value,
        newValue: r.new_value,
        reason: r.reason,
        createdAt: toIso(r.created_at),
      })),
      totalItems,
    };
  }
}
