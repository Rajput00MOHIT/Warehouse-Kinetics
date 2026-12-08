-- Upgrade Shift Management & Prepare Future Attendance Architecture
-- 1. Enhance shift_schedules with timezone, derived schedule_day, overnight flag, duration, and UTC planned timestamps
ALTER TABLE shift_schedules
  ADD COLUMN IF NOT EXISTS timezone VARCHAR(64) NOT NULL DEFAULT 'UTC',
  ADD COLUMN IF NOT EXISTS schedule_day VARCHAR(16),
  ADD COLUMN IF NOT EXISTS is_overnight BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS duration_minutes INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS planned_start_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS planned_end_at TIMESTAMPTZ;

-- Backfill existing shift_schedules safely without data loss
UPDATE shift_schedules s
SET
  timezone = COALESCE(NULLIF(w.timezone, ''), 'UTC'),
  schedule_day = LOWER(TO_CHAR(s.schedule_date, 'Dy')),
  is_overnight = (s.end_time < s.start_time),
  duration_minutes = CASE
    WHEN s.end_time < s.start_time THEN
      (EXTRACT(EPOCH FROM (s.end_time::time - s.start_time::time)) / 60)::integer + 1440
    ELSE
      GREATEST(0, (EXTRACT(EPOCH FROM (s.end_time::time - s.start_time::time)) / 60)::integer)
  END,
  planned_start_at = (s.schedule_date::timestamp + s.start_time::time) AT TIME ZONE COALESCE(NULLIF(w.timezone, ''), 'UTC'),
  planned_end_at = (
    (s.schedule_date + CASE WHEN s.end_time < s.start_time THEN 1 ELSE 0 END)::timestamp
    + s.end_time::time
  ) AT TIME ZONE COALESCE(NULLIF(w.timezone, ''), 'UTC')
FROM warehouses w
WHERE w.id = s.warehouse_id;

-- 2. Create dedicated attendance_records table (separate from planned shift_schedules)
-- Prepares architecture for future Clock-In / Clock-Out module
CREATE TABLE IF NOT EXISTS attendance_records (
  id UUID PRIMARY KEY,
  warehouse_id UUID NOT NULL REFERENCES warehouses(id) ON DELETE RESTRICT,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  employee_id VARCHAR(64),
  shift_schedule_id UUID REFERENCES shift_schedules(id) ON DELETE SET NULL,
  shift_assignment_id UUID REFERENCES shift_assignments(id) ON DELETE SET NULL,
  clock_in_at TIMESTAMPTZ NOT NULL,
  clock_out_at TIMESTAMPTZ,
  attendance_date DATE NOT NULL,
  attendance_day VARCHAR(16) NOT NULL,
  timezone VARCHAR(64) NOT NULL,
  late_arrival_minutes INTEGER NOT NULL DEFAULT 0 CHECK (late_arrival_minutes >= 0),
  early_departure_minutes INTEGER CHECK (early_departure_minutes IS NULL OR early_departure_minutes >= 0),
  worked_minutes INTEGER CHECK (worked_minutes IS NULL OR worked_minutes >= 0),
  status VARCHAR(24) NOT NULL DEFAULT 'clocked_in' CHECK (status IN ('clocked_in', 'on_break', 'clocked_out', 'absent', 'excused')),
  notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_attendance_records_wh_date ON attendance_records(warehouse_id, attendance_date);
CREATE INDEX IF NOT EXISTS idx_attendance_records_user_date ON attendance_records(user_id, attendance_date);
CREATE INDEX IF NOT EXISTS idx_attendance_records_schedule ON attendance_records(shift_schedule_id);
CREATE INDEX IF NOT EXISTS idx_attendance_records_employee_id ON attendance_records(employee_id);

-- Migrate any existing clock-in/clock-out records from shift_assignments into attendance_records without data loss
INSERT INTO attendance_records (
  id,
  warehouse_id,
  user_id,
  employee_id,
  shift_schedule_id,
  shift_assignment_id,
  clock_in_at,
  clock_out_at,
  attendance_date,
  attendance_day,
  timezone,
  late_arrival_minutes,
  early_departure_minutes,
  worked_minutes,
  status,
  notes,
  created_at,
  updated_at
)
SELECT
  sa.id,
  sa.warehouse_id,
  sa.user_id,
  u.employee_id,
  sa.shift_schedule_id,
  sa.id,
  sa.clock_in_at,
  sa.clock_out_at,
  (sa.clock_in_at AT TIME ZONE COALESCE(NULLIF(w.timezone, ''), 'UTC'))::date,
  LOWER(TO_CHAR(sa.clock_in_at AT TIME ZONE COALESCE(NULLIF(w.timezone, ''), 'UTC'), 'Dy')),
  COALESCE(NULLIF(w.timezone, ''), 'UTC'),
  CASE
    WHEN s.planned_start_at IS NOT NULL AND sa.clock_in_at > s.planned_start_at THEN
      FLOOR(EXTRACT(EPOCH FROM (sa.clock_in_at - s.planned_start_at)) / 60)::integer
    ELSE 0
  END,
  CASE
    WHEN sa.clock_out_at IS NOT NULL AND s.planned_end_at IS NOT NULL AND sa.clock_out_at < s.planned_end_at THEN
      FLOOR(EXTRACT(EPOCH FROM (s.planned_end_at - sa.clock_out_at)) / 60)::integer
    WHEN sa.clock_out_at IS NOT NULL THEN 0
    ELSE NULL
  END,
  sa.worked_minutes,
  CASE sa.attendance_status
    WHEN 'checked_in' THEN 'clocked_in'
    WHEN 'on_break' THEN 'on_break'
    WHEN 'checked_out' THEN 'clocked_out'
    WHEN 'absent' THEN 'absent'
    WHEN 'excused' THEN 'excused'
    ELSE 'clocked_in'
  END,
  sa.handover_notes,
  sa.created_at,
  sa.updated_at
FROM shift_assignments sa
JOIN users u ON u.id = sa.user_id
JOIN warehouses w ON w.id = sa.warehouse_id
JOIN shift_schedules s ON s.id = sa.shift_schedule_id
WHERE sa.clock_in_at IS NOT NULL
ON CONFLICT (id) DO NOTHING;
