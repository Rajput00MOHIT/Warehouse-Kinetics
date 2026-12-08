import type { QueryResultRow } from 'pg';
import { createHash, randomUUID } from 'node:crypto';
import path from 'node:path';
import { INTERNAL_ROLES, type Role } from '@ops/contracts';
import type { DbPool } from '../../db/connection.js';
import type { RequestPrincipal } from '../../middleware/auth.js';
import { AppError } from '../../utils/errors.js';
import { createDefaultStorageAdapter, type StorageAdapter } from './storage.adapter.js';

export const MAX_FILE_SIZE_BYTES = 10 * 1024 * 1024; // 10 MB

export const ALLOWED_ENTITY_TYPES = [
  'product_media',
  'damage_evidence',
  'rma_evidence',
  'client_document',
  'receiving_photo',
  'operational_attachment',
] as const;

export type FileEntityType = (typeof ALLOWED_ENTITY_TYPES)[number];

export interface StoredFileRecord {
  id: string;
  storageProvider: 'local' | 's3';
  objectKey: string;
  originalFilename: string;
  sanitizedFilename: string;
  mimeType: string;
  sizeBytes: number;
  sha256: string;
  entityType: FileEntityType;
  entityId: string | null;
  clientId: string | null;
  warehouseId: string | null;
  status: 'stored' | 'deleted' | 'failed';
  uploadedBy: string | null;
  url: string;
  createdAt: string;
}

export const ALLOWED_MIME_TYPES = new Set([
  'image/png',
  'image/jpeg',
  'image/webp',
  'image/gif',
  'application/pdf',
  'text/plain',
  'text/csv',
]);

const MIME_TO_EXTENSIONS: Record<string, readonly string[]> = {
  'image/png': ['.png'],
  'image/jpeg': ['.jpg', '.jpeg'],
  'image/webp': ['.webp'],
  'image/gif': ['.gif'],
  'application/pdf': ['.pdf'],
  'text/plain': ['.txt'],
  'text/csv': ['.csv'],
};

const DANGEROUS_EXTENSIONS = new Set([
  '.html', '.htm', '.xhtml', '.svg', '.xml', '.js', '.mjs', '.cjs', '.ts',
  '.php', '.sh', '.bash', '.zsh', '.exe', '.bat', '.cmd', '.ps1', '.dll',
  '.msi', '.jar', '.py', '.rb', '.pl', '.asp', '.aspx', '.jsp',
]);

function normalizeDeclaredMime(raw: string): string {
  const base = raw.split(';')[0]!.trim().toLowerCase();
  if (base === 'image/jpg') return 'image/jpeg';
  return base;
}

function hasDisallowedControlBytes(buf: Buffer): boolean {
  for (let i = 0; i < buf.length; i += 1) {
    const b = buf[i]!;
    if (b === 0 || (b < 0x20 && b !== 0x09 && b !== 0x0a && b !== 0x0d)) {
      return true;
    }
  }
  return false;
}

function detectVerifiedMime(buf: Buffer, declaredMime: string, filename: string): string {
  const ext = path.extname(filename.split(/[/\\]/).pop() ?? '').toLowerCase();
  if (DANGEROUS_EXTENSIONS.has(ext)) {
    throw new AppError({
      statusCode: 400,
      code: 'VALIDATION_ERROR',
      message: `File extension ${ext} is not permitted.`,
    });
  }

  const normDeclared = normalizeDeclaredMime(declaredMime || '');

  // Verify binary magic bytes for images and PDFs so client metadata is never blindly trusted
  let detectedBinary: string | null = null;
  if (buf.length >= 8 && buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) {
    detectedBinary = 'image/png';
  } else if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
    detectedBinary = 'image/jpeg';
  } else if (buf.length >= 6 && (buf.subarray(0, 6).toString('ascii') === 'GIF87a' || buf.subarray(0, 6).toString('ascii') === 'GIF89a')) {
    detectedBinary = 'image/gif';
  } else if (buf.length >= 12 && buf.subarray(0, 4).toString('ascii') === 'RIFF' && buf.subarray(8, 12).toString('ascii') === 'WEBP') {
    detectedBinary = 'image/webp';
  } else if (buf.length >= 4 && buf.subarray(0, 4).toString('ascii') === '%PDF') {
    detectedBinary = 'application/pdf';
  }

  if (detectedBinary) {
    const allowedExts = MIME_TO_EXTENSIONS[detectedBinary] ?? [];
    if (ext && !allowedExts.includes(ext)) {
      throw new AppError({
        statusCode: 400,
        code: 'VALIDATION_ERROR',
        message: 'File extension does not match detected file signature.',
      });
    }
    if (normDeclared && normDeclared !== 'application/octet-stream' && normDeclared !== detectedBinary) {
      throw new AppError({
        statusCode: 400,
        code: 'VALIDATION_ERROR',
        message: 'Declared MIME type does not match detected file signature.',
      });
    }
    return detectedBinary;
  }

  if (hasDisallowedControlBytes(buf)) {
    throw new AppError({
      statusCode: 400,
      code: 'VALIDATION_ERROR',
      message: 'Unsupported or mismatched file signature. Allowed: PNG, JPEG, WEBP, GIF, PDF, CSV, TXT.',
    });
  }

  const textSample = buf.subarray(0, 4096).toString('utf8');
  if (/<(?:!doctype\s+html|html|head|body|script|iframe|object|embed|svg|xml)\b/i.test(textSample)) {
    throw new AppError({
      statusCode: 400,
      code: 'VALIDATION_ERROR',
      message: 'Active HTML/SVG/XML markup is not allowed in text uploads.',
    });
  }

  if (ext === '.csv' && (!normDeclared || normDeclared === 'application/octet-stream' || normDeclared === 'text/csv' || normDeclared === 'text/plain' || normDeclared === 'application/vnd.ms-excel')) {
    return 'text/csv';
  }
  if (ext === '.txt' && (!normDeclared || normDeclared === 'application/octet-stream' || normDeclared === 'text/plain')) {
    return 'text/plain';
  }
  if (!ext && normDeclared === 'text/csv') {
    return 'text/csv';
  }
  if (!ext && normDeclared === 'text/plain') {
    return 'text/plain';
  }

  throw new AppError({
    statusCode: 400,
    code: 'VALIDATION_ERROR',
    message: 'Unsupported or mismatched file signature. Allowed: PNG, JPEG, WEBP, GIF, PDF, CSV, TXT.',
  });
}

export function sanitizeFilename(raw: string): string {
  const base = (raw || 'file').split(/[/\\]/).pop() ?? 'file';
  const cleaned = base.replace(/[^a-zA-Z0-9._-]/g, '_').replace(/^\.+/, '');
  return (cleaned || 'file').slice(0, 120);
}

function mapRow(row: QueryResultRow): StoredFileRecord {
  return {
    id: row.id,
    storageProvider: row.storage_provider,
    objectKey: row.object_key,
    originalFilename: row.original_filename,
    sanitizedFilename: row.sanitized_filename,
    mimeType: row.mime_type,
    sizeBytes: Number(row.size_bytes),
    sha256: row.sha256,
    entityType: row.entity_type,
    entityId: row.entity_id,
    clientId: row.client_id,
    warehouseId: row.warehouse_id,
    status: row.status,
    uploadedBy: row.uploaded_by,
    url: `/api/v1/files/${row.id}/content`,
    createdAt: row.created_at instanceof Date ? row.created_at.toISOString() : new Date(row.created_at).toISOString(),
  };
}

export class FilesService {
  private readonly adapter: StorageAdapter;

  constructor(
    private readonly pool: DbPool | null,
    adapter?: StorageAdapter,
  ) {
    this.adapter = adapter ?? createDefaultStorageAdapter();
  }

  private requirePool(): DbPool {
    if (!this.pool) {
      throw new AppError({ statusCode: 503, code: 'SERVICE_UNAVAILABLE', message: 'Database is not configured.' });
    }
    return this.pool;
  }

  private assertAccess(principal: RequestPrincipal, file: StoredFileRecord): void {
    const isInternal = principal.roles.some((r: Role) => (INTERNAL_ROLES as readonly string[]).includes(r));
    if (!isInternal) {
      // client_user isolation
      if (!file.clientId || !(principal.clientIds ?? []).includes(file.clientId)) {
        throw new AppError({ statusCode: 403, code: 'PERMISSION_DENIED', message: 'Access to this file is forbidden.' });
      }
      return;
    }
    if (!principal.hasGlobalWarehouseAccess && file.warehouseId && !principal.warehouseIds.includes(file.warehouseId)) {
      throw new AppError({ statusCode: 403, code: 'PERMISSION_DENIED', message: 'File belongs to a warehouse outside your scope.' });
    }
  }

  public async uploadFile(
    principal: RequestPrincipal,
    params: {
      buffer: Buffer;
      filename: string;
      declaredMimeType: string;
      entityType: FileEntityType;
      entityId?: string | null;
      clientId?: string | null;
      warehouseId?: string | null;
    },
  ): Promise<StoredFileRecord> {
    const pool = this.requirePool();
    if (params.buffer.length === 0) {
      throw new AppError({ statusCode: 400, code: 'VALIDATION_ERROR', message: 'Uploaded file is empty.' });
    }
    if (params.buffer.length > MAX_FILE_SIZE_BYTES) {
      throw new AppError({ statusCode: 400, code: 'VALIDATION_ERROR', message: `File exceeds maximum size of ${MAX_FILE_SIZE_BYTES / (1024 * 1024)} MB.` });
    }
    if (!ALLOWED_ENTITY_TYPES.includes(params.entityType)) {
      throw new AppError({ statusCode: 400, code: 'VALIDATION_ERROR', message: 'Invalid entityType.' });
    }

    const isClientUser = principal.roles.includes('client_user') && !principal.roles.some((r) => r !== 'client_user');
    if (isClientUser) {
      if (!params.clientId || !(principal.clientIds ?? []).includes(params.clientId)) {
        throw new AppError({ statusCode: 403, code: 'PERMISSION_DENIED', message: 'Client users can only upload files for their assigned client.' });
      }
    } else if (params.warehouseId && !principal.hasGlobalWarehouseAccess && !principal.warehouseIds.includes(params.warehouseId)) {
      throw new AppError({ statusCode: 403, code: 'PERMISSION_DENIED', message: 'Warehouse is outside your scope.' });
    }

    const verifiedMime = detectVerifiedMime(params.buffer, params.declaredMimeType, params.filename);
    if (!ALLOWED_MIME_TYPES.has(verifiedMime)) {
      throw new AppError({ statusCode: 400, code: 'VALIDATION_ERROR', message: 'File type not allowed.' });
    }

    const id = randomUUID();
    const sanitized = sanitizeFilename(params.filename);
    const now = new Date();
    const objectKey = `${params.entityType}/${now.getUTCFullYear()}/${String(now.getUTCMonth() + 1).padStart(2, '0')}/${id}-${sanitized}`;
    const sha256 = createHash('sha256').update(params.buffer).digest('hex');

    await this.adapter.putObject(objectKey, params.buffer);

    const res = await pool.query(
      `INSERT INTO stored_files (
         id, storage_provider, object_key, original_filename, sanitized_filename,
         mime_type, size_bytes, sha256, entity_type, entity_id, client_id, warehouse_id,
         status, uploaded_by
       ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, 'stored', $13)
       RETURNING *`,
      [
        id,
        this.adapter.provider,
        objectKey,
        params.filename.slice(0, 255),
        sanitized,
        verifiedMime,
        params.buffer.length,
        sha256,
        params.entityType,
        params.entityId ?? null,
        params.clientId ?? null,
        params.warehouseId ?? null,
        principal.userId,
      ],
    );

    return mapRow(res.rows[0]!);
  }

  public async listFiles(
    principal: RequestPrincipal,
    query: { entityType?: string; entityId?: string; clientId?: string; warehouseId?: string },
  ): Promise<StoredFileRecord[]> {
    const pool = this.requirePool();
    const conds: string[] = [`status = 'stored'`];
    const params: unknown[] = [];

    if (query.entityType) {
      params.push(query.entityType);
      conds.push(`entity_type = $${params.length}`);
    }
    if (query.entityId) {
      params.push(query.entityId);
      conds.push(`entity_id = $${params.length}`);
    }
    if (query.clientId) {
      params.push(query.clientId);
      conds.push(`client_id = $${params.length}`);
    }
    if (query.warehouseId) {
      params.push(query.warehouseId);
      conds.push(`warehouse_id = $${params.length}`);
    }

    const isClientOnly = principal.roles.includes('client_user') && !principal.roles.some((r) => r !== 'client_user');
    if (isClientOnly) {
      params.push(principal.clientIds ?? []);
      conds.push(`client_id = ANY($${params.length}::uuid[])`);
    } else if (!principal.hasGlobalWarehouseAccess) {
      params.push(principal.warehouseIds ?? []);
      conds.push(`(warehouse_id IS NULL OR warehouse_id = ANY($${params.length}::uuid[]))`);
    }

    const res = await pool.query(
      `SELECT * FROM stored_files WHERE ${conds.join(' AND ')} ORDER BY created_at DESC LIMIT 100`,
      params,
    );
    return res.rows.map(mapRow);
  }

  public async getFileContent(
    principal: RequestPrincipal,
    fileId: string,
  ): Promise<{ record: StoredFileRecord; buffer: Buffer }> {
    const pool = this.requirePool();
    const res = await pool.query(`SELECT * FROM stored_files WHERE id = $1 AND status = 'stored'`, [fileId]);
    if (res.rows.length === 0) {
      throw new AppError({ statusCode: 404, code: 'NOT_FOUND', message: 'File not found.' });
    }
    const record = mapRow(res.rows[0]!);
    this.assertAccess(principal, record);
    const buffer = await this.adapter.getObject(record.objectKey);
    return { record, buffer };
  }

  public async deleteFile(principal: RequestPrincipal, fileId: string): Promise<{ deleted: true }> {
    const pool = this.requirePool();
    const res = await pool.query(`SELECT * FROM stored_files WHERE id = $1 AND status = 'stored'`, [fileId]);
    if (res.rows.length === 0) {
      throw new AppError({ statusCode: 404, code: 'NOT_FOUND', message: 'File not found.' });
    }
    const record = mapRow(res.rows[0]!);
    this.assertAccess(principal, record);

    await this.adapter.deleteObject(record.objectKey);
    await pool.query(
      `UPDATE stored_files SET status = 'deleted', deleted_at = CURRENT_TIMESTAMP WHERE id = $1`,
      [fileId],
    );
    return { deleted: true };
  }
}
