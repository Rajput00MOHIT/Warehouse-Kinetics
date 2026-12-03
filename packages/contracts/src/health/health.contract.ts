import { z } from 'zod';
import { IsoTimestampSchema } from '../common/identifiers.js';
import { createApiSuccessSchema } from '../common/responses.js';

export const DependencyStatusSchema = z.enum(['up', 'degraded', 'down', 'not_configured']);
export type DependencyStatus = z.infer<typeof DependencyStatusSchema>;

export const HealthCheckDataSchema = z.object({
  status: z.enum(['ok', 'degraded', 'down']),
  service: z.string(),
  version: z.string(),
  environment: z.string(),
  uptimeSeconds: z.number().nonnegative(),
  timestamp: IsoTimestampSchema,
  dependencies: z.object({
    database: DependencyStatusSchema,
  }),
});
export type HealthCheckData = z.infer<typeof HealthCheckDataSchema>;

export const HealthCheckResponseSchema = createApiSuccessSchema(HealthCheckDataSchema);
export type HealthCheckResponse = z.infer<typeof HealthCheckResponseSchema>;
