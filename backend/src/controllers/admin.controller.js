const pool = require('../db/pool');

// Normaliza texto: elimina acentos y convierte a mayúsculas
function normalizeText(str) {
  return str
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toUpperCase()
    .trim();
}

// Sistemas CRUD
async function getSystems(req, res, next) {
  try {
    const result = await pool.query(
      `SELECT s.*, COUNT(m.module_id)::int AS module_count,
              COUNT(m.module_id) FILTER (WHERE m.is_active)::int AS active_module_count
       FROM systems s
       LEFT JOIN modules m ON m.system_id = s.system_id
       GROUP BY s.system_id
       ORDER BY s.name`
    );
    res.json({ systems: result.rows });
  } catch (err) { next(err); }
}

async function createSystem(req, res, next) {
  try {
    const { name, description } = req.body;
    if (!name || !String(name).trim()) return res.status(400).json({ error: 'El nombre es obligatorio' });
    const result = await pool.query(
      'INSERT INTO systems (name, description) VALUES ($1, $2) RETURNING *',
      [normalizeText(String(name)), description ? normalizeText(String(description)) : null]
    );
    res.status(201).json({ system: result.rows[0] });
  } catch (err) {
    if (err.code === '23505') return res.status(409).json({ error: 'El sistema ya existe' });
    next(err);
  }
}

async function updateSystem(req, res, next) {
  try {
    const { name, description, isActive } = req.body;
    const hasDescription = Object.prototype.hasOwnProperty.call(req.body, 'description');
    const cleanDescription = hasDescription
      ? (description && String(description).trim() ? normalizeText(String(description)) : null)
      : null;
    const result = await pool.query(
      `UPDATE systems
       SET name = COALESCE($1, name),
           description = CASE WHEN $2::boolean THEN $3 ELSE description END,
           is_active = COALESCE($4, is_active)
       WHERE system_id = $5 RETURNING *`,
      [
        name && String(name).trim() ? normalizeText(String(name)) : null,
        hasDescription,
        cleanDescription,
        isActive ?? null,
        parseInt(req.params.id, 10),
      ]
    );
    if (result.rows.length === 0) return res.status(404).json({ error: 'Sistema no encontrado' });
    res.json({ system: result.rows[0] });
  } catch (err) {
    if (err.code === '23505') return res.status(409).json({ error: 'El sistema ya existe' });
    next(err);
  }
}

async function deleteSystem(req, res, next) {
  try {
    const id = parseInt(req.params.id, 10);
    const refs = await pool.query(
      `SELECT (SELECT COUNT(*)::int FROM modules WHERE system_id = $1) AS modules,
              (SELECT COUNT(*)::int FROM requests WHERE system_id = $1) AS requests`,
      [id]
    );
    const { modules, requests } = refs.rows[0];
    if (modules > 0 || requests > 0) {
      return res.status(409).json({
        error: 'No se puede eliminar el sistema porque tiene módulos o solicitudes asociadas. Desactívelo en su lugar.',
      });
    }
    const result = await pool.query('DELETE FROM systems WHERE system_id = $1 RETURNING system_id', [id]);
    if (result.rows.length === 0) return res.status(404).json({ error: 'Sistema no encontrado' });
    res.json({ message: 'Sistema eliminado' });
  } catch (err) { next(err); }
}

// Módulos CRUD
async function getModules(req, res, next) {
  try {
    const result = await pool.query(
      `SELECT m.*, s.name AS system_name
       FROM modules m LEFT JOIN systems s ON s.system_id = m.system_id
       ORDER BY m.name`
    );
    res.json({ modules: result.rows });
  } catch (err) { next(err); }
}

function parseSystemId(value) {
  if (value === undefined || value === null || value === '') return null;
  const n = parseInt(value, 10);
  return Number.isInteger(n) ? n : NaN;
}

async function createModule(req, res, next) {
  try {
    const { name, description, systemId, isSystems } = req.body;
    if (!name || !String(name).trim()) return res.status(400).json({ error: 'El nombre del módulo es obligatorio' });
    const sysId = parseSystemId(systemId);
    if (Number.isNaN(sysId)) return res.status(400).json({ error: 'Sistema inválido' });
    const inserted = await pool.query(
      'INSERT INTO modules (name, description, system_id, is_systems) VALUES ($1, $2, $3, $4) RETURNING module_id',
      [normalizeText(String(name)), description && String(description).trim() ? normalizeText(String(description)) : null, sysId, isSystems ?? true]
    );
    const result = await pool.query(
      `SELECT m.*, s.name AS system_name
       FROM modules m LEFT JOIN systems s ON s.system_id = m.system_id
       WHERE m.module_id = $1`,
      [inserted.rows[0].module_id]
    );
    res.status(201).json({ module: result.rows[0] });
  } catch (err) {
    if (err.code === '23505') return res.status(409).json({ error: 'El módulo ya existe' });
    if (err.code === '23503') return res.status(400).json({ error: 'Sistema inválido' });
    next(err);
  }
}

async function updateModule(req, res, next) {
  try {
    const { name, description, isActive, isSystems, systemId } = req.body;
    const hasDescription = Object.prototype.hasOwnProperty.call(req.body, 'description');
    const cleanDescription = hasDescription
      ? (description && String(description).trim() ? normalizeText(String(description)) : null)
      : null;
    const hasSystemId = Object.prototype.hasOwnProperty.call(req.body, 'systemId');
    const sysId = hasSystemId ? parseSystemId(systemId) : null;
    if (Number.isNaN(sysId)) return res.status(400).json({ error: 'Sistema inválido' });
    const updated = await pool.query(
      `UPDATE modules
       SET name = COALESCE($1, name),
           description = CASE WHEN $2::boolean THEN $3 ELSE description END,
           is_active = COALESCE($4, is_active),
           is_systems = COALESCE($5, is_systems),
           system_id = CASE WHEN $6::boolean THEN $7 ELSE system_id END
       WHERE module_id = $8 RETURNING module_id`,
      [
        name && String(name).trim() ? normalizeText(String(name)) : null,
        hasDescription,
        cleanDescription,
        isActive ?? null,
        isSystems ?? null,
        hasSystemId,
        sysId,
        parseInt(req.params.id, 10),
      ]
    );
    if (updated.rows.length === 0) return res.status(404).json({ error: 'Módulo no encontrado' });
    const result = await pool.query(
      `SELECT m.*, s.name AS system_name
       FROM modules m LEFT JOIN systems s ON s.system_id = m.system_id
       WHERE m.module_id = $1`,
      [updated.rows[0].module_id]
    );
    res.json({ module: result.rows[0] });
  } catch (err) {
    if (err.code === '23505') return res.status(409).json({ error: 'El módulo ya existe' });
    if (err.code === '23503') return res.status(400).json({ error: 'Sistema inválido' });
    next(err);
  }
}

async function deleteModule(req, res, next) {
  try {
    const result = await pool.query('DELETE FROM modules WHERE module_id = $1 RETURNING *',
      [parseInt(req.params.id, 10)]);
    if (result.rows.length === 0) return res.status(404).json({ error: 'Módulo no encontrado' });
    res.json({ message: 'Módulo eliminado' });
  } catch (err) {
    if (err.code === '23503') {
      return res.status(409).json({
        error: 'No se puede eliminar el módulo porque tiene solicitudes asociadas. Desactívelo en su lugar.',
      });
    }
    next(err);
  }
}

// Tipos de solicitud CRUD
async function getRequestTypes(req, res, next) {
  try {
    const result = await pool.query('SELECT * FROM request_types ORDER BY name');
    res.json({ requestTypes: result.rows });
  } catch (err) { next(err); }
}

async function createRequestType(req, res, next) {
  try {
    const { name, code, requiresScreenshot, requiresDocument } = req.body;
    const result = await pool.query(
      `INSERT INTO request_types (name, code, requires_screenshot, requires_document)
       VALUES ($1, $2, $3, $4) RETURNING *`,
      [normalizeText(name), normalizeText(code), requiresScreenshot ?? true, requiresDocument ?? true]
    );
    res.status(201).json({ requestType: result.rows[0] });
  } catch (err) {
    if (err.code === '23505') return res.status(409).json({ error: 'El tipo ya existe' });
    next(err);
  }
}

async function updateRequestType(req, res, next) {
  try {
    const { name, code, requiresScreenshot, requiresDocument } = req.body;
    const result = await pool.query(
      `UPDATE request_types SET name = COALESCE($1, name), code = COALESCE($2, code),
       requires_screenshot = COALESCE($3, requires_screenshot),
       requires_document = COALESCE($4, requires_document)
       WHERE request_type_id = $5 RETURNING *`,
      [name ? normalizeText(name) : null, code ? normalizeText(code) : null, requiresScreenshot, requiresDocument, parseInt(req.params.id, 10)]
    );
    if (result.rows.length === 0) return res.status(404).json({ error: 'Tipo no encontrado' });
    res.json({ requestType: result.rows[0] });
  } catch (err) { next(err); }
}

async function deleteRequestType(req, res, next) {
  try {
    const result = await pool.query('DELETE FROM request_types WHERE request_type_id = $1 RETURNING *',
      [parseInt(req.params.id, 10)]);
    if (result.rows.length === 0) return res.status(404).json({ error: 'Tipo no encontrado' });
    res.json({ message: 'Tipo eliminado' });
  } catch (err) { next(err); }
}

// Departamentos CRUD
async function getDepartments(req, res, next) {
  try {
    const result = await pool.query('SELECT * FROM departments ORDER BY name');
    res.json({ departments: result.rows });
  } catch (err) { next(err); }
}

async function createDepartment(req, res, next) {
  try {
    const { name, code, description, is_it } = req.body;
    const result = await pool.query(
      `INSERT INTO departments (name, code, description, is_it)
       VALUES ($1, $2, $3, $4) RETURNING *`,
      [normalizeText(name), normalizeText(code), description ? normalizeText(description) : null, is_it ?? false]
    );
    res.status(201).json({ department: result.rows[0] });
  } catch (err) {
    if (err.code === '23505') return res.status(409).json({ error: 'El departamento ya existe' });
    next(err);
  }
}

async function updateDepartment(req, res, next) {
  try {
    const { name, code, is_active, description, is_it } = req.body;
    const result = await pool.query(
      `UPDATE departments SET name = COALESCE($1, name), code = COALESCE($2, code),
       is_active = COALESCE($3, is_active), description = COALESCE($4, description),
       is_it = COALESCE($5, is_it)
       WHERE department_id = $6 RETURNING *`,
      [name ? normalizeText(name) : null, code ? normalizeText(code) : null, is_active ?? null, description ? normalizeText(description) : null, is_it ?? null, parseInt(req.params.id, 10)]
    );
    if (result.rows.length === 0) return res.status(404).json({ error: 'Departamento no encontrado' });
    res.json({ department: result.rows[0] });
  } catch (err) { next(err); }
}

async function deleteDepartment(req, res, next) {
  try {
    const result = await pool.query('DELETE FROM departments WHERE department_id = $1 RETURNING *',
      [parseInt(req.params.id, 10)]);
    if (result.rows.length === 0) return res.status(404).json({ error: 'Departamento no encontrado' });
    res.json({ message: 'Departamento eliminado' });
  } catch (err) { next(err); }
}

// Métricas
async function getMetrics(req, res, next) {
  try {
    const [totalResult, statusResult, deptResult, moduleResult, rejectionResult] = await Promise.all([
      pool.query('SELECT COUNT(*)::int as total FROM requests'),
      pool.query(`SELECT status, COUNT(*)::int as count FROM requests GROUP BY status ORDER BY status`),
      pool.query(`SELECT d.name, COUNT(r.request_id)::int as total,
                   SUM(CASE WHEN r.status = 'RECHAZADA' THEN 1 ELSE 0 END)::int as rejected
                   FROM departments d LEFT JOIN requests r ON r.department_id = d.department_id
                   GROUP BY d.department_id, d.name ORDER BY total DESC`),
      pool.query(`SELECT m.name, COUNT(r.request_id)::int as total
                   FROM modules m LEFT JOIN requests r ON r.module_id = m.module_id
                   GROUP BY m.module_id, m.name ORDER BY total DESC`),
      pool.query(`SELECT COUNT(*)::int as rejected_this_month FROM requests
                   WHERE status = 'RECHAZADA' AND created_at >= date_trunc('month', now())`),
    ]);

    res.json({
      metrics: {
        total: totalResult.rows[0].total,
        byStatus: statusResult.rows,
        byDepartment: deptResult.rows,
        byModule: moduleResult.rows,
        rejectedThisMonth: rejectionResult.rows[0].rejected_this_month,
      },
    });
  } catch (err) { next(err); }
}

module.exports = {
  getSystems, createSystem, updateSystem, deleteSystem,
  getModules, createModule, updateModule, deleteModule,
  getRequestTypes, createRequestType, updateRequestType, deleteRequestType,
  getDepartments, createDepartment, updateDepartment, deleteDepartment, getMetrics,
};
