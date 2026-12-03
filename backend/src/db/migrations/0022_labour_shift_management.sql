-- WMS-LABOUR01: Labour & Shift Management
-- Target: PostgreSQL 16+

-- 1. Workforce Profiles (Extends core users with employee & operational skills attributes)
CREATE TABLE IF NOT EXISTS workforce_profiles (
  user_id UUID PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  badge_number VARCHAR(48) UNIQUE,
  phone_number VARCHAR(32),
  primary_role VARCHAR(48) NOT NULL,
  skills JSONB NOT NULL DEFAULT '[]'::jsonb,
  employment_type VARCHAR(24) NOT NULL DEFAULT 'full_time' CHECK (employment_type IN ('full_time', 'part_time', 'contractor', 'temporary')),
  status VARCHAR(24) NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'on_leave', 'suspended', 'inactive')),
  hourly_rate NUMERIC(10, 2) CHECK (hourly_rate IS NULL OR hourly_rate >= 0),
  emergency_contact_name VARCHAR(120),
  emergency_contact_phone VARCHAR(32),
  notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_workforce_profiles_status ON workforce_profiles(status);
CREATE INDEX IF NOT EXISTS idx_workforce_profiles_badge ON workforce_profiles(badge_number);

-- 2. Shift Schedules (Planned daily shifts per warehouse)
CREATE TABLE IF NOT EXISTS shift_schedules (
  id UUID PRIMARY KEY,
  warehouse_id UUID NOT NULL REFERENCES warehouses(id) ON DELETE RESTRICT,
  shift_name VARCHAR(64) NOT NULL,
  schedule_date DATE NOT NULL,
  start_time VARCHAR(8) NOT NULL,
  end_time VARCHAR(8) NOT NULL,
  supervisor_id UUID REFERENCES users(id) ON DELETE SET NULL,
  status VARCHAR(24) NOT NULL DEFAULT 'scheduled' CHECK (status IN ('scheduled', 'in_progress', 'completed', 'cancelled')),
  target_headcount INTEGER NOT NULL DEFAULT 1 CHECK (target_headcount >= 1),
  actual_headcount INTEGER NOT NULL DEFAULT 0 CHECK (actual_headcount >= 0),
  started_at TIMESTAMPTZ,
  completed_at TIMESTAMPTZ,
  notes TEXT,
  version INTEGER NOT NULL DEFAULT 1,
  created_by UUID NOT NULL REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT uq_shift_schedule UNIQUE (warehouse_id, shift_name, schedule_date)
);

CREATE INDEX IF NOT EXISTS idx_shift_schedules_wh_date ON shift_schedules(warehouse_id, schedule_date);
CREATE INDEX IF NOT EXISTS idx_shift_schedules_status ON shift_schedules(warehouse_id, status);

-- 3. Shift Assignments & Attendance (Worker allocation, clock in/out, and status tracking)
CREATE TABLE IF NOT EXISTS shift_assignments (
  id UUID PRIMARY KEY,
  shift_schedule_id UUID NOT NULL REFERENCES shift_schedules(id) ON DELETE CASCADE,
  warehouse_id UUID NOT NULL REFERENCES warehouses(id) ON DELETE RESTRICT,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  assigned_role VARCHAR(48) NOT NULL,
  assigned_zone_id UUID REFERENCES zones(id) ON DELETE SET NULL,
  attendance_status VARCHAR(24) NOT NULL DEFAULT 'scheduled' CHECK (attendance_status IN ('scheduled', 'checked_in', 'on_break', 'checked_out', 'absent', 'excused')),
  clock_in_at TIMESTAMPTZ,
  clock_out_at TIMESTAMPTZ,
  break_minutes INTEGER NOT NULL DEFAULT 0 CHECK (break_minutes >= 0),
  worked_minutes INTEGER CHECK (worked_minutes IS NULL OR worked_minutes >= 0),
  handover_notes TEXT,
  version INTEGER NOT NULL DEFAULT 1,
  assigned_by UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT uq_shift_user UNIQUE (shift_schedule_id, user_id)
);

CREATE INDEX IF NOT EXISTS idx_shift_assignments_shift ON shift_assignments(shift_schedule_id);
CREATE INDEX IF NOT EXISTS idx_shift_assignments_user ON shift_assignments(user_id, attendance_status);
CREATE INDEX IF NOT EXISTS idx_shift_assignments_wh_status ON shift_assignments(warehouse_id, attendance_status);

-- 4. Labour Activities (Granular activity tracking and productivity logs)
CREATE TABLE IF NOT EXISTS labour_activities (
  id UUID PRIMARY KEY,
  shift_assignment_id UUID REFERENCES shift_assignments(id) ON DELETE SET NULL,
  warehouse_id UUID NOT NULL REFERENCES warehouses(id) ON DELETE RESTRICT,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  activity_type VARCHAR(32) NOT NULL CHECK (activity_type IN ('receiving', 'putaway', 'cycle_count', 'movement', 'picking', 'packing', 'dispatch', 'break', 'indirect')),
  reference_entity_type VARCHAR(32),
  reference_entity_id UUID,
  units_processed INTEGER NOT NULL DEFAULT 0 CHECK (units_processed >= 0),
  started_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  completed_at TIMESTAMPTZ,
  duration_minutes INTEGER CHECK (duration_minutes IS NULL OR duration_minutes >= 0),
  notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_labour_activities_user_wh ON labour_activities(warehouse_id, user_id, started_at);
CREATE INDEX IF NOT EXISTS idx_labour_activities_shift ON labour_activities(shift_assignment_id);
