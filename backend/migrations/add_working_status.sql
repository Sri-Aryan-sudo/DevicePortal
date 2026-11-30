-- Add the column first (safe to re-run: IF NOT EXISTS skips cleanly if it exists).
ALTER TABLE devices
  ADD COLUMN IF NOT EXISTS working_status VARCHAR(7) NOT NULL DEFAULT 'Unknown';

-- Add the CHECK constraint separately, guarded by an explicit catalog lookup.
-- A column-level "ADD COLUMN IF NOT EXISTS ... CONSTRAINT ... CHECK (...)" is
-- not reliably idempotent on every PostgreSQL version: if the column already
-- exists, some versions still attempt to (re)add the named constraint and
-- fail with "constraint ... already exists" instead of skipping it. Checking
-- pg_constraint directly avoids that regardless of version.
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'devices_working_status_check'
  ) THEN
    ALTER TABLE devices
      ADD CONSTRAINT devices_working_status_check
      CHECK (working_status IN ('Good', 'Bad', 'Unknown'));
  END IF;
END $$;
