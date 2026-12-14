-- Migration 030: Systems -> Modules hierarchy (idempotent)
CREATE TABLE IF NOT EXISTS systems (
  system_id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  name TEXT NOT NULL UNIQUE,
  description TEXT,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE modules
  ADD COLUMN IF NOT EXISTS system_id BIGINT REFERENCES systems(system_id) ON DELETE SET NULL;
ALTER TABLE requests
  ADD COLUMN IF NOT EXISTS system_id BIGINT REFERENCES systems(system_id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_modules_system_id ON modules (system_id);
CREATE INDEX IF NOT EXISTS idx_requests_system_id ON requests (system_id);

-- Initial bootstrap only: seed default systems and map legacy modules once when systems table is empty,
-- so subsequent migration runs never re-insert renamed/deleted systems or overwrite unassigned modules.
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM systems LIMIT 1) THEN
    INSERT INTO systems (name) VALUES ('SIGES'), ('SUGES'), ('CIRTA'), ('BIENES')
    ON CONFLICT (name) DO NOTHING;

    UPDATE modules
    SET system_id = (SELECT system_id FROM systems WHERE name = 'BIENES')
    WHERE system_id IS NULL AND name = 'BIENES PATRIMONIALES';

    UPDATE modules
    SET system_id = (SELECT system_id FROM systems WHERE name = 'SIGES')
    WHERE system_id IS NULL;
  END IF;
END $$;

UPDATE requests r
SET system_id = m.system_id
FROM modules m
WHERE r.module_id = m.module_id
  AND r.system_id IS NULL
  AND m.system_id IS NOT NULL;
