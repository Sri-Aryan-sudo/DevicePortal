-- Migration: Add comments column to devices table
-- Free-form notes/comments shown in the shared device info popover/panel
-- across the portal (Explorer, Dashboard, drill-downs, Device Info page).
-- Editable by POC/ADMIN via the existing device update endpoints.

ALTER TABLE devices ADD COLUMN IF NOT EXISTS comments TEXT;
