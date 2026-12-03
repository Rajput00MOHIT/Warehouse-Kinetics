import { z } from 'zod';

/**
 * Standard UUID v4/v7 identifier schema used across API contracts.
 */
export const UuidSchema = z.string().uuid();
export type Uuid = z.infer<typeof UuidSchema>;

/**
 * Standard ISO-8601 UTC timestamp string.
 */
export const IsoTimestampSchema = z.string().datetime({ offset: true });
export type IsoTimestamp = z.infer<typeof IsoTimestampSchema>;

/**
 * Correlation / request identifier propagated across API boundaries and logs.
 */
export const RequestIdSchema = z.string().min(1).max(128);
export type RequestId = z.infer<typeof RequestIdSchema>;
