-- Migration: Tracks CSV files picked up from the SharePoint folder by
-- data-ingestion/sharepoint_sync.py so each file version is ingested once.
-- A file is re-ingested only when its SharePoint eTag changes or the
-- previous attempt failed.

CREATE TABLE IF NOT EXISTS sharepoint_ingestion_log (
    item_id         TEXT PRIMARY KEY,
    file_path       TEXT NOT NULL,
    etag            TEXT,
    last_modified   TIMESTAMPTZ,
    status          TEXT NOT NULL CHECK (status IN ('success', 'failed')),
    total_rows      INTEGER,
    valid_rows      INTEGER,
    inserted        INTEGER,
    updated         INTEGER,
    skipped         INTEGER,
    row_errors      INTEGER,
    error_message   TEXT,
    processed_at    TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
