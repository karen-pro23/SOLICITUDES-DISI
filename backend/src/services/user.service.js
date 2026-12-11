const bcrypt = require('bcryptjs');
const pool = require('../db/pool');

// Normaliza texto: elimina acentos y convierte a mayúsculas
function normalizeText(str) {
  return str
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toUpperCase()
    .trim();
}

async function findAll() {
  const result = await pool.query(
    `SELECT u.user_id, u.full_name, u.email, u.username, u.role, u.department_id,
            d.name as department_name, u.area_id, a.name as area_name,
            u.cedula, u.phone, u.position, u.start_date, u.photo_url,
            u.is_active, u.es_jefe, u.created_at
     FROM users u
     LEFT JOIN departments d ON d.department_id = u.department_id
     LEFT JOIN areas a ON a.area_id = u.area_id
     WHERE u.role != 'requester'
     ORDER BY u.created_at DESC`
  );
  return result.rows;
}

async function findById(userId) {
  const result = await pool.query(
    `SELECT u.user_id, u.full_name, u.email, u.username, u.role, u.department_id,
            d.name as department_name, u.area_id, a.name as area_name,
            u.cedula, u.phone, u.position, u.start_date, u.photo_url,
            u.is_active, u.es_jefe, u.created_at
     FROM users u
     LEFT JOIN departments d ON d.department_id = u.department_id
     LEFT JOIN areas a ON a.area_id = u.area_id
     WHERE u.user_id = $1`,
    [userId]
  );
  return result.rows[0] || null;
}

async function getByDepartment(departmentId) {
  const result = await pool.query(
    `SELECT u.user_id, u.full_name, u.email, u.role, u.department_id,
            d.name as department_name, u.is_active, u.es_jefe, u.created_at
     FROM users u
     LEFT JOIN departments d ON d.department_id = u.department_id
     WHERE u.department_id = $1 AND u.is_active = true
     ORDER BY u.full_name ASC`,
    [departmentId]
  );
  return result.rows;
}

async function getByArea(areaId) {
  const result = await pool.query(
    `SELECT u.user_id, u.full_name, u.email, u.role, u.department_id, u.area_id,
            d.name as department_name, a.name as area_name, u.is_active, u.es_jefe, u.created_at
     FROM users u
     LEFT JOIN departments d ON d.department_id = u.department_id
     LEFT JOIN areas a ON a.area_id = u.area_id
     WHERE u.area_id = $1 AND u.is_active = true
     ORDER BY u.full_name ASC`,
    [areaId]
  );
  return result.rows;
}

async function create(data) {
  const passwordHash = await bcrypt.hash(data.password, 10);
  const username = data.username || data.email.split('@')[0];
  const result = await pool.query(
    `INSERT INTO users (full_name, email, username, password_hash, role, department_id, area_id, cedula, es_jefe, phone, position, start_date)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)
     RETURNING user_id, full_name, email, username, role, department_id, area_id, cedula, es_jefe, phone, position, start_date, is_active, created_at`,
    [normalizeText(data.fullName), data.email.toLowerCase().trim(), username.toLowerCase(), passwordHash, data.role, 
     data.departmentId || null, data.areaId || null, data.cedula || null, data.es_jefe || false,
     data.phone || null, data.position || null, data.startDate || null]
  );
  return findById(result.rows[0].user_id);
}

async function update(userId, data) {
  const fields = [];
  const values = [];
  let idx = 1;

  if (data.fullName) { fields.push(`full_name = $${idx++}`); values.push(normalizeText(data.fullName)); }
  if (data.email) { fields.push(`email = $${idx++}`); values.push(data.email.toLowerCase().trim()); }
  if (data.username) { fields.push(`username = $${idx++}`); values.push(data.username.toLowerCase().trim()); }
  if (data.role) { fields.push(`role = $${idx++}`); values.push(data.role); }
  if (data.departmentId !== undefined) { fields.push(`department_id = $${idx++}`); values.push(data.departmentId || null); }
  if (data.areaId !== undefined) { fields.push(`area_id = $${idx++}`); values.push(data.areaId || null); }
  if (data.cedula !== undefined) { fields.push(`cedula = $${idx++}`); values.push(data.cedula || null); }
  if (data.phone !== undefined) { fields.push(`phone = $${idx++}`); values.push(data.phone || null); }
  if (data.position !== undefined) { fields.push(`position = $${idx++}`); values.push(data.position || null); }
  if (data.startDate !== undefined) { fields.push(`start_date = $${idx++}`); values.push(data.startDate || null); }
  if (data.es_jefe !== undefined) { fields.push(`es_jefe = $${idx++}`); values.push(data.es_jefe); }
  if (data.isActive !== undefined) { fields.push(`is_active = $${idx++}`); values.push(data.isActive); }
  if (data.password) {
    const hash = await bcrypt.hash(data.password, 10);
    fields.push(`password_hash = $${idx++}`);
    values.push(hash);
  }

  if (fields.length === 0) return findById(userId);

  values.push(userId);
  const result = await pool.query(
    `UPDATE users SET ${fields.join(', ')} WHERE user_id = $${idx}
     RETURNING user_id`,
    values
  );
  return result.rows[0] ? findById(userId) : null;
}

async function remove(userId) {
  await pool.query('DELETE FROM users WHERE user_id = $1', [userId]);
}

async function resetPassword(userId, newPassword) {
  const hash = await bcrypt.hash(newPassword, 10);
  await pool.query('UPDATE users SET password_hash = $1 WHERE user_id = $2', [hash, userId]);
  return true;
}

function normalizeCedulaKey(cedula) {
  if (!cedula) return '';
  return String(cedula)
    .trim()
    .toUpperCase()
    .replace(/^V-?/i, '')
    .replace(/[^A-Z0-9]/g, '');
}

async function searchRequesters(query) {
  if (!query || String(query).trim().length < 2) return [];

  const normTerm = normalizeText(String(query));
  const likePattern = `%${normTerm}%`;
  const prefixPattern = `${normTerm}%`;
  const digitsOnly = normTerm.replace(/[^0-9]/g, '');
  const digitsPattern = digitsOnly.length >= 2 ? `%${digitsOnly}%` : null;

  const [personaRes, usersRes] = await Promise.all([
    pool.query(
      `SELECT p.cedula, p.nombre, p.apellido,
              COALESCE(NULLIF(TRIM(p.email), ''), fu.email) as email,
              COALESCE(NULLIF(TRIM(p.telefono), ''), fu.phone) as telefono,
              COALESCE(g.name, NULLIF(TRIM(p.position), ''), NULLIF(TRIM(fu.position), '')) as position,
              fu.department_id,
              fu.department_name,
              fu.last_extension as extension
       FROM persona p
       LEFT JOIN cargos g ON g.cargo_id = p.cargo_id
       LEFT JOIN LATERAL (
         SELECT u.user_id, u.email, u.phone, u.position, u.department_id, d.name as department_name,
                (SELECT r.extension FROM requests r WHERE r.created_by = u.user_id AND NULLIF(TRIM(r.extension), '') IS NOT NULL ORDER BY r.created_at DESC LIMIT 1) as last_extension
         FROM users u
         LEFT JOIN departments d ON d.department_id = u.department_id
         WHERE REPLACE(REPLACE(TRIM(UPPER(COALESCE(u.cedula, ''))), 'V-', ''), 'V', '') = REPLACE(REPLACE(TRIM(UPPER(p.cedula)), 'V-', ''), 'V', '')
         ORDER BY (u.department_id IS NOT NULL) DESC, (NULLIF(TRIM(u.email), '') IS NOT NULL) DESC, u.user_id
         LIMIT 1
       ) fu ON true
       WHERE UPPER(p.cedula) ILIKE $1
          OR ($2::text IS NOT NULL AND REPLACE(REPLACE(TRIM(UPPER(p.cedula)), 'V-', ''), 'V', '') ILIKE $2)
          OR UPPER(p.nombre || ' ' || p.apellido) ILIKE $1
          OR UPPER(p.nombre) ILIKE $1
          OR UPPER(p.apellido) ILIKE $1
          OR UPPER(COALESCE(p.email, fu.email, '')) ILIKE $1
       ORDER BY
         CASE
           WHEN UPPER(p.cedula) = $3 THEN 0
           WHEN UPPER(p.nombre || ' ' || p.apellido) ILIKE $4 THEN 1
           WHEN UPPER(p.cedula) ILIKE $4 THEN 2
           ELSE 3
         END,
         p.nombre ASC, p.apellido ASC
       LIMIT 15`,
      [likePattern, digitsPattern, normTerm, prefixPattern]
    ),
    pool.query(
      `SELECT u.user_id, u.cedula, u.full_name, u.email, u.phone as telefono,
              u.position, u.department_id, d.name as department_name,
              (SELECT r.extension FROM requests r WHERE r.created_by = u.user_id AND NULLIF(TRIM(r.extension), '') IS NOT NULL ORDER BY r.created_at DESC LIMIT 1) as extension
       FROM users u
       LEFT JOIN departments d ON d.department_id = u.department_id
       WHERE u.is_active = true
         AND (
           UPPER(COALESCE(u.cedula, '')) ILIKE $1
           OR ($2::text IS NOT NULL AND REPLACE(REPLACE(TRIM(UPPER(COALESCE(u.cedula, ''))), 'V-', ''), 'V', '') ILIKE $2)
           OR UPPER(COALESCE(u.full_name, '')) ILIKE $1
           OR UPPER(COALESCE(u.email, '')) ILIKE $1
         )
       ORDER BY
         CASE
           WHEN UPPER(COALESCE(u.cedula, '')) = $3 THEN 0
           WHEN UPPER(COALESCE(u.full_name, '')) ILIKE $4 THEN 1
           WHEN UPPER(COALESCE(u.cedula, '')) ILIKE $4 THEN 2
           ELSE 3
         END,
         u.full_name ASC
       LIMIT 15`,
      [likePattern, digitsPattern, normTerm, prefixPattern]
    ),
  ]);

  const results = [];
  const seenKeys = new Set();

  for (const p of personaRes.rows) {
    const key = normalizeCedulaKey(p.cedula) || (p.email ? `email:${p.email.toLowerCase().trim()}` : `p:${p.nombre}:${p.apellido}`);
    if (seenKeys.has(key)) continue;
    seenKeys.add(key);
    results.push({
      cedula: p.cedula || '',
      nombre: p.nombre || '',
      apellido: p.apellido || '',
      full_name: `${p.nombre || ''} ${p.apellido || ''}`.trim(),
      email: p.email || '',
      telefono: p.telefono || '',
      position: p.position || '',
      department_id: p.department_id || null,
      department_name: p.department_name || '',
      extension: p.extension || '',
    });
  }

  for (const u of usersRes.rows) {
    const cedulaKey = normalizeCedulaKey(u.cedula);
    const emailKey = u.email ? `email:${u.email.toLowerCase().trim()}` : '';
    if ((cedulaKey && seenKeys.has(cedulaKey)) || (emailKey && seenKeys.has(emailKey))) continue;
    if (cedulaKey) seenKeys.add(cedulaKey);
    if (emailKey) seenKeys.add(emailKey);

    const nameParts = (u.full_name || '').trim().split(/\s+/);
    const nombre = nameParts[0] || '';
    const apellido = nameParts.slice(1).join(' ') || '';

    results.push({
      cedula: u.cedula || '',
      nombre,
      apellido,
      full_name: u.full_name || `${nombre} ${apellido}`.trim(),
      email: u.email || '',
      telefono: u.telefono || '',
      position: u.position || '',
      department_id: u.department_id || null,
      department_name: u.department_name || '',
      extension: u.extension || '',
    });
  }

  return results.slice(0, 15);
}

module.exports = { findAll, findById, getByDepartment, getByArea, create, update, remove, resetPassword, searchRequesters };
