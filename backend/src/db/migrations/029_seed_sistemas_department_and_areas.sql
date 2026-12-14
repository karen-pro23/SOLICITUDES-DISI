-- Migration 029: Seed Departamento de Sistemas (is_it = TRUE) and its 6 official areas
-- Idempotent and safe to re-run with run-migrations.js

DO $$
DECLARE
  v_dept_id BIGINT;
BEGIN
  SELECT department_id
  INTO v_dept_id
  FROM departments
  WHERE is_it = TRUE
    AND is_active = TRUE
  ORDER BY department_id
  LIMIT 1;

  IF v_dept_id IS NULL THEN
    INSERT INTO departments (name, code, description, is_it, is_active)
    VALUES (
      'DEPARTAMENTO DE SISTEMAS',
      'SIS',
      'Departamento de Sistemas de la Gobernación',
      TRUE,
      TRUE
    )
    ON CONFLICT (code) DO UPDATE
      SET is_it = TRUE,
          is_active = TRUE
    RETURNING department_id INTO v_dept_id;
  END IF;

  INSERT INTO areas (department_id, name, description, is_active)
  VALUES
    (v_dept_id, 'REDES', 'Área de Redes y Conectividad', TRUE),
    (v_dept_id, 'AUTOMATIZACIÓN', 'Área de Desarrollo y Automatización de Sistemas', TRUE),
    (v_dept_id, 'SOPORTE TÉCNICO', 'Área de Soporte Técnico y Atención al Usuario', TRUE),
    (v_dept_id, 'ELECTRÓNICA', 'Área de Electrónica y Mantenimiento de Equipos', TRUE),
    (v_dept_id, 'MANUALES Y PROCEDIMIENTOS', 'Área de Manuales, Normas y Procedimientos', TRUE),
    (v_dept_id, 'ADMINISTRACIÓN', 'Área de Administración y Gestión Interna', TRUE)
  ON CONFLICT (department_id, name) DO UPDATE
    SET is_active = TRUE,
        description = COALESCE(areas.description, EXCLUDED.description);
END $$;
