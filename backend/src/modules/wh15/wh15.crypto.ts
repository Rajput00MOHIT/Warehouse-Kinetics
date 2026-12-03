import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { AppError } from '../../utils/errors.js';

export interface EncryptedPayload {
  ciphertextB64: string;
  ivB64: string;
  authTagB64: string;
}

const SENSITIVE_HEADER_KEYS = new Set([
  'authorization',
  'x-api-key',
  'x-wms-signature',
  'cookie',
  'set-cookie',
]);

/**
 * Parses INTEGRATION_SECRET_KEY (64-char hex or base64 decoding to 32 bytes).
 * Fails closed with 503 if absent, or 500 if malformed.
 */
export function parseIntegrationMasterKey(rawKey: string | undefined): Buffer {
  if (!rawKey || rawKey.trim().length === 0) {
    throw new AppError({
      statusCode: 503,
      code: 'SERVICE_UNAVAILABLE',
      message: 'INTEGRATION_SECRET_KEY is not configured; WH-15 secret operations are disabled.',
    });
  }
  const trimmed = rawKey.trim();
  let buf: Buffer;
  if (/^[0-9a-fA-F]{64}$/.test(trimmed)) {
    buf = Buffer.from(trimmed, 'hex');
  } else {
    buf = Buffer.from(trimmed, 'base64');
  }
  if (buf.length !== 32) {
    throw new AppError({
      statusCode: 500,
      code: 'INTERNAL_ERROR',
      message: 'INTEGRATION_SECRET_KEY must decode to exactly 32 bytes for AES-256-GCM.',
    });
  }
  return buf;
}

export function encryptSecret(plaintext: string, rawMasterKey: string | undefined): EncryptedPayload {
  const key = parseIntegrationMasterKey(rawMasterKey);
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const authTag = cipher.getAuthTag();
  return {
    ciphertextB64: encrypted.toString('base64'),
    ivB64: iv.toString('base64'),
    authTagB64: authTag.toString('base64'),
  };
}

export function decryptSecret(
  encrypted: EncryptedPayload,
  rawMasterKey: string | undefined,
): string {
  const key = parseIntegrationMasterKey(rawMasterKey);
  try {
    const decipher = createDecipheriv(
      'aes-256-gcm',
      key,
      Buffer.from(encrypted.ivB64, 'base64'),
    );
    decipher.setAuthTag(Buffer.from(encrypted.authTagB64, 'base64'));
    const decrypted = Buffer.concat([
      decipher.update(Buffer.from(encrypted.ciphertextB64, 'base64')),
      decipher.final(),
    ]);
    return decrypted.toString('utf8');
  } catch {
    throw new AppError({
      statusCode: 500,
      code: 'INTERNAL_ERROR',
      message: 'Failed to decrypt integration credential.',
    });
  }
}

export function hashApiKey(rawApiKey: string): string {
  return createHash('sha256').update(rawApiKey, 'utf8').digest('hex');
}

export function maskSecretHint(secret: string): string {
  if (secret.length <= 6) return '***';
  return `${secret.slice(0, 3)}...${secret.slice(-4)}`;
}

export function computeHmacSignature(secret: string, timestamp: string, canonicalBody: string): string {
  return createHmac('sha256', secret).update(`${timestamp}.${canonicalBody}`).digest('hex');
}

export function verifyHmacSignature(
  secret: string,
  timestamp: string,
  canonicalBody: string,
  providedHex: string,
): boolean {
  const expectedHex = computeHmacSignature(secret, timestamp, canonicalBody);
  const a = Buffer.from(expectedHex, 'hex');
  const b = Buffer.from(providedHex.trim(), 'hex');
  if (a.length === 0 || a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}

export function computeRequestFingerprint(payload: unknown): string {
  return createHash('sha256').update(JSON.stringify(payload)).digest('hex');
}

export function sanitizeHeaders(headers: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(headers)) {
    const lower = k.toLowerCase();
    out[lower] = SENSITIVE_HEADER_KEYS.has(lower) ? '[REDACTED]' : v;
  }
  return out;
}

export function validateOutboundEndpointUrl(urlStr: string, nodeEnv: string): void {
  const parsed = new URL(urlStr);
  if (nodeEnv === 'production' && parsed.protocol !== 'https:') {
    throw new AppError({
      statusCode: 400,
      code: 'VALIDATION_ERROR',
      message: 'Outbound endpointUrl must use HTTPS in production.',
    });
  }
  const host = parsed.hostname.toLowerCase();
  if (
    nodeEnv === 'production' &&
    (host === 'localhost' ||
      host === '127.0.0.1' ||
      host === '::1' ||
      host.startsWith('10.') ||
      host.startsWith('192.168.') ||
      host.startsWith('169.254.'))
  ) {
    throw new AppError({
      statusCode: 400,
      code: 'VALIDATION_ERROR',
      message: 'Outbound endpointUrl cannot target private or loopback addresses.',
    });
  }
}
