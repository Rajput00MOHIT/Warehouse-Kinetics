import { randomUUID } from 'node:crypto';
import { loadConfig } from '../config/env.js';
import { createPool } from './connection.js';
import { hashPassword } from '../modules/auth/password.js';

const EMPLOYEES = [
  { employeeId: 'IND-EMP-001', email: 'whadmin.ind01@ops.local', fullName: 'Aarav Sharma', department: 'Administration', role: 'warehouse_admin', badge: 'IND-B01' },
  { employeeId: 'IND-EMP-002', email: 'owner.ind01@ops.local', fullName: 'Vikram Patel', department: 'Executive', role: 'warehouse_owner', badge: 'IND-B02' },
  { employeeId: 'IND-EMP-003', email: 'manager.ind01@ops.local', fullName: 'Rohan Verma', department: 'Warehouse Operations', role: 'warehouse_manager', badge: 'IND-B03' },
  { employeeId: 'IND-EMP-004', email: 'finance.ind01@ops.local', fullName: 'Priya Nair', department: 'Finance & Billing', role: 'finance_manager', badge: 'IND-B04' },
  { employeeId: 'IND-EMP-005', email: 'supervisor.ind01@ops.local', fullName: 'Karan Joshi', department: 'Floor Operations', role: 'operations_supervisor', badge: 'IND-B05' },
  { employeeId: 'IND-EMP-006', email: 'inventory.ind01@ops.local', fullName: 'Neha Kulkarni', department: 'Inventory Control', role: 'inventory_controller', badge: 'IND-B06' },
  { employeeId: 'IND-EMP-007', email: 'receiving.ind01@ops.local', fullName: 'Deepak Yadav', department: 'Inbound', role: 'receiving_operator', badge: 'IND-B07' },
  { employeeId: 'IND-EMP-008', email: 'picking.ind01@ops.local', fullName: 'Suresh Tiwari', department: 'Outbound', role: 'picking_operator', badge: 'IND-B08' },
  { employeeId: 'IND-EMP-009', email: 'viewer.ind01@ops.local', fullName: 'Ananya Gupta', department: 'Audit & Reporting', role: 'viewer', badge: 'IND-B09' },
] as const;

async function main() {
  const pool = createPool(loadConfig());
  if (!pool) throw new Error('DATABASE_URL is required');

  const whRes = await pool.query<{ id: string; code: string }>(
    `SELECT id, code FROM warehouses WHERE code = 'WH-IND-01'`,
  );
  if (!whRes.rows[0]) {
    throw new Error('Warehouse WH-IND-01 not found');
  }
  const whId = whRes.rows[0].id;
  const passwordHash = await hashPassword(process.env.DEV_SEED_PASSWORD ?? 'OpsDev@2026!');

  for (const emp of EMPLOYEES) {
    const existing = await pool.query<{ id: string }>('SELECT id FROM users WHERE email = $1', [emp.email]);
    const userId = existing.rows[0]?.id ?? randomUUID();

    if (!existing.rows[0]) {
      await pool.query(
        `INSERT INTO users (
           id, email, password_hash, full_name, employee_id, department,
           is_active, has_global_warehouse_access, must_change_password
         ) VALUES ($1, $2, $3, $4, $5, $6, true, false, false)`,
        [userId, emp.email, passwordHash, emp.fullName, emp.employeeId, emp.department],
      );
    }

    await pool.query(
      'INSERT INTO user_roles (user_id, role) VALUES ($1, $2) ON CONFLICT DO NOTHING',
      [userId, emp.role],
    );

    await pool.query(
      'INSERT INTO user_warehouse_scopes (user_id, warehouse_id) VALUES ($1, $2) ON CONFLICT DO NOTHING',
      [userId, whId],
    );

    await pool.query(
      `INSERT INTO workforce_profiles (user_id, badge_number, primary_role, employment_type, status)
       VALUES ($1, $2, $3, 'full_time', 'active')
       ON CONFLICT (user_id) DO NOTHING`,
      [userId, emp.badge, emp.role],
    );
  }

  const verify = await pool.query(
    `SELECT u.employee_id, u.full_name, u.email, u.department, ur.role, w.code AS warehouse_code
     FROM users u
     JOIN user_roles ur ON ur.user_id = u.id
     JOIN user_warehouse_scopes uws ON uws.user_id = u.id
     JOIN warehouses w ON w.id = uws.warehouse_id
     WHERE w.code = 'WH-IND-01'
     ORDER BY u.employee_id`,
  );
  console.table(verify.rows);
  await pool.end();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
