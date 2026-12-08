import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../src/app.js';
import { createPool, type DbPool } from '../src/db/connection.js';
import type { TestPrincipalResolver } from '../src/middleware/auth.js';

const sfx = `emp${String(Date.now()).slice(-7)}`;

describe('Employee ID & Department separation tests', () => {
  let pool: DbPool;
  let app: FastifyInstance;
  let adminId = '';
  let warehouseId = '';

  const resolver: TestPrincipalResolver = async (req) => {
    req.principal = {
      userId: adminId,
      roles: ['warehouse_admin'],
      hasGlobalWarehouseAccess: true,
      warehouseIds: [],
    } as never;
  };

  beforeAll(async () => {
    pool = createPool({ DATABASE_URL: process.env.DATABASE_URL!, NODE_ENV: 'test' } as never)!;
    adminId = randomUUID();
    warehouseId = randomUUID();

    await pool.query(
      `INSERT INTO users (id, email, full_name, password_hash, has_global_warehouse_access)
       VALUES ($1, $2, 'Emp Test Admin', 'hash', true)`,
      [adminId, `adm-${sfx}@harda-qa.local`],
    );
    await pool.query(`INSERT INTO user_roles (user_id, role) VALUES ($1, 'warehouse_admin')`, [adminId]);

    await pool.query(
      `INSERT INTO warehouses (id, code, name, warehouse_type, status, timezone, working_days, address_line1, city, state, postal_code)
       VALUES ($1, $2, 'Emp Test WH', 'fulfilment_centre', 'active', 'Asia/Kolkata', '["mon","tue","wed","thu","fri"]'::jsonb, '100 Main', 'Harda', 'MP', '461331')`,
      [warehouseId, `WH-${sfx}`],
    );

    app = await buildApp({
      pool,
      testPrincipalResolver: resolver,
      config: { NODE_ENV: 'test' },
    } as never);
  });

  afterAll(async () => {
    await app?.close();
    await pool?.end();
  });

  it('creates, reads, updates, searches, and filters employees with independent employeeId and department', async () => {
    const createRes = await app.inject({
      method: 'POST',
      url: '/api/v1/users',
      payload: {
        email: `op-${sfx}@harda-qa.local`,
        fullName: 'Separated Fields Operator',
        employeeId: `EMP-${sfx}`,
        department: 'Inbound Receiving',
        roles: ['receiving_operator'],
        hasGlobalWarehouseAccess: false,
        warehouseIds: [warehouseId],
        onboardingMode: 'invite',
        isActive: true,
      },
    });
    expect(createRes.statusCode, createRes.body).toBe(201);
    const created = createRes.json().data.employee;
    expect(created.employeeId).toBe(`EMP-${sfx}`);
    expect(created.department).toBe('Inbound Receiving');

    // Read detail
    const detailRes = await app.inject({
      method: 'GET',
      url: `/api/v1/users/${created.id}`,
    });
    expect(detailRes.statusCode, detailRes.body).toBe(200);
    expect(detailRes.json().data.employee.employeeId).toBe(`EMP-${sfx}`);
    expect(detailRes.json().data.employee.department).toBe('Inbound Receiving');

    // Search by employeeId
    const byIdRes = await app.inject({
      method: 'GET',
      url: `/api/v1/users?search=${encodeURIComponent(`EMP-${sfx}`)}`,
    });
    expect(byIdRes.statusCode).toBe(200);
    expect(byIdRes.json().data.items.some((e: { id: string }) => e.id === created.id)).toBe(true);

    // Search by department + role filter + isActive filter
    const byDeptRes = await app.inject({
      method: 'GET',
      url: `/api/v1/users?search=${encodeURIComponent('Inbound Receiving')}&role=receiving_operator&isActive=true`,
    });
    expect(byDeptRes.statusCode).toBe(200);
    expect(byDeptRes.json().data.items.some((e: { id: string }) => e.id === created.id)).toBe(true);

    // Update department without clearing employeeId
    const patchDeptRes = await app.inject({
      method: 'PATCH',
      url: `/api/v1/users/${created.id}`,
      payload: { department: 'Outbound Dispatch' },
    });
    expect(patchDeptRes.statusCode, patchDeptRes.body).toBe(200);
    expect(patchDeptRes.json().data.employeeId).toBe(`EMP-${sfx}`);
    expect(patchDeptRes.json().data.department).toBe('Outbound Dispatch');

    // Update employeeId independently without clearing department
    const patchEmpIdRes = await app.inject({
      method: 'PATCH',
      url: `/api/v1/users/${created.id}`,
      payload: { employeeId: `EMP-NEW-${sfx}` },
    });
    expect(patchEmpIdRes.statusCode, patchEmpIdRes.body).toBe(200);
    expect(patchEmpIdRes.json().data.employeeId).toBe(`EMP-NEW-${sfx}`);
    expect(patchEmpIdRes.json().data.department).toBe('Outbound Dispatch');
  });
});
