import type { FastifyInstance, FastifyRequest } from 'fastify';
import {
  BookCarrierShipmentSchema,
  CARRIER_EXECUTE_ROLES,
  CARRIER_MANAGE_ROLES,
  CARRIER_READ_ROLES,
  CreateCarrierAccountSchema,
  ListCarrierBookingsQuerySchema,
  UpdateCarrierAccountSchema,
  UuidSchema,
} from '@ops/contracts';
import type { AppConfig } from '../../config/env.js';
import type { DbPool } from '../../db/connection.js';
import { requireRole } from '../../middleware/auth.js';
import type { AuditActorContext } from '../wh01/wh01.service.js';
import { CarrierService } from './carrier.service.js';

function getActor(request: FastifyRequest): AuditActorContext {
  return {
    actorId: request.principal?.userId ?? 'unknown',
    actorRole: request.principal?.roles[0] ?? 'unknown',
    requestId: request.id,
  };
}

function buildMeta(request: FastifyRequest) {
  return {
    requestId: request.id,
    timestamp: new Date().toISOString(),
  };
}

function buildPaginationMeta(page: number, pageSize: number, totalItems: number) {
  const totalPages = Math.max(Math.ceil(totalItems / pageSize), 1);
  return {
    page,
    pageSize,
    totalItems,
    totalPages,
    hasNextPage: page < totalPages,
    hasPreviousPage: page > 1,
  };
}

export function registerCarrierRoutes(
  app: FastifyInstance,
  pool: DbPool | null,
  config?: Pick<AppConfig, 'INTEGRATION_SECRET_KEY'>,
): void {
  const service = new CarrierService(pool, config);

  app.get(
    '/api/v1/carriers/accounts',
    { preHandler: requireRole(CARRIER_READ_ROLES) },
    async (request) => {
      const { warehouseId } = (request.query ?? {}) as { warehouseId?: string };
      const items = await service.listAccounts(
        request.principal!,
        warehouseId ? UuidSchema.parse(warehouseId) : undefined,
      );
      return { success: true, data: { items }, meta: buildMeta(request) };
    },
  );

  app.post(
    '/api/v1/carriers/accounts',
    { preHandler: requireRole(CARRIER_MANAGE_ROLES) },
    async (request, reply) => {
      const body = CreateCarrierAccountSchema.parse(request.body);
      const data = await service.createAccount(request.principal!, body, getActor(request));
      return reply.status(201).send({ success: true, data, meta: buildMeta(request) });
    },
  );

  app.patch(
    '/api/v1/carriers/accounts/:accountId',
    { preHandler: requireRole(CARRIER_MANAGE_ROLES) },
    async (request) => {
      const { accountId } = request.params as { accountId: string };
      const body = UpdateCarrierAccountSchema.parse(request.body);
      const data = await service.updateAccount(
        request.principal!,
        UuidSchema.parse(accountId),
        body,
        getActor(request),
      );
      return { success: true, data, meta: buildMeta(request) };
    },
  );

  app.get(
    '/api/v1/carriers/bookings',
    { preHandler: requireRole(CARRIER_READ_ROLES) },
    async (request) => {
      const query = ListCarrierBookingsQuerySchema.parse(request.query);
      const { items, totalItems } = await service.listBookings(request.principal!, query);
      return {
        success: true,
        data: { items, pagination: buildPaginationMeta(query.page, query.pageSize, totalItems) },
        meta: buildMeta(request),
      };
    },
  );

  app.get(
    '/api/v1/carriers/shipments/:shipmentId/booking',
    { preHandler: requireRole(CARRIER_READ_ROLES) },
    async (request) => {
      const { shipmentId } = request.params as { shipmentId: string };
      const data = await service.getShipmentCarrierDetail(
        request.principal!,
        UuidSchema.parse(shipmentId),
      );
      return { success: true, data, meta: buildMeta(request) };
    },
  );

  app.get(
    '/api/v1/carriers/shipments/:shipmentId/rates',
    { preHandler: requireRole(CARRIER_READ_ROLES) },
    async (request) => {
      const { shipmentId } = request.params as { shipmentId: string };
      const { carrierAccountId, weightKg } = (request.query ?? {}) as {
        carrierAccountId?: string;
        weightKg?: string;
      };
      const items = await service.getRatesForShipment(
        request.principal!,
        UuidSchema.parse(shipmentId),
        UuidSchema.parse(carrierAccountId),
        weightKg ? Number(weightKg) : 1.5,
      );
      return { success: true, data: { items }, meta: buildMeta(request) };
    },
  );

  app.post(
    '/api/v1/carriers/shipments/:shipmentId/rate-shop',
    { preHandler: requireRole(CARRIER_READ_ROLES) },
    async (request) => {
      const { shipmentId } = request.params as { shipmentId: string };
      const body = (request.body ?? {}) as { weightKg?: number };
      const items = await service.rateShopShipment(
        request.principal!,
        UuidSchema.parse(shipmentId),
        body.weightKg && Number(body.weightKg) > 0 ? Number(body.weightKg) : 1.5,
      );
      return { success: true, data: { items }, meta: buildMeta(request) };
    },
  );

  app.post(
    '/api/v1/carriers/shipments/:shipmentId/book',
    { preHandler: requireRole(CARRIER_EXECUTE_ROLES) },
    async (request, reply) => {
      const { shipmentId } = request.params as { shipmentId: string };
      const body = BookCarrierShipmentSchema.parse(request.body);
      const data = await service.bookShipment(
        request.principal!,
        UuidSchema.parse(shipmentId),
        body,
        getActor(request),
      );
      return reply.status(201).send({ success: true, data, meta: buildMeta(request) });
    },
  );

  app.get(
    '/api/v1/carriers/bookings/:bookingId/label',
    { preHandler: requireRole(CARRIER_READ_ROLES) },
    async (request) => {
      const { bookingId } = request.params as { bookingId: string };
      const data = await service.getBookingLabel(request.principal!, UuidSchema.parse(bookingId));
      return { success: true, data, meta: buildMeta(request) };
    },
  );

  app.post(
    '/api/v1/carriers/bookings/:bookingId/sync',
    { preHandler: requireRole(CARRIER_EXECUTE_ROLES) },
    async (request) => {
      const { bookingId } = request.params as { bookingId: string };
      const data = await service.syncBookingTracking(
        request.principal!,
        UuidSchema.parse(bookingId),
      );
      return { success: true, data, meta: buildMeta(request) };
    },
  );

  app.post(
    '/api/v1/carriers/bookings/:bookingId/cancel',
    { preHandler: requireRole(CARRIER_MANAGE_ROLES) },
    async (request) => {
      const { bookingId } = request.params as { bookingId: string };
      const data = await service.cancelBooking(
        request.principal!,
        UuidSchema.parse(bookingId),
        getActor(request),
      );
      return { success: true, data, meta: buildMeta(request) };
    },
  );

  // External carrier webhook callback (authenticated via HMAC-SHA256)
  app.post('/api/v1/carriers/webhooks/:accountId', async (request) => {
    const { accountId } = request.params as { accountId: string };
    const sig =
      (request.headers['x-shiprocket-hmac-sha256'] as string | undefined) ??
      (request.headers['x-webhook-signature'] as string | undefined);
    const payload = (request.body ?? {}) as Record<string, unknown>;
    const rawBody = request.rawBody ?? JSON.stringify(payload);
    const data = await service.ingestWebhook({
      accountId: UuidSchema.parse(accountId),
      ...(sig ? { signatureHeader: sig } : {}),
      rawBody,
      payload,
    });
    return { success: true, data, meta: buildMeta(request) };
  });
}
