-- GAP-04: Physical Thermal Printer Registry & Traceable Print Jobs
-- Target: PostgreSQL 16+

CREATE TABLE IF NOT EXISTS label_printers (
  id UUID PRIMARY KEY,
  warehouse_id UUID NOT NULL REFERENCES warehouses(id) ON DELETE CASCADE,
  printer_name VARCHAR(120) NOT NULL,
  printer_type VARCHAR(32) NOT NULL CHECK (printer_type IN ('thermal_zebra', 'thermal_tsc', 'cups_laser', 'browser_fallback')),
  printer_model VARCHAR(80),
  connection_method VARCHAR(32) NOT NULL CHECK (connection_method IN ('tcp_9100', 'cups', 'browser', 'zpl_download')),
  host_ip VARCHAR(120),
  port INTEGER DEFAULT 9100,
  print_language VARCHAR(16) NOT NULL DEFAULT 'zpl' CHECK (print_language IN ('zpl', 'html', 'svg')),
  label_size VARCHAR(16) NOT NULL DEFAULT '4x6' CHECK (label_size IN ('4x6', '4x2', '2x1')),
  assigned_station VARCHAR(80),
  status VARCHAR(24) NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'offline', 'maintenance', 'inactive')),
  created_by UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE (warehouse_id, printer_name)
);

CREATE TABLE IF NOT EXISTS label_print_jobs (
  id UUID PRIMARY KEY,
  print_log_id UUID REFERENCES label_print_logs(id) ON DELETE SET NULL,
  printer_id UUID REFERENCES label_printers(id) ON DELETE SET NULL,
  warehouse_id UUID NOT NULL REFERENCES warehouses(id) ON DELETE CASCADE,
  entity_type VARCHAR(32) NOT NULL,
  entity_id VARCHAR(128) NOT NULL,
  copies INTEGER NOT NULL DEFAULT 1,
  payload TEXT,
  status VARCHAR(24) NOT NULL DEFAULT 'queued' CHECK (
    status IN ('queued', 'submitted', 'processing', 'completed', 'failed', 'cancelled')
  ),
  attempts INTEGER NOT NULL DEFAULT 0,
  error_message TEXT,
  submitted_by UUID REFERENCES users(id) ON DELETE SET NULL,
  submitted_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  completed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_label_print_jobs_wh ON label_print_jobs(warehouse_id, created_at DESC);
