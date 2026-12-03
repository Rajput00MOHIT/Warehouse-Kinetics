-- WH-02 -> WH-01: Safe Preflight, Backfill & UUID Foreign Key Conversion
-- Target: PostgreSQL 16+

DO $$
DECLARE
  unmapped_zones INTEGER;
  unmapped_locations INTEGER;
BEGIN
  -- 1. Map any legacy zones.default_client_id matching clients.code -> clients.id::text
  UPDATE zones z
  SET default_client_id = c.id::text
  FROM clients c
  WHERE z.default_client_id IS NOT NULL
    AND z.default_client_id = c.code;

  -- 2. Map any legacy locations.override_client_id matching clients.code -> clients.id::text
  UPDATE locations l
  SET override_client_id = c.id::text
  FROM clients c
  WHERE l.override_client_id IS NOT NULL
    AND l.override_client_id = c.code;

  -- 3. Abort if any non-null value is still not a valid clients.id UUID
  SELECT COUNT(*) INTO unmapped_zones
  FROM zones z
  WHERE z.default_client_id IS NOT NULL
    AND NOT EXISTS (SELECT 1 FROM clients c WHERE c.id::text = z.default_client_id);

  SELECT COUNT(*) INTO unmapped_locations
  FROM locations l
  WHERE l.override_client_id IS NOT NULL
    AND NOT EXISTS (SELECT 1 FROM clients c WHERE c.id::text = l.override_client_id);

  IF unmapped_zones > 0 OR unmapped_locations > 0 THEN
    RAISE EXCEPTION
      'WH-02 preflight failed: % unmapped zone client ref(s) and % unmapped location client ref(s) found.',
      unmapped_zones, unmapped_locations;
  END IF;
END $$;

ALTER TABLE zones
  ALTER COLUMN default_client_id TYPE UUID USING NULLIF(default_client_id, '')::uuid,
  ADD CONSTRAINT fk_zones_default_client FOREIGN KEY (default_client_id) REFERENCES clients(id) ON DELETE RESTRICT;

ALTER TABLE locations
  ALTER COLUMN override_client_id TYPE UUID USING NULLIF(override_client_id, '')::uuid,
  ADD CONSTRAINT fk_locations_override_client FOREIGN KEY (override_client_id) REFERENCES clients(id) ON DELETE RESTRICT;
