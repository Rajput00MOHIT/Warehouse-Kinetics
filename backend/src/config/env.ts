import { z } from 'zod';

function isValidIntegrationMasterKey(rawKey: string): boolean {
  const trimmed = rawKey.trim();
  const buf = /^[0-9a-fA-F]{64}$/.test(trimmed)
    ? Buffer.from(trimmed, 'hex')
    : Buffer.from(trimmed, 'base64');
  return buf.length === 32;
}

const EnvSchema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    API_PORT: z.coerce.number().int().min(1).max(65535).default(4000),
    API_HOST: z.string().default('0.0.0.0'),
    LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),
    CORS_ORIGIN: z.string().default('http://localhost:5173'),
    DATABASE_URL: z.string().optional(),
    INTEGRATION_SECRET_KEY: z.string().optional(),
    OUTBOUND_DELIVERY_TIMEOUT_MS: z.coerce.number().int().min(500).max(60000).default(10000),
  })
  .superRefine((val, ctx) => {
    const raw = val.INTEGRATION_SECRET_KEY?.trim();
    if (val.NODE_ENV === 'production' && (!raw || raw.length === 0)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['INTEGRATION_SECRET_KEY'],
        message: 'INTEGRATION_SECRET_KEY is required in production.',
      });
      return;
    }
    if (raw && raw.length > 0 && !isValidIntegrationMasterKey(raw)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['INTEGRATION_SECRET_KEY'],
        message: 'INTEGRATION_SECRET_KEY must be 64 hex chars or base64 decoding to 32 bytes.',
      });
    }
  });

export type AppConfig = z.infer<typeof EnvSchema>;

export function loadConfig(env: NodeJS.ProcessEnv = process.env): AppConfig {
  return EnvSchema.parse(env);
}
