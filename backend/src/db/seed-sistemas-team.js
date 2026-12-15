const bcrypt = require('bcryptjs');
const pool = require('./pool');

const DEFAULT_TEMP_PASSWORD = process.env.TEAM_DEFAULT_PASSWORD || 'Sistemas2026*';

const TEAM_MEMBERS = [
  // AUTOMATIZACIÓN (5)
  { area: 'AUTOMATIZACIÓN', fullName: 'JESÚS PÉREZ', username: 'jesus.perez', email: 'jesus.perez@sistema.gov', role: 'developer', position: 'INGENIERO DE AUTOMATIZACIÓN' },
  { area: 'AUTOMATIZACIÓN', fullName: 'AARÓN ROJAS', username: 'aaron.rojas', email: 'aaron.rojas@sistema.gov', role: 'developer', position: 'INGENIERO DE AUTOMATIZACIÓN' },
  { area: 'AUTOMATIZACIÓN', fullName: 'ADRIÁN VERGEL', username: 'adrian.vergel', email: 'adrian.vergel@sistema.gov', role: 'developer', position: 'INGENIERO DE AUTOMATIZACIÓN' },
  { area: 'AUTOMATIZACIÓN', fullName: 'LUIS LANDKOER', username: 'luis.landkoer', email: 'luis.landkoer@sistema.gov', role: 'developer', position: 'DESARROLLADOR' },
  { area: 'AUTOMATIZACIÓN', fullName: 'MOISÉS BECERRA', username: 'moises.becerra', email: 'moises.becerra@sistema.gov', role: 'developer', position: 'INGENIERO DE AUTOMATIZACIÓN' },

  // REDES (2)
  { area: 'REDES', fullName: 'RICHARD RAMÍREZ', username: 'richard.ramirez', email: 'richard.ramirez@sistema.gov', role: 'tecnico', position: 'INGENIERO DE REDES' },
  { area: 'REDES', fullName: 'ORIANA DURÁN', username: 'oriana.duran', email: 'oriana.duran@sistema.gov', role: 'tecnico', position: 'ESPECIALISTA DE REDES' },

  // SOPORTE TÉCNICO (2)
  { area: 'SOPORTE TÉCNICO', fullName: 'JOSÉ LUIS', username: 'jose.luis', email: 'jose.luis@sistema.gov', role: 'tecnico', position: 'INGENIERO DE SOPORTE TÉCNICO' },
  { area: 'SOPORTE TÉCNICO', fullName: 'OMAR', username: 'omar', email: 'omar@sistema.gov', role: 'tecnico', position: 'INGENIERO DE SOPORTE TÉCNICO' },

  // ELECTRÓNICA (3)
  { area: 'ELECTRÓNICA', fullName: 'OCTAVIANO', username: 'octaviano', email: 'octaviano@sistema.gov', role: 'tecnico', position: 'TÉCNICO DE ELECTRÓNICA' },
  { area: 'ELECTRÓNICA', fullName: 'RICARDO', username: 'ricardo', email: 'ricardo@sistema.gov', role: 'tecnico', position: 'TÉCNICO DE ELECTRÓNICA' },
  { area: 'ELECTRÓNICA', fullName: 'CARLOS', username: 'carlos', email: 'carlos@sistema.gov', role: 'tecnico', position: 'TÉCNICO DE ELECTRÓNICA' },

  // MANUALES Y PROCEDIMIENTOS (5)
  { area: 'MANUALES Y PROCEDIMIENTOS', fullName: 'MARIANELA', username: 'marianela', email: 'marianela@sistema.gov', role: 'tecnico', position: 'ANALISTA DE MANUALES Y PROCEDIMIENTOS' },
  { area: 'MANUALES Y PROCEDIMIENTOS', fullName: 'LISBETH', username: 'lisbeth', email: 'lisbeth@sistema.gov', role: 'tecnico', position: 'ANALISTA DE MANUALES Y PROCEDIMIENTOS' },
  { area: 'MANUALES Y PROCEDIMIENTOS', fullName: 'MARÍA GABRIELA', username: 'maria.gabriela', email: 'maria.gabriela@sistema.gov', role: 'tecnico', position: 'ANALISTA DE MANUALES Y PROCEDIMIENTOS' },
  { area: 'MANUALES Y PROCEDIMIENTOS', fullName: 'RORAIMA', username: 'roraima', email: 'roraima@sistema.gov', role: 'tecnico', position: 'ANALISTA DE MANUALES Y PROCEDIMIENTOS' },
  { area: 'MANUALES Y PROCEDIMIENTOS', fullName: 'FERNANDO', username: 'fernando', email: 'fernando@sistema.gov', role: 'tecnico', position: 'ANALISTA DE MANUALES Y PROCEDIMIENTOS' },
];

async function seedSistemasTeam() {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    const deptRes = await client.query(
      'SELECT department_id, name FROM departments WHERE is_it = TRUE ORDER BY department_id LIMIT 1'
    );
    if (deptRes.rows.length === 0) {
      throw new Error('No IT department (is_it = TRUE) found. Run migrations first.');
    }
    const departmentId = deptRes.rows[0].department_id;

    const areasRes = await client.query(
      'SELECT area_id, name FROM areas WHERE department_id = $1 AND is_active = TRUE',
      [departmentId]
    );
    const areaMap = new Map(areasRes.rows.map((a) => [a.name.trim().toUpperCase(), a.area_id]));

    const passwordHash = await bcrypt.hash(DEFAULT_TEMP_PASSWORD, 10);
    let inserted = 0;
    let skipped = 0;

    for (const member of TEAM_MEMBERS) {
      const areaId = areaMap.get(member.area.toUpperCase());
      if (!areaId) {
        throw new Error(`Area not found under ${deptRes.rows[0].name}: ${member.area}`);
      }

      const existing = await client.query(
        'SELECT user_id FROM users WHERE LOWER(username) = LOWER($1) OR LOWER(email) = LOWER($2) LIMIT 1',
        [member.username, member.email]
      );
      if (existing.rows.length > 0) {
        skipped += 1;
        continue;
      }

      await client.query(
        `INSERT INTO users (full_name, username, email, password_hash, role, department_id, area_id, position, is_active)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, TRUE)`,
        [
          member.fullName,
          member.username,
          member.email,
          passwordHash,
          member.role,
          departmentId,
          areaId,
          member.position,
        ]
      );
      inserted += 1;
    }

    await client.query('COMMIT');
    console.log(`Sistemas team seed complete: ${inserted} inserted, ${skipped} already existed.`);
  } catch (err) {
    await client.query('ROLLBACK');
    console.error('Failed to seed Sistemas team:', err.message);
    process.exit(1);
  } finally {
    client.release();
    await pool.end();
  }
}

seedSistemasTeam();
