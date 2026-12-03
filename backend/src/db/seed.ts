import { randomUUID } from 'node:crypto';
import type { Role } from '@ops/contracts';
import { loadConfig } from '../config/env.js';
import { createPool, withTransaction } from './connection.js';
import { hashPassword } from '../modules/auth/password.js';

interface SeedUserSpec {
  email: string;
  fullName: string;
  roles: Role[];
  hasGlobalWarehouseAccess: boolean;
  assignToDevWarehouse?: boolean;
}

const DEV_USERS: SeedUserSpec[] = [
  {
    email: 'admin@ops.local',
    fullName: 'Platform Admin',
    roles: ['warehouse_admin'],
    hasGlobalWarehouseAccess: true,
  },
  {
    email: 'owner@ops.local',
    fullName: 'Warehouse Owner',
    roles: ['warehouse_owner'],
    hasGlobalWarehouseAccess: true,
  },
  {
    email: 'finance@ops.local',
    fullName: 'Finance Manager',
    roles: ['finance_manager'],
    hasGlobalWarehouseAccess: true,
  },
  {
    email: 'manager@ops.local',
    fullName: 'Bengaluru Warehouse Manager',
    roles: ['warehouse_manager'],
    hasGlobalWarehouseAccess: false,
    assignToDevWarehouse: true,
  },
  {
    email: 'receiver@ops.local',
    fullName: 'Receiving Operator',
    roles: ['receiving_operator'],
    hasGlobalWarehouseAccess: false,
    assignToDevWarehouse: true,
  },
  {
    email: 'inventory@ops.local',
    fullName: 'Inventory Controller',
    roles: ['inventory_controller'],
    hasGlobalWarehouseAccess: false,
    assignToDevWarehouse: true,
  },
  {
    email: 'picker@ops.local',
    fullName: 'Picking Operator',
    roles: ['picking_operator'],
    hasGlobalWarehouseAccess: false,
    assignToDevWarehouse: true,
  },
  {
    email: 'supervisor@ops.local',
    fullName: 'Operations Supervisor',
    roles: ['operations_supervisor'],
    hasGlobalWarehouseAccess: false,
    assignToDevWarehouse: true,
  },
  {
    email: 'viewer@ops.local',
    fullName: 'Warehouse Viewer',
    roles: ['viewer'],
    hasGlobalWarehouseAccess: false,
    assignToDevWarehouse: true,
  },
];

async function main(): Promise<void> {
  const config = loadConfig();
  if (config.NODE_ENV === 'production') {
    console.error('Refusing to run development seed in NODE_ENV=production.');
    process.exit(1);
  }

  const pool = createPool(config);
  if (!pool) {
    console.error('DATABASE_URL is required to seed users.');
    process.exit(1);
  }

  const devPassword = process.env.DEV_SEED_PASSWORD ?? 'OpsDev@2026!';
  const passwordHash = await hashPassword(devPassword);

  try {
    await withTransaction(pool, async (tx) => {
      // Ensure at least one warehouse exists for scoped operator assignments
      const existingWh = await tx.query<{ id: string }>(
        `SELECT id FROM warehouses ORDER BY created_at ASC LIMIT 1`,
      );
      let devWarehouseId = existingWh.rows[0]?.id;

      if (!devWarehouseId) {
        devWarehouseId = randomUUID();
        await tx.query(
          `INSERT INTO warehouses (
             id, code, name, warehouse_type, status, timezone, working_days, shifts,
             address_line1, city, state, postal_code, country, dock_count
           ) VALUES ($1,$2,$3,$4,$5,$6,$7::jsonb,$8::jsonb,$9,$10,$11,$12,$13,$14)`,
          [
            devWarehouseId,
            'WH-BLR-01',
            'Bengaluru Peenya 3PL Hub',
            '3pl_multi_client',
            'active',
            'Asia/Kolkata',
            JSON.stringify(['mon', 'tue', 'wed', 'thu', 'fri', 'sat']),
            JSON.stringify([{ name: 'Day Shift', startTime: '09:00', endTime: '18:00' }]),
            'Plot 42, Peenya Industrial Area',
            'Bengaluru',
            'Karnataka',
            '560058',
            'IN',
            6,
          ],
        );
      }

      for (const spec of DEV_USERS) {
        const existingUser = await tx.query<{ id: string }>(
          `SELECT id FROM users WHERE LOWER(email) = LOWER($1)`,
          [spec.email],
        );
        const userId = existingUser.rows[0]?.id ?? randomUUID();

        if (!existingUser.rows[0]) {
          await tx.query(
            `INSERT INTO users (id, email, password_hash, full_name, is_active, has_global_warehouse_access)
             VALUES ($1, $2, $3, $4, true, $5)`,
            [userId, spec.email, passwordHash, spec.fullName, spec.hasGlobalWarehouseAccess],
          );
        }

        for (const role of spec.roles) {
          await tx.query(
            `INSERT INTO user_roles (user_id, role)
             VALUES ($1, $2)
             ON CONFLICT (user_id, role) DO NOTHING`,
            [userId, role],
          );
        }

        if (spec.assignToDevWarehouse && devWarehouseId) {
          await tx.query(
            `INSERT INTO user_warehouse_scopes (user_id, warehouse_id)
             VALUES ($1, $2)
             ON CONFLICT (user_id, warehouse_id) DO NOTHING`,
            [userId, devWarehouseId],
          );
        }
      }
    });

    console.log('Seeded development users successfully (email domain: @ops.local).');
  } finally {
    await pool.end();
  }
}

void main();
