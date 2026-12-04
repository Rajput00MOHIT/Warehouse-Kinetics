import type { FastifyInstance } from 'fastify';
import multipart from '@fastify/multipart';
import { UuidSchema } from '@ops/contracts';
import type { DbPool } from '../../db/connection.js';
import { requireAuthentication, requireRole } from '../../middleware/auth.js';
import { AppError } from '../../utils/errors.js';
import {
  ALLOWED_MIME_TYPES,
  FilesService,
  MAX_FILE_SIZE_BYTES,
  sanitizeFilename,
  type FileEntityType,
} from './files.service.js';

export function registerFileRoutes(app: FastifyInstance, pool: DbPool | null): void {
  const service = new FilesService(pool);

  void app.register(multipart, {
    limits: {
      fileSize: MAX_FILE_SIZE_BYTES,
      files: 1,
    },
  });

  app.post(
    '/api/v1/files/upload',
    { preHandler: requireAuthentication },
    async (request, reply) => {
      const part = await request.file();
      if (!part) {
        throw new AppError({
          statusCode: 400,
          code: 'VALIDATION_ERROR',
          message: 'Multipart file field is required.',
        });
      }

      const buffer = await part.toBuffer();
      const fields = part.fields as Record<string, { value?: string } | undefined>;
      const entityType = (fields.entityType?.value ?? 'operational_attachment') as FileEntityType;
      const rawEntityId = fields.entityId?.value;
      const rawClientId = fields.clientId?.value;
      const rawWarehouseId = fields.warehouseId?.value;

      const record = await service.uploadFile(request.principal!, {
        buffer,
        filename: part.filename,
        declaredMimeType: part.mimetype,
        entityType,
        entityId: rawEntityId ? UuidSchema.parse(rawEntityId) : null,
        clientId: rawClientId ? UuidSchema.parse(rawClientId) : null,
        warehouseId: rawWarehouseId ? UuidSchema.parse(rawWarehouseId) : null,
      });

      return reply.status(201).send({
        success: true,
        data: record,
        meta: { requestId: request.id, timestamp: new Date().toISOString() },
      });
    },
  );

  app.get(
    '/api/v1/files',
    { preHandler: requireAuthentication },
    async (request) => {
      const q = request.query as {
        entityType?: string;
        entityId?: string;
        clientId?: string;
        warehouseId?: string;
      };
      const items = await service.listFiles(request.principal!, q);
      return {
        success: true,
        data: { items },
        meta: { requestId: request.id, timestamp: new Date().toISOString() },
      };
    },
  );

  app.get(
    '/api/v1/files/:fileId/content',
    { preHandler: requireAuthentication },
    async (request, reply) => {
      const { fileId } = request.params as { fileId: string };
      const parsedId = UuidSchema.parse(fileId);
      const { record, buffer } = await service.getFileContent(request.principal!, parsedId);

      const safeMime = ALLOWED_MIME_TYPES.has(record.mimeType)
        ? record.mimeType
        : 'application/octet-stream';
      const isInlineSafe = safeMime.startsWith('image/') || safeMime === 'application/pdf';
      const safeName = sanitizeFilename(record.sanitizedFilename);

      return reply
        .header('Content-Type', safeMime)
        .header('Content-Disposition', `${isInlineSafe ? 'inline' : 'attachment'}; filename="${safeName}"`)
        .header('X-Content-Type-Options', 'nosniff')
        .header('Content-Security-Policy', "default-src 'none'; sandbox")
        .send(buffer);
    },
  );

  app.delete(
    '/api/v1/files/:fileId',
    {
      preHandler: requireRole([
        'warehouse_owner',
        'warehouse_admin',
        'warehouse_manager',
        'operations_supervisor',
        'inventory_controller',
        'finance_manager',
        'receiving_operator',
        'picking_operator',
      ]),
    },
    async (request) => {
      const { fileId } = request.params as { fileId: string };
      const parsedId = UuidSchema.parse(fileId);
      const data = await service.deleteFile(request.principal!, parsedId);
      return {
        success: true,
        data,
        meta: { requestId: request.id, timestamp: new Date().toISOString() },
      };
    },
  );
}
