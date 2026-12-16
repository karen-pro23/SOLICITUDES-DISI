-- Migration 032: Add equipment field to requests for Technical Support tickets
-- Idempotent: run-migrations.js has no migration tracking table and re-runs every SQL file.

ALTER TABLE requests ADD COLUMN IF NOT EXISTS equipment VARCHAR(200);
