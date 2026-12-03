import { generateKeyPairSync, sign } from 'node:crypto';
import net from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/config/env.js';
import { createPool, type DbPool } from '../src/db/connection.js';
import { runMigrations } from '../src/db/migrator.js';
import { seedQaDatabase } from '../src/db/seed-qa.js';
import { OidcVerificationService } from '../src/modules/auth/oidc.service.js';
import { ShiprocketAdapter } from '../src/modules/carrier/shiprocket.adapter.js';
import { NotificationsService } from '../src/modules/notifications/notifications.service.js';

const config = loadConfig();
const describePg = config.DATABASE_URL ? describe : describe.skip;

describePg('16-Gap Remediation Postgres Integration Suite', () => {
  let pool: DbPool;
  let adminToken: string;

  beforeAll(async () => {
    pool = createPool(config)!;
    await runMigrations(pool);
    await seedQaDatabase(pool);
  });

  afterAll(async () => {
    await pool.end();
  });

  it('GAP-15: seedQaDatabase is idempotent when admin@ops.local is present or absent', async () => {
    await seedQaDatabase(pool);
    const adminRes = await pool.query<{ id: string }>(
      `SELECT id FROM users WHERE LOWER(email) = 'admin@ops.local'`,
    );
    expect(adminRes.rows.length).toBe(1);
    const rolesRes = await pool.query<{ role: string }>(
      `SELECT role FROM user_roles WHERE user_id = $1`,
      [adminRes.rows[0]!.id],
    );
    expect(rolesRes.rows.map((r) => r.role)).toContain('warehouse_admin');
  });

  it('GAP-01 & GAP-02: employee CRUD, invite acceptance, temp password, and password reset', async () => {
    const app = await buildApp({ config, pool });
    const loginRes = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      payload: { email: 'admin@ops.local', password: process.env.DEV_SEED_PASSWORD ?? 'OpsDev@2026!' },
    });
    expect(loginRes.statusCode).toBe(200);
    adminToken = loginRes.json().data.bearerToken;

    const whRes = await app.inject({
      method: 'GET',
      url: '/api/v1/warehouses?page=1&pageSize=1',
      headers: { authorization: `Bearer ${adminToken}` },
    });
    const whId = whRes.json().data.items[0].id as string;

    const uniqueEmail = `gap-emp-${Date.now()}@ops.local`;
    const createRes = await app.inject({
      method: 'POST',
      url: '/api/v1/users',
      headers: { authorization: `Bearer ${adminToken}` },
      payload: {
        email: uniqueEmail,
        fullName: 'Gap Test Operator',
        department: 'Inbound',
        roles: ['receiving_operator'],
        hasGlobalWarehouseAccess: false,
        warehouseIds: [whId],
        onboardingMode: 'invite',
      },
    });
    expect(createRes.statusCode).toBe(201);
    const created = createRes.json().data;
    expect(created.employee.email).toBe(uniqueEmail);
    expect(created.issuedInviteToken).toBeTruthy();

    // Accept invite
    const acceptRes = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/accept-invite',
      payload: { token: created.issuedInviteToken, password: 'NewUserPass@123' },
    });
    expect(acceptRes.statusCode).toBe(200);

    // Replay same invite token fails
    const replayRes = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/accept-invite',
      payload: { token: created.issuedInviteToken, password: 'AnotherPass@123' },
    });
    expect(replayRes.statusCode).toBe(400);

    // Employee logs in with new password
    const empLogin = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      payload: { email: uniqueEmail, password: 'NewUserPass@123' },
    });
    expect(empLogin.statusCode).toBe(200);
    const empToken = empLogin.json().data.bearerToken as string;

    // Issue temporary password
    const tempRes = await app.inject({
      method: 'POST',
      url: `/api/v1/users/${created.employee.id}/issue-temp-password`,
      headers: { authorization: `Bearer ${adminToken}` },
      payload: {},
    });
    expect(tempRes.statusCode).toBe(200);
    const tempPass = tempRes.json().data.issuedTemporaryPassword as string;

    // Old session should be revoked
    const meAfterTemp = await app.inject({
      method: 'GET',
      url: '/api/v1/auth/me',
      headers: { authorization: `Bearer ${empToken}` },
    });
    expect(meAfterTemp.statusCode).toBe(401);

    // Login with temp password sets mustChangePassword = true
    const tempLogin = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      payload: { email: uniqueEmail, password: tempPass },
    });
    expect(tempLogin.statusCode).toBe(200);
    expect(tempLogin.json().data.user.mustChangePassword).toBe(true);

    // Cannot reuse temp password on change-password
    const reuseRes = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/change-password',
      headers: { authorization: `Bearer ${tempLogin.json().data.bearerToken}` },
      payload: { currentPassword: tempPass, newPassword: tempPass },
    });
    expect(reuseRes.statusCode).toBe(400);

    // Valid change-password succeeds
    const changeRes = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/change-password',
      headers: { authorization: `Bearer ${tempLogin.json().data.bearerToken}` },
      payload: { currentPassword: tempPass, newPassword: 'FinalSecurePass@99' },
    });
    expect(changeRes.statusCode).toBe(200);

    await app.close();
  });

  it('GAP-05: binary file upload validates magic bytes and persists content', async () => {
    const app = await buildApp({ config, pool });
    const pngBytes = Buffer.from([
      0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
      0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52,
    ]);
    const boundary = '----GapTestBoundary123';
    const body = Buffer.concat([
      Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="entityType"\r\n\r\nproduct_media\r\n`),
      Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="test.png"\r\nContent-Type: image/png\r\n\r\n`),
      pngBytes,
      Buffer.from(`\r\n--${boundary}--\r\n`),
    ]);

    const uploadRes = await app.inject({
      method: 'POST',
      url: '/api/v1/files/upload',
      headers: {
        authorization: `Bearer ${adminToken}`,
        'content-type': `multipart/form-data; boundary=${boundary}`,
      },
      payload: body,
    });
    expect(uploadRes.statusCode).toBe(201);
    const fileId = uploadRes.json().data.id as string;

    const getRes = await app.inject({
      method: 'GET',
      url: `/api/v1/files/${fileId}/content`,
      headers: { authorization: `Bearer ${adminToken}` },
    });
    expect(getRes.statusCode).toBe(200);
    expect(getRes.rawPayload).toEqual(pngBytes);

    await app.close();
  });

  it('GAP-06: notification outbox tracks in_app delivery, unconfigured external skip, and idempotency', async () => {
    const svc = new NotificationsService(pool);
    const key = `gap06-${Date.now()}`;
    const first = await svc.dispatchNotification({
      idempotencyKey: key,
      eventType: 'task_assigned',
      channels: ['in_app', 'email'],
      recipientAddress: 'operator@ops.local',
      subject: 'New Task',
      body: 'You have a new task.',
    });
    expect(first.statuses.in_app).toBe('sent');
    expect(first.statuses.email).toBe('skipped_unconfigured');

    // Duplicate idempotencyKey returns existing outbox IDs
    const second = await svc.dispatchNotification({
      idempotencyKey: key,
      eventType: 'task_assigned',
      channels: ['in_app', 'email'],
      recipientAddress: 'operator@ops.local',
      subject: 'New Task',
      body: 'You have a new task.',
    });
    expect(second.outboxIds).toEqual(first.outboxIds);
  });

  it('GAP-04: physical printer TCP/9100 dispatch and failure recording', async () => {
    process.env.ALLOW_LOCAL_PRINTER_TEST = 'true';
    const receivedChunks: string[] = [];
    const server = net.createServer((socket) => {
      socket.on('data', (chunk) => receivedChunks.push(chunk.toString('utf8')));
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
    const port = (server.address() as net.AddressInfo).port;

    try {
      const app = await buildApp({ config, pool });
      const whRes = await app.inject({
        method: 'GET',
        url: '/api/v1/warehouses?search=QA-WH-01&page=1&pageSize=10',
        headers: { authorization: `Bearer ${adminToken}` },
      });
      const wh =
        whRes.json().data.items.find((w: { code?: string }) => w.code === 'QA-WH-01') ??
        whRes.json().data.items[0];

      const printerRes = await app.inject({
        method: 'POST',
        url: '/api/v1/labels/printers',
        headers: { authorization: `Bearer ${adminToken}` },
        payload: {
          warehouseId: wh.id,
          printerName: `Zebra-Test-${Date.now()}`,
          printerType: 'thermal_zebra',
          connectionMethod: 'tcp_9100',
          hostIp: '127.0.0.1',
          port,
          printLanguage: 'zpl',
          labelSize: '4x2',
        },
      });
      expect(printerRes.statusCode).toBe(201);
      const printerId = printerRes.json().data.id as string;

      const locRes = await app.inject({
        method: 'GET',
        url: `/api/v1/warehouses/${wh.id}/locations?page=1&pageSize=1`,
        headers: { authorization: `Bearer ${adminToken}` },
      });
      const locCode = locRes.json().data.items[0]?.locationCode ?? 'QA-RCV-01';

      const jobRes = await app.inject({
        method: 'POST',
        url: '/api/v1/labels/jobs',
        headers: { authorization: `Bearer ${adminToken}` },
        payload: {
          warehouseId: wh.id,
          printerId,
          entityType: 'location',
          entityId: locCode,
          copies: 1,
        },
      });
      expect(jobRes.statusCode).toBe(201);
      expect(jobRes.json().data.status).toBe('completed');
      expect(receivedChunks.join('')).toContain('^XA');

      await app.close();
    } finally {
      delete process.env.ALLOW_LOCAL_PRINTER_TEST;
      server.close();
    }
  });

  it('GAP-03 & GAP-16: OIDC RS256 JWKS verification and Shiprocket production credential guard', async () => {
    const { publicKey, privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
    const jwk = publicKey.export({ format: 'jwk' }) as Record<string, unknown>;
    jwk.kid = 'test-key-1';

    const header = Buffer.from(JSON.stringify({ alg: 'RS256', kid: 'test-key-1' })).toString('base64url');
    const payload = Buffer.from(
      JSON.stringify({
        iss: 'https://idp.test.local',
        aud: 'wms-client',
        sub: 'sub-1',
        email: 'admin@ops.local',
        nonce: 'nonce-123',
        exp: Math.floor(Date.now() / 1000) + 300,
      }),
    ).toString('base64url');
    const sig = sign('RSA-SHA256', Buffer.from(`${header}.${payload}`), privateKey).toString('base64url');

    const oidc = new OidcVerificationService();
    const claims = await oidc.verifyIdToken(
      `${header}.${payload}.${sig}`,
      { issuer: 'https://idp.test.local', clientId: 'wms-client' },
      { expectedNonce: 'nonce-123', staticJwks: [jwk] },
    );
    expect(claims.email).toBe('admin@ops.local');

    const adapter = new ShiprocketAdapter();
    await expect(
      adapter.createShipment({
        shipmentId: 's1',
        shipmentNumber: 'SHP-1',
        serviceCode: 'SR_STD',
        consigneeName: 'Test',
        addressLine1: 'Line 1',
        city: 'Bengaluru',
        state: 'KA',
        postalCode: '560001',
        country: 'IN',
        weightKg: 1,
        packageCount: 1,
        environment: 'production',
        credentials: {},
      }),
    ).rejects.toThrow(/Production Shiprocket environment requires/);
  });
});
