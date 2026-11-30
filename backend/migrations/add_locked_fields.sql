-- Migration: Track which device fields were manually edited via the portal
-- (POC/ADMIN "Edit Device"), so that CSV/ingestion re-imports no longer
-- silently overwrite those values. Populated by deviceController.js on
-- every edit; checked by csvController.js and data-ingestion/ingest.py
-- before applying incoming CSV values for the overlapping columns
-- (current_user, location_site, placement_type, usage_purpose, device_repurpose).

ALTER TABLE devices ADD COLUMN IF NOT EXISTS locked_fields TEXT[] NOT NULL DEFAULT '{}';
