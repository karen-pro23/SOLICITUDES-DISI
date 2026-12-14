-- Migración 028: Índices de rendimiento para reportes ejecutivos (Bloque 1)
-- Idempotente: run-migrations.js re-ejecuta todos los archivos .sql en cada ejecución.

CREATE INDEX IF NOT EXISTS idx_requests_created_at
  ON requests (created_at);

CREATE INDEX IF NOT EXISTS idx_requests_completed_at
  ON requests (completed_at)
  WHERE completed_at IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_requests_assigned_status
  ON requests (assigned_to, status);

CREATE INDEX IF NOT EXISTS idx_requests_area_status
  ON requests (area_id, status);
