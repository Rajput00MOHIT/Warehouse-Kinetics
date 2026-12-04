import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { lookup } from 'node:dns/promises';
import { isIP } from 'node:net';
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

function isPrivateOrReservedIpv4(ip: string): boolean {
  const parts = ip.split('.').map((p) => Number(p));
  if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) {
    return true;
  }
  const [a, b, c] = parts as [number, number, number, number];
  if (a === 0) return true; // 0.0.0.0/8
  if (a === 10) return true; // 10.0.0.0/8
  if (a === 100 && b >= 64 && b <= 127) return true; // 100.64.0.0/10 (CGNAT)
  if (a === 127) return true; // 127.0.0.0/8 (loopback)
  if (a === 169 && b === 254) return true; // 169.254.0.0/16 (link-local / cloud metadata)
  if (a === 172 && b >= 16 && b <= 31) return true; // 172.16.0.0/12
  if (a === 192 && b === 0 && c === 0) return true; // 192.0.0.0/24
  if (a === 192 && b === 168) return true; // 192.168.0.0/16
  if (a === 198 && (b === 18 || b === 19)) return true; // 198.18.0.0/15
  if (a >= 224) return true; // 224.0.0.0/4 multicast & 240.0.0.0/4 reserved
  return false;
}

export function isPrivateOrReservedIp(rawIp: string): boolean {
  const ip = rawIp.trim().replace(/^\[|\]$/g, '').split('%')[0]!.toLowerCase();
  const family = isIP(ip);
  if (family === 4) {
    return isPrivateOrReservedIpv4(ip);
  }
  if (family !== 6) {
    return true;
  }
  if (ip === '::' || ip === '::1') return true;
  if (ip.startsWith('::ffff:')) {
    const mapped = ip.slice('::ffff:'.length);
    if (mapped.includes('.')) {
      return isPrivateOrReservedIpv4(mapped);
    }
    const hexParts = mapped.split(':');
    if (hexParts.length === 2) {
      const hi = Number.parseInt(hexParts[0]!, 16);
      const lo = Number.parseInt(hexParts[1]!, 16);
      if (!Number.isNaN(hi) && !Number.isNaN(lo)) {
        const ipv4 = `${(hi >> 8) & 0xff}.${hi & 0xff}.${(lo >> 8) & 0xff}.${lo & 0xff}`;
        return isPrivateOrReservedIpv4(ipv4);
      }
    }
    return true;
  }
  const firstHextet = Number.parseInt(ip.split(':')[0] || '0', 16);
  if ((firstHextet & 0xfe00) === 0xfc00) return true; // fc00::/7 ULA
  if ((firstHextet & 0xffc0) === 0xfe80) return true; // fe80::/10 link-local
  if ((firstHextet & 0xff00) === 0xff00) return true; // ff00::/8 multicast
  return false;
}

function isAllowedTestLoopback(host: string, nodeEnv: string): boolean {
  return nodeEnv === 'test' && process.env.ALLOW_TEST_LOOPBACK_WEBHOOKS === 'true' && host === '127.0.0.1';
}

export function validateOutboundEndpointUrl(urlStr: string, nodeEnv: string): void {
  let parsed: URL;
  try {
    parsed = new URL(urlStr);
  } catch {
    throw new AppError({
      statusCode: 400,
      code: 'VALIDATION_ERROR',
      message: 'Outbound endpointUrl is not a valid URL.',
    });
  }

  if (parsed.username || parsed.password) {
    throw new AppError({
      statusCode: 400,
      code: 'VALIDATION_ERROR',
      message: 'Outbound endpointUrl must not embed credentials.',
    });
  }

  if (nodeEnv === 'production') {
    if (parsed.protocol !== 'https:') {
      throw new AppError({
        statusCode: 400,
        code: 'VALIDATION_ERROR',
        message: 'Outbound endpointUrl must use HTTPS in production.',
      });
    }
  } else if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    throw new AppError({
      statusCode: 400,
      code: 'VALIDATION_ERROR',
      message: 'Outbound endpointUrl must use HTTP or HTTPS.',
    });
  }

  const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (isAllowedTestLoopback(host, nodeEnv)) {
    return;
  }

  if (
    host === 'localhost' ||
    host.endsWith('.localhost') ||
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    host === 'metadata.google.internal' ||
    host === 'metadata.goog'
  ) {
    throw new AppError({
      statusCode: 400,
      code: 'VALIDATION_ERROR',
      message: 'Outbound endpointUrl cannot target private, internal, or loopback addresses.',
    });
  }

  if (isIP(host) !== 0 && isPrivateOrReservedIp(host)) {
    throw new AppError({
      statusCode: 400,
      code: 'VALIDATION_ERROR',
      message: 'Outbound endpointUrl cannot target private, link-local, or loopback addresses.',
    });
  }
}

export async function validateOutboundEndpointUrlWithDns(urlStr: string, nodeEnv: string): Promise<void> {
  validateOutboundEndpointUrl(urlStr, nodeEnv);
  const host = new URL(urlStr).hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (isAllowedTestLoopback(host, nodeEnv) || isIP(host) !== 0) {
    return;
  }
  let resolved: Array<{ address: string }>;
  try {
    resolved = await lookup(host, { all: true });
  } catch {
    return;
  }
  for (const entry of resolved) {
    if (isPrivateOrReservedIp(entry.address)) {
      throw new AppError({
        statusCode: 400,
        code: 'VALIDATION_ERROR',
        message: 'Outbound endpointUrl resolves to a private, link-local, or loopback address.',
      });
    }
  }
}
