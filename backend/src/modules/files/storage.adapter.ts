import { createHash, createHmac } from 'node:crypto';
import { createWriteStream } from 'node:fs';
import { mkdir, readFile, realpath, stat, unlink } from 'node:fs/promises';
import path from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';

export interface StorageAdapter {
  readonly provider: 'local' | 's3';
  putObject(objectKey: string, data: Buffer): Promise<void>;
  getObject(objectKey: string): Promise<Buffer>;
  deleteObject(objectKey: string): Promise<void>;
}

export class LocalDiskStorageAdapter implements StorageAdapter {
  public readonly provider = 'local' as const;
  private readonly rootDir: string;

  constructor(rootDir?: string) {
    this.rootDir = path.resolve(
      rootDir ?? process.env.FILE_STORAGE_DIR ?? path.join(process.cwd(), '.storage-data'),
    );
  }

  private resolveSafePath(objectKey: string): string {
    if (!objectKey || objectKey.includes('\0') || /%2e|%2f|%5c/i.test(objectKey)) {
      throw new Error('Invalid storage object key.');
    }
    const normalized = objectKey.replace(/\\/g, '/').replace(/^\/+/, '');
    if (!normalized || path.isAbsolute(normalized) || /^[a-zA-Z]:/.test(normalized)) {
      throw new Error('Invalid storage object key.');
    }
    const segments = normalized.split('/');
    if (segments.some((seg) => !seg || seg === '.' || seg === '..')) {
      throw new Error('Path traversal blocked.');
    }
    const target = path.resolve(this.rootDir, ...segments);
    const rel = path.relative(this.rootDir, target);
    if (!rel || rel.startsWith('..') || path.isAbsolute(rel)) {
      throw new Error('Path traversal blocked.');
    }
    return target;
  }

  private async assertRealPathWithinRoot(fullPath: string): Promise<void> {
    const [realRoot, realTarget] = await Promise.all([realpath(this.rootDir), realpath(fullPath)]);
    const rel = path.relative(realRoot, realTarget);
    if (!rel || rel.startsWith('..') || path.isAbsolute(rel)) {
      throw new Error('Symlink path traversal blocked.');
    }
  }

  public async putObject(objectKey: string, data: Buffer): Promise<void> {
    const fullPath = this.resolveSafePath(objectKey);
    await mkdir(path.dirname(fullPath), { recursive: true });
    await pipeline(Readable.from(data), createWriteStream(fullPath));
  }

  public async getObject(objectKey: string): Promise<Buffer> {
    const fullPath = this.resolveSafePath(objectKey);
    await stat(fullPath);
    await this.assertRealPathWithinRoot(fullPath);
    return readFile(fullPath);
  }

  public async deleteObject(objectKey: string): Promise<void> {
    const fullPath = this.resolveSafePath(objectKey);
    try {
      await unlink(fullPath);
    } catch (err) {
      if ((err as NodeJS.ErrnoException)?.code !== 'ENOENT') {
        throw err;
      }
    }
  }
}

export interface S3StorageConfig {
  endpoint: string;
  bucket: string;
  region: string;
  accessKeyId: string;
  secretAccessKey: string;
}

function sha256Hex(data: Buffer | string): string {
  return createHash('sha256').update(data).digest('hex');
}

function hmacSha256(key: Buffer | string, data: string): Buffer {
  return createHmac('sha256', key).update(data).digest();
}

function encodeObjectKeyPath(objectKey: string): string {
  const normalized = objectKey.replace(/\\/g, '/').replace(/^\/+/, '');
  if (!normalized || normalized.includes('\0') || normalized.split('/').some((s) => !s || s === '.' || s === '..')) {
    throw new Error('Invalid storage object key.');
  }
  return normalized.split('/').map(encodeURIComponent).join('/');
}

/**
 * Zero-dependency AWS SigV4 S3-compatible object storage adapter (S3 / R2 / MinIO / GCS-S3).
 */
export class S3CompatibleStorageAdapter implements StorageAdapter {
  public readonly provider = 's3' as const;

  constructor(private readonly cfg: S3StorageConfig) {}

  private async signedFetch(method: 'PUT' | 'GET' | 'DELETE', objectKey: string, body?: Buffer): Promise<Response> {
    const encodedKey = encodeObjectKeyPath(objectKey);
    const base = this.cfg.endpoint.replace(/\/+$/, '');
    const url = new URL(`${base}/${encodeURIComponent(this.cfg.bucket)}/${encodedKey}`);

    const now = new Date();
    const amzDate = now.toISOString().replace(/[:-]|\.\d{3}/g, '');
    const dateStamp = amzDate.slice(0, 8);
    const payloadHash = sha256Hex(body ?? Buffer.alloc(0));

    const headers: Record<string, string> = {
      host: url.host,
      'x-amz-content-sha256': payloadHash,
      'x-amz-date': amzDate,
    };
    const signedHeaders = Object.keys(headers).sort().join(';');
    const canonicalHeaders = Object.keys(headers)
      .sort()
      .map((k) => `${k}:${headers[k]}\n`)
      .join('');

    const canonicalRequest = [
      method,
      url.pathname,
      '',
      canonicalHeaders,
      signedHeaders,
      payloadHash,
    ].join('\n');

    const credentialScope = `${dateStamp}/${this.cfg.region}/s3/aws4_request`;
    const stringToSign = [
      'AWS4-HMAC-SHA256',
      amzDate,
      credentialScope,
      sha256Hex(canonicalRequest),
    ].join('\n');

    const kDate = hmacSha256(`AWS4${this.cfg.secretAccessKey}`, dateStamp);
    const kRegion = hmacSha256(kDate, this.cfg.region);
    const kService = hmacSha256(kRegion, 's3');
    const kSigning = hmacSha256(kService, 'aws4_request');
    const signature = createHmac('sha256', kSigning).update(stringToSign).digest('hex');

    const authorization = `AWS4-HMAC-SHA256 Credential=${this.cfg.accessKeyId}/${credentialScope}, SignedHeaders=${signedHeaders}, Signature=${signature}`;

    return fetch(url.toString(), {
      method,
      headers: {
        ...headers,
        Authorization: authorization,
      },
      ...(body ? { body: new Uint8Array(body) } : {}),
    });
  }

  public async putObject(objectKey: string, data: Buffer): Promise<void> {
    const res = await this.signedFetch('PUT', objectKey, data);
    if (!res.ok) {
      throw new Error(`Object storage PUT failed (${res.status}).`);
    }
  }

  public async getObject(objectKey: string): Promise<Buffer> {
    const res = await this.signedFetch('GET', objectKey);
    if (!res.ok) {
      throw new Error(`Object storage GET failed (${res.status}).`);
    }
    return Buffer.from(await res.arrayBuffer());
  }

  public async deleteObject(objectKey: string): Promise<void> {
    const res = await this.signedFetch('DELETE', objectKey);
    if (!res.ok && res.status !== 404) {
      throw new Error(`Object storage DELETE failed (${res.status}).`);
    }
  }
}

export function createDefaultStorageAdapter(): StorageAdapter {
  const endpoint = process.env.OBJECT_STORAGE_ENDPOINT;
  const bucket = process.env.OBJECT_STORAGE_BUCKET;
  const region = process.env.OBJECT_STORAGE_REGION ?? 'auto';
  const accessKeyId = process.env.OBJECT_STORAGE_ACCESS_KEY_ID;
  const secretAccessKey = process.env.OBJECT_STORAGE_SECRET_ACCESS_KEY;

  if (endpoint && bucket && accessKeyId && secretAccessKey) {
    return new S3CompatibleStorageAdapter({
      endpoint,
      bucket,
      region,
      accessKeyId,
      secretAccessKey,
    });
  }

  if (process.env.NODE_ENV === 'production' && process.env.ALLOW_LOCAL_STORAGE_IN_PROD !== 'true') {
    throw new Error(
      'Production environment requires durable object storage (OBJECT_STORAGE_ENDPOINT, OBJECT_STORAGE_BUCKET, OBJECT_STORAGE_ACCESS_KEY_ID, OBJECT_STORAGE_SECRET_ACCESS_KEY).',
    );
  }

  return new LocalDiskStorageAdapter();
}
