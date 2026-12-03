import { RoleSchema, type Role } from '@ops/contracts';
import type { TestPrincipalResolver } from '../src/middleware/auth.js';

/**
 * Isolated test-only principal resolver. Never registered in production or development runtime.
 */
export const headerTestPrincipalResolver: TestPrincipalResolver = async (request) => {
  if (request.headers['x-unauthenticated'] === 'true') {
    return;
  }

  const actorId = request.headers['x-actor-id'];
  const actorRole = request.headers['x-actor-role'];

  if (typeof actorId === 'string' && actorId.trim().length > 0) {
    const rawRoles =
      typeof actorRole === 'string' && actorRole.trim().length > 0
        ? actorRole.split(',').map((r) => r.trim())
        : ['viewer'];
    const roles = rawRoles
      .map((r) => RoleSchema.safeParse(r))
      .filter((r): r is { success: true; data: Role } => r.success)
      .map((r) => r.data);

    request.principal = {
      userId: actorId.trim(),
      roles: roles.length > 0 ? roles : ['viewer'],
      hasGlobalWarehouseAccess: true,
      warehouseIds: [],
    };
    return;
  }

  request.principal = {
    userId: 'test-admin',
    roles: ['warehouse_admin'],
    hasGlobalWarehouseAccess: true,
    warehouseIds: [],
  };
};
