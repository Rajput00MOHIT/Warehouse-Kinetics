import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { createPool, type DbPool } from '../src/db/connection.js';
import { runMigrations } from '../src/db/migrator.js';
import { buildApp } from '../src/app.js';
import { headerTestPrincipalResolver } from './testAuthHelper.js';

const hasLiveDb = Boolean(process.env.DATABASE_URL);

describe.skipIf(!hasLiveDb)('WH-03 Product Media Management Integration', () => {
  let pool: DbPool;
  let app: FastifyInstance;
  const suffix = Date.now().toString(36).toUpperCase();
  let clientId: string;
  let productId: string;

  beforeAll(async () => {
    pool = createPool({ DATABASE_URL: process.env.DATABASE_URL! })!;
    await runMigrations(pool);
    app = await buildApp({
      config: { NODE_ENV: 'test' },
      pool,
      testPrincipalResolver: headerTestPrincipalResolver,
    });

    const clientRes = await app.inject({
      method: 'POST',
      url: '/api/v1/clients',
      headers: {
        'x-test-roles': 'warehouse_admin',
        'x-test-global-warehouse': 'true',
      },
      payload: {
        code: `PGMEDIA-${suffix}`,
        legalName: 'Live Media Client Ltd',
        displayName: 'Live Media Client',
        billingEmail: 'media@client.in',
        billingAddress: 'Mumbai',
      },
    });
    clientId = clientRes.json().data.id;

    const prodRes = await app.inject({
      method: 'POST',
      url: '/api/v1/products',
      headers: {
        'x-test-roles': 'warehouse_admin',
        'x-test-global-warehouse': 'true',
      },
      payload: {
        clientId,
        skuCode: `MED-SKU-${suffix}`,
        name: 'Product With Media',
        baseUom: 'unit',
      },
    });
    productId = prodRes.json().data.id;
  });

  afterAll(async () => {
    if (clientId) {
      await pool.query('DELETE FROM product_media WHERE client_id = $1', [clientId]);
      await pool.query('DELETE FROM products WHERE client_id = $1', [clientId]);
      await pool.query('DELETE FROM clients WHERE id = $1', [clientId]);
    }
    await app?.close();
    await pool?.end();
  });

  it('manages product media lifecycle, primary image selection, reordering, and audit logging', async () => {
    // 1. Add first image as primary
    const addImg1Res = await app.inject({
      method: 'POST',
      url: `/api/v1/products/${productId}/media`,
      headers: {
        'x-test-roles': 'warehouse_admin',
        'x-test-global-warehouse': 'true',
      },
      payload: {
        mediaType: 'image',
        url: 'https://cdn.example.com/images/front.jpg',
        fileName: 'front.jpg',
        mimeType: 'image/jpeg',
        fileSizeBytes: 1048576,
        caption: 'Front perspective view',
        isPrimary: true,
      },
    });
    expect(addImg1Res.statusCode).toBe(200);
    const img1 = addImg1Res.json().data;
    expect(img1.productId).toBe(productId);
    expect(img1.clientId).toBe(clientId);
    expect(img1.isPrimary).toBe(true);
    expect(img1.displayOrder).toBe(0);

    // Verify product detail and list now expose primaryImageUrl
    const detail1Res = await app.inject({
      method: 'GET',
      url: `/api/v1/products/${productId}`,
      headers: {
        'x-test-roles': 'warehouse_admin',
        'x-test-global-warehouse': 'true',
      },
    });
    expect(detail1Res.statusCode).toBe(200);
    const detail1 = detail1Res.json().data;
    expect(detail1.primaryImageUrl).toBe('https://cdn.example.com/images/front.jpg');
    expect(detail1.media).toHaveLength(1);
    expect(detail1.media[0].id).toBe(img1.id);

    // 2. Add second image as primary -> should automatically demote the first image
    const addImg2Res = await app.inject({
      method: 'POST',
      url: `/api/v1/products/${productId}/media`,
      headers: {
        'x-test-roles': 'warehouse_admin',
        'x-test-global-warehouse': 'true',
      },
      payload: {
        mediaType: 'image',
        url: 'https://cdn.example.com/images/packaging.png',
        fileName: 'packaging.png',
        mimeType: 'image/png',
        fileSizeBytes: 2048576,
        caption: 'Packaging view',
        isPrimary: true,
      },
    });
    expect(addImg2Res.statusCode).toBe(200);
    const img2 = addImg2Res.json().data;
    expect(img2.isPrimary).toBe(true);

    // Verify first image is now not primary
    const mediaListRes = await app.inject({
      method: 'GET',
      url: `/api/v1/products/${productId}/media`,
      headers: {
        'x-test-roles': 'warehouse_admin',
        'x-test-global-warehouse': 'true',
      },
    });
    expect(mediaListRes.statusCode).toBe(200);
    const mediaList = mediaListRes.json().data;
    expect(mediaList).toHaveLength(2);
    const foundImg1 = mediaList.find((m: { id: string }) => m.id === img1.id);
    const foundImg2 = mediaList.find((m: { id: string }) => m.id === img2.id);
    expect(foundImg1.isPrimary).toBe(false);
    expect(foundImg2.isPrimary).toBe(true);

    // 3. Add document (PDF) -> cannot be marked primary
    const badDocRes = await app.inject({
      method: 'POST',
      url: `/api/v1/products/${productId}/media`,
      headers: {
        'x-test-roles': 'warehouse_admin',
        'x-test-global-warehouse': 'true',
      },
      payload: {
        mediaType: 'document',
        url: 'https://cdn.example.com/docs/specs.pdf',
        fileName: 'specs.pdf',
        mimeType: 'application/pdf',
        isPrimary: true,
      },
    });
    // Schema or check constraint rejects document with isPrimary = true
    expect([400, 422]).toContain(badDocRes.statusCode);

    // Valid document without isPrimary
    const docRes = await app.inject({
      method: 'POST',
      url: `/api/v1/products/${productId}/media`,
      headers: {
        'x-test-roles': 'warehouse_admin',
        'x-test-global-warehouse': 'true',
      },
      payload: {
        mediaType: 'document',
        url: 'https://cdn.example.com/docs/specs.pdf',
        fileName: 'specs.pdf',
        mimeType: 'application/pdf',
        caption: 'Technical specification sheet',
      },
    });
    expect(docRes.statusCode).toBe(200);
    const doc = docRes.json().data;
    expect(doc.mediaType).toBe('document');
    expect(doc.isPrimary).toBe(false);

    // 4. Set img1 back to primary via set-primary endpoint
    const setPrimaryRes = await app.inject({
      method: 'POST',
      url: `/api/v1/products/${productId}/media/${img1.id}/set-primary`,
      headers: {
        'x-test-roles': 'warehouse_admin',
        'x-test-global-warehouse': 'true',
      },
    });
    expect(setPrimaryRes.statusCode).toBe(200);
    expect(setPrimaryRes.json().data.isPrimary).toBe(true);

    // Document cannot be set as primary
    const setDocPrimaryRes = await app.inject({
      method: 'POST',
      url: `/api/v1/products/${productId}/media/${doc.id}/set-primary`,
      headers: {
        'x-test-roles': 'warehouse_admin',
        'x-test-global-warehouse': 'true',
      },
    });
    expect(setDocPrimaryRes.statusCode).toBe(400);

    // 5. Reorder media
    const reorderRes = await app.inject({
      method: 'POST',
      url: `/api/v1/products/${productId}/media/reorder`,
      headers: {
        'x-test-roles': 'warehouse_admin',
        'x-test-global-warehouse': 'true',
      },
      payload: {
        mediaIds: [doc.id, img2.id, img1.id],
      },
    });
    expect(reorderRes.statusCode).toBe(200);
    const reordered = reorderRes.json().data;
    expect(reordered[0].id).toBe(doc.id);
    expect(reordered[0].displayOrder).toBe(0);
    expect(reordered[1].id).toBe(img2.id);
    expect(reordered[1].displayOrder).toBe(1);
    expect(reordered[2].id).toBe(img1.id);
    expect(reordered[2].displayOrder).toBe(2);

    // 6. Update caption
    const updateRes = await app.inject({
      method: 'PATCH',
      url: `/api/v1/products/${productId}/media/${doc.id}`,
      headers: {
        'x-test-roles': 'warehouse_admin',
        'x-test-global-warehouse': 'true',
      },
      payload: {
        caption: 'Updated specification sheet 2026',
      },
    });
    expect(updateRes.statusCode).toBe(200);
    expect(updateRes.json().data.caption).toBe('Updated specification sheet 2026');

    // 7. Viewer role is rejected from modifying media
    const viewerAddRes = await app.inject({
      method: 'POST',
      url: `/api/v1/products/${productId}/media`,
      headers: {
        'x-actor-id': 'viewer-user',
        'x-actor-role': 'viewer',
      },
      payload: {
        mediaType: 'image',
        url: 'https://cdn.example.com/images/forbidden.jpg',
        fileName: 'forbidden.jpg',
        mimeType: 'image/jpeg',
      },
    });
    expect(viewerAddRes.statusCode).toBe(403);

    // Viewer CAN read media
    const viewerListRes = await app.inject({
      method: 'GET',
      url: `/api/v1/products/${productId}/media`,
      headers: {
        'x-actor-id': 'viewer-user',
        'x-actor-role': 'viewer',
      },
    });
    expect(viewerListRes.statusCode).toBe(200);

    // 8. Delete media
    const deleteRes = await app.inject({
      method: 'DELETE',
      url: `/api/v1/products/${productId}/media/${img2.id}`,
      headers: {
        'x-test-roles': 'warehouse_admin',
        'x-test-global-warehouse': 'true',
      },
    });
    expect(deleteRes.statusCode).toBe(200);

    // Verify audit logs were written
    const auditRes = await app.inject({
      method: 'GET',
      url: `/api/v1/products/${productId}/audit-logs`,
      headers: {
        'x-test-roles': 'warehouse_admin',
        'x-test-global-warehouse': 'true',
      },
    });
    expect(auditRes.statusCode).toBe(200);
    const actions = auditRes.json().data.items.map((a: { action: string }) => a.action);
    expect(actions).toContain('media_added');
    expect(actions).toContain('media_primary_set');
    expect(actions).toContain('media_reordered');
    expect(actions).toContain('media_updated');
    expect(actions).toContain('media_deleted');
  });
});
