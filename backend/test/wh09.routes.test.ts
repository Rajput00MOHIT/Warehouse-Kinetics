import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../src/app.js';
import type { TestPrincipalResolver } from '../src/middleware/auth.js';

const UUID_1 = '11111111-1111-4111-8111-111111111111';
const UUID_2 = '22222222-2222-4222-8222-222222222222';
const UUID_3 = '33333333-3333-4333-8333-333333333333';

describe('WH-09 Picking Routes — Auth, RBAC, Validation & Error Hygiene', () => {
  let app: FastifyInstance;
  let unauthApp: FastifyInstance;

  const resolver: TestPrincipalResolver = async (req) => {
    const role = (req.headers['x-actor-role'] as string | undefined) ?? 'warehouse_admin';
    const userId = (req.headers['x-actor-id'] as string | undefined) ?? UUID_1;
    const whIds = (req.headers['x-warehouse-ids'] as string | undefined)?.split(',') ?? [UUID_1];
    const global = req.headers['x-global-warehouse-access'] === 'true';
    req.principal = {
      userId,
      roles: [role as 'warehouse_admin'],
      hasGlobalWarehouseAccess: global,
      warehouseIds: whIds,
    };
  };

  beforeAll(async () => {
    app = await buildApp({
      config: { NODE_ENV: 'test' },
      pool: null,
      testPrincipalResolver: resolver,
    });
    await app.ready();

    unauthApp = await buildApp({
      config: { NODE_ENV: 'test' },
      pool: null,
    });
    await unauthApp.ready();
  });

  afterAll(async () => {
    await app?.close();
    await unauthApp?.close();
  });

  it('requires authentication on WH-09 endpoints (401)', async () => {
    const res = await unauthApp.inject({
      method: 'GET',
      url: '/api/v1/picking/tasks',
    });
    expect(res.statusCode).toBe(401);
    expect(res.json().error.code).toBe('AUTHENTICATION_REQUIRED');
  });

  it('enforces WH09_READ_ROLES, WH09_MANAGE_ROLES, and WH09_EXECUTE_ROLES', async () => {
    // receiving_operator & finance_manager denied on read
    for (const role of ['receiving_operator', 'finance_manager']) {
      const r = await app.inject({
        method: 'GET',
        url: '/api/v1/picking/tasks',
        headers: { 'x-actor-role': role },
      });
      expect(r.statusCode).toBe(403);
    }

    // picking_operator denied on manage endpoints (materialize, assign, resolve, cancel, operators)
    for (const [method, url, payload] of [
      ['POST', '/api/v1/picking/tasks/materialize', { orderId: UUID_1 }],
      ['POST', `/api/v1/picking/tasks/${UUID_1}/assign`, { assignToUserId: UUID_2, version: 1 }],
      ['POST', `/api/v1/picking/exceptions/${UUID_1}/resolve`, { resolutionAction: 'reopen', resolutionNotes: 'Reopened' }],
      ['POST', `/api/v1/picking/tasks/${UUID_1}/cancel`, { cancelReason: 'Not needed', version: 1 }],
      ['GET', `/api/v1/picking/operators?warehouseId=${UUID_1}`, undefined],
    ] as const) {
      const r = await app.inject({
        method,
        url,
        headers: { 'x-actor-role': 'picking_operator' },
        ...(payload ? { payload } : {}),
      });
      expect(r.statusCode).toBe(403);
    }

    // viewer denied on execute endpoints (claim, start, confirm-pick, report-exception)
    for (const [method, url, payload] of [
      ['POST', `/api/v1/picking/tasks/${UUID_1}/claim`, { version: 1 }],
      ['POST', `/api/v1/picking/tasks/${UUID_1}/start`, { version: 1 }],
      [
        'POST',
        `/api/v1/picking/tasks/${UUID_1}/confirm-pick`,
        {
          taskLineId: UUID_2,
          pickedQtyBase: 1,
          locationId: UUID_2,
          productId: UUID_3,
          idempotencyKey: 'k1',
          version: 1,
        },
      ],
      [
        'POST',
        `/api/v1/picking/tasks/${UUID_1}/report-exception`,
        { exceptionType: 'stock_short', affectedQtyBase: 1, reason: 'Short stock', version: 1 },
      ],
    ] as const) {
      const r = await app.inject({
        method,
        url,
        headers: { 'x-actor-role': 'viewer' },
        payload,
      });
      expect(r.statusCode).toBe(403);
    }
  });

  it('rejects invalid UUID path params, query params, and bodies with 400 VALIDATION_ERROR without leaking internals', async () => {
    const badPath = await app.inject({
      method: 'GET',
      url: '/api/v1/picking/tasks/not-a-uuid',
      headers: { 'x-actor-role': 'warehouse_manager' },
    });
    expect(badPath.statusCode).toBe(400);
    expect(badPath.json().error.code).toBe('VALIDATION_ERROR');
    expect(badPath.json().error.stack).toBeUndefined();

    const badBody = await app.inject({
      method: 'POST',
      url: `/api/v1/picking/tasks/${UUID_1}/confirm-pick`,
      headers: { 'x-actor-role': 'picking_operator' },
      payload: {
        taskLineId: UUID_2,
        pickedQtyBase: -5,
        locationId: UUID_2,
        productId: UUID_3,
        idempotencyKey: 'k1',
        version: 1,
      },
    });
    expect(badBody.statusCode).toBe(400);
    expect(badBody.json().error.code).toBe('VALIDATION_ERROR');

    const badQuery = await app.inject({
      method: 'GET',
      url: '/api/v1/picking/operators?warehouseId=bad',
      headers: { 'x-actor-role': 'warehouse_manager' },
    });
    expect(badQuery.statusCode).toBe(400);
    expect(badQuery.json().error.code).toBe('VALIDATION_ERROR');
  });

  it('enforces warehouse scope on list queries before hitting DB (403)', async () => {
    const res = await app.inject({
      method: 'GET',
      url: `/api/v1/picking/tasks?warehouseId=${randomUUID()}`,
      headers: {
        'x-actor-role': 'picking_operator',
        'x-warehouse-ids': UUID_1,
        'x-global-warehouse-access': 'false',
      },
    });
    expect(res.statusCode).toBe(403);
    expect(res.json().error.code).toBe('PERMISSION_DENIED');
  });
});
