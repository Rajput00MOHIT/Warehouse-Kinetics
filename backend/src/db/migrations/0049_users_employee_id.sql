-- Separate employee_id and department into independent columns on users
ALTER TABLE users
  ADD COLUMN IF NOT EXISTS employee_id VARCHAR(64);

-- Safely migrate legacy combined values ("<employee_id> · <department>") without data loss
UPDATE users
SET employee_id = COALESCE(employee_id, NULLIF(BTRIM(split_part(department, ' · ', 1)), '')),
    department = NULLIF(BTRIM(substr(department, strpos(department, ' · ') + 3)), '')
WHERE department IS NOT NULL
  AND strpos(department, ' · ') > 0;

-- Migrate standalone legacy employee-code-only values (e.g. "EMP101") if department was blank
UPDATE users
SET employee_id = BTRIM(department),
    department = NULL
WHERE employee_id IS NULL
  AND department IS NOT NULL
  AND BTRIM(department) ~* '^EMP[-_]?[0-9]+$';

CREATE INDEX IF NOT EXISTS idx_users_employee_id
  ON users(employee_id)
  WHERE employee_id IS NOT NULL;
