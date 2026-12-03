import { describe, expect, it } from 'vitest';
import { HealthCheckResponseSchema, ApiErrorEnvelopeSchema } from '@ops/contracts';
import { buildApp } from '../src/app.js';

describe('@ops/api', () => {
  it('GET /api/v1/health returns a valid HealthCheckResponse', async () => {
    const app = await buildApp({
      config: { NODE_ENV: 'test', DATABASE_URL: undefined },
      pool: null,
    });
    const response = await app.inject({
      method: 'GET',
      url: '/api/v1/health',
    });

    expect(response.statusCode).toBe(200);
    expect(response.headers['x-request-id']).toBeTruthy();
    const parsed = HealthCheckResponseSchema.parse(response.json());
    expect(parsed.success).toBe(true);
    expect(parsed.data.status).toBe('ok');
    expect(parsed.data.dependencies.database).toBe('not_configured');
    await app.close();
  });

  it('returns standard ApiErrorEnvelope on unknown routes', async () => {
    const app = await buildApp({ NODE_ENV: 'test' });
    const response = await app.inject({
      method: 'GET',
      url: '/api/v1/unknown-endpoint',
    });

    expect(response.statusCode).toBe(404);
    const parsed = ApiErrorEnvelopeSchema.parse(response.json());
    expect(parsed.success).toBe(false);
    expect(parsed.error.code).toBe('NOT_FOUND');
    await app.close();
  });
});
