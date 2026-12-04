import type { FastifyInstance } from 'fastify';
import type { Role } from '@ops/contracts';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildApp } from '../src/app.js';
import { createPool, type DbPool } from '../src/db/connection.js';
import { runMigrations } from '../src/db/migrator.js';
import { SchedulerService } from '../src/modules/scheduler/scheduler.service.js';

const DATABASE_URL = process.env.DATABASE_URL;
const describePg = DATABASE_URL ? describe : describe.skip;

describePg('Step 18: Postgres Job Scheduler & Auto-Create Next Tasks', () => {
  let pool: DbPool;
  let app: FastifyInstance;
  let actorRole: Role = 'warehouse_admin';
  const actorId = '11111111-1111-4111-8111-111111111111';

  beforeAll(async () => {
    pool = createPool({ DATABASE_URL: DATABASE_URL! })!;
    await runMigrations(pool);
    app = await buildApp({
      config: { NODE_ENV: 'test', DATABASE_URL: DATABASE_URL! },
      pool,
      testPrincipalResolver: async (request) => {
        request.principal = {
          userId: actorId,
          email: 'scheduler-test@ops.local',
          fullName: 'Scheduler Test User',
          roles: [actorRole],
          hasGlobalWarehouseAccess: true,
          warehouseIds: [],
          mustChangePassword: false,
        };
      },
    });
    await app.ready();
  });

  afterAll(async () => {
    await app?.close();
    await pool?.end();
  });

  it('seeds all 6 scheduled jobs, enforces admin RBAC, and executes jobs via SKIP LOCKED', async () => {
    const headers = { 'x-actor-id': actorId };
    actorRole = 'viewer';
    const forbidden = await app.inject({
      method: 'GET',
      url: '/api/v1/scheduler/jobs',
      headers,
    });
    expect(forbidden.statusCode).toBe(403);

    actorRole = 'warehouse_admin';
    const listRes = await app.inject({
      method: 'GET',
      url: '/api/v1/scheduler/jobs',
      headers,
    });
    expect(listRes.statusCode).toBe(200);
    const jobs = listRes.json().data as Array<{ jobKey: string }>;
    const keys = jobs.map((j) => j.jobKey);
    expect(keys).toEqual(
      expect.arrayContaining([
        'wh15.outbox_dispatch',
        'wh13.storage_snapshot',
        'wh07.replenishment_scan',
        'wh06.count_policy_check',
        'gate.dwell_alerts',
        'wh05.expiry_warnings',
      ]),
    );

    const runRes = await app.inject({
      method: 'POST',
      url: '/api/v1/scheduler/jobs/wh05.expiry_warnings/run',
      headers,
    });
    expect(runRes.statusCode).toBe(200);
    const ran = runRes.json().data;
    expect(ran.lastStatus).toBe('succeeded');
    expect(ran.runCount).toBeGreaterThanOrEqual(1);

    const scheduler = new SchedulerService(pool, {
      NODE_ENV: 'test',
      INTEGRATION_SECRET_KEY: 'test-integration-secret-key-32-bytes',
    });
    const dueResults = await scheduler.runDueJobs(10);
    for (const job of dueResults) {
      expect(job.lastStatus).toBe('succeeded');
    }
  });
});
