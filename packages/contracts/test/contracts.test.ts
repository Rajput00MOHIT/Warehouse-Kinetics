import { describe, expect, it } from 'vitest';
import {
  ApiErrorEnvelopeSchema,
  HealthCheckResponseSchema,
  PaginationQuerySchema,
} from '../src/index.js';

describe('@ops/contracts', () => {
  it('validates default pagination query parameters', () => {
    const parsed = PaginationQuerySchema.parse({});
    expect(parsed).toEqual({
      page: 1,
      pageSize: 25,
      sortDir: 'asc',
    });
  });

  it('validates health check response envelope', () => {
    const payload = {
      success: true,
      data: {
        status: 'ok',
        service: 'warehouse-ops-api',
        version: '0.1.0',
        environment: 'test',
        uptimeSeconds: 12.5,
        timestamp: '2026-11-25T05:25:00.000Z',
        dependencies: {
          database: 'not_configured',
        },
      },
      meta: {
        requestId: 'req-123',
        timestamp: '2026-11-25T05:25:00.000Z',
      },
    };

    expect(HealthCheckResponseSchema.parse(payload)).toEqual(payload);
  });

  it('validates standard API error envelope', () => {
    const payload = {
      success: false,
      error: {
        code: 'VALIDATION_ERROR',
        message: 'Invalid request body',
        details: [{ field: 'sku', message: 'Required' }],
        requestId: 'req-456',
        timestamp: '2026-11-25T05:25:00.000Z',
      },
    };

    expect(ApiErrorEnvelopeSchema.parse(payload)).toEqual(payload);
  });
});
