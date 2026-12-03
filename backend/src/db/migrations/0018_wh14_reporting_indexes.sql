-- WH-14: Operational Reporting & Analytics
-- Additive, read-only analytical indexes supporting bounded UTC date-range queries.
-- Zero new tables, zero changes to WH-01..WH-13 columns/constraints, and preserves idx_pick_exec_wh_picked.

CREATE INDEX IF NOT EXISTS idx_wh14_receipts_wh_completed
  ON receipts(warehouse_id, completed_at) WHERE status = 'completed';

CREATE INDEX IF NOT EXISTS idx_wh14_putaway_placements_wh_placed
  ON putaway_placements(warehouse_id, placed_at);

CREATE INDEX IF NOT EXISTS idx_wh14_putaway_tasks_wh_completed
  ON putaway_tasks(warehouse_id, completed_at) WHERE status = 'completed';

CREATE INDEX IF NOT EXISTS idx_wh14_int_move_tasks_wh_completed
  ON internal_movement_tasks(warehouse_id, completed_at) WHERE status = 'completed';

CREATE INDEX IF NOT EXISTS idx_wh14_outbound_orders_wh_created
  ON outbound_orders(warehouse_id, created_at) WHERE status <> 'cancelled';

CREATE INDEX IF NOT EXISTS idx_wh14_pack_pkg_wh_sealed
  ON pack_packages(warehouse_id, sealed_at) WHERE status = 'sealed';

CREATE INDEX IF NOT EXISTS idx_wh14_shipments_wh_dispatched
  ON shipments(warehouse_id, dispatched_at) WHERE status = 'dispatched';

CREATE INDEX IF NOT EXISTS idx_wh14_return_receipts_wh_received
  ON return_receipts(warehouse_id, received_at);

CREATE INDEX IF NOT EXISTS idx_wh14_bill_stmt_wh_period
  ON billing_statements(warehouse_id, period_start_utc, period_end_utc);
