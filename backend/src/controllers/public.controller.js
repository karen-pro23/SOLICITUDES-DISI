const pool = require('../db/pool');
const bcrypt = require('bcryptjs');
const requestService = require('../services/request.service');
const fileService = require('../services/file.service');
const clickupService = require('../services/clickup.service');

// Normaliza texto: elimina acentos y convierte a mayúsculas
function normalizeText(str) {
  return str
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '') // elimina acentos (áéíóú -> aeiou)
    .toUpperCase()
    .trim();
}

async function getModules(req, res, next) {
  try {
    const result = await pool.query('SELECT * FROM modules WHERE is_active = true ORDER BY name');
    res.json({ modules: result.rows });
  } catch (err) { next(err); }
}

async function getRequestTypes(req, res, next) {
  try {
    const result = await pool.query('SELECT * FROM request_types ORDER BY name');
    res.json({ requestTypes: result.rows });
  } catch (err) { next(err); }
}

async function getDepartments(req, res, next) {
  try {
    const result = await pool.query('SELECT * FROM departments WHERE is_active = true ORDER BY name');
    res.json({ departments: result.rows });
  } catch (err) { next(err); }
}

async function getCargos(req, res, next) {
  try {
    const result = await pool.query('SELECT * FROM cargos WHERE is_active = true ORDER BY name');
    res.json({ cargos: result.rows });
  } catch (err) { next(err); }
}

async function getPersona(req, res, next) {
  try {
    const { cedula } = req.params;
    if (!cedula) return res.status(400).json({ error: 'Cédula requerida' });

    const normCedula = normalizeText(cedula);

    // 1. Buscar en persona (con fallback hacia users si position en persona es null y trayendo departamento)
    // La fuente PRIMARIA del cargo es el catálogo (g.name), alcanzado por la FK
    // persona.cargo_id. Antes se leía persona.position, o sea el texto espejo:
    // renombrar una entrada de `cargos` dejaba el prefill apuntando a un nombre
    // viejo que ya no está en la lista del catálogo. Resolviendo por la FK, un
    // rename se propaga solo.
    // La cadena de fallback se mantiene igual abajo de g.name para que esta
    // migración no cambie ningún resultado observable:
    //   g.name        -> catalogado, manda (nuevo)
    //   p.position    -> texto espejo, para filas con cargo_id NULL
    //   users.position-> fallback legacy (ver nota de riesgos)
    // La clave `position` del JSON no se renombra: el frontend la lee y la
    // matchea por nombre contra las <option> del catálogo.
    //
    // DETERMINISMO. `persona.cedula` es PK pero `users.cedula` NO es único
    // (migración 011 le pone un índice simple), y el prefijo "V-" se
    // normaliza en SQL, así que '30609563' y 'V-30609563' pueden convivir en
    // `persona`. Sin ORDER BY, `rows[0` es arbitrario: dos consultas idénticas
    // con cédulas equivalentes pueden devolver personas distintas. Por eso el
    // ORDER BY + LIMIT 1 es obligatorio, no cosmético; el desempate final es
    // `p.cedula`, que sí es único y garantiza un orden estable.
    // La precedencia pone delante la fila más completa: primero la que tiene
    // cargo resuelto por FK, después la que tiene email.
    //
    // El fallback a `users` es UN solo LATERAL, no tres subqueries
    // independientes. Con LIMIT 1 en cada una, `position`, `department_id` y
    // `department_name` podían salir de tres filas DISTINTAS de `users` y
    // contradecirse entre sí. Ahora salen de la misma fila, con `u.user_id`
    // como desempate determinista.
    //
    // La normalización de cédula pone TRIM/UPPER ANTES de quitar el prefijo
    // 'V-', porque REPLACE es case-sensitive: con el orden inverso, 'v-30609563'
    // en minúsculas normalizaba a 'V-30609563' y no matcheaba nada. Así la
    // consulta es correcta por sí sola y no depende de que el llamador haya
    // pasado antes por normalizeText.
    const result = await pool.query(
      `SELECT p.cedula, p.nombre, p.apellido, p.email, p.telefono,
              COALESCE(
                g.name,
                NULLIF(TRIM(p.position), ''),
                NULLIF(TRIM(fu.position), '')
              ) as position,
              fu.department_id,
              fu.department_name
       FROM persona p
       LEFT JOIN cargos g ON g.cargo_id = p.cargo_id
       LEFT JOIN LATERAL (
             SELECT u.position, u.department_id, d.name as department_name
               FROM users u
               LEFT JOIN departments d ON d.department_id = u.department_id
              WHERE REPLACE(REPLACE(TRIM(UPPER(u.cedula)), 'V-', ''), 'V', '') = REPLACE(REPLACE(TRIM(UPPER($1)), 'V-', ''), 'V', '')
              ORDER BY (NULLIF(TRIM(u.position), '') IS NOT NULL) DESC,
                       (u.department_id IS NOT NULL) DESC,
                       u.user_id
              LIMIT 1
       ) fu ON true
        WHERE REPLACE(REPLACE(TRIM(UPPER(p.cedula)), 'V-', ''), 'V', '') = REPLACE(REPLACE(TRIM(UPPER($1)), 'V-', ''), 'V', '')
        ORDER BY (p.cargo_id IS NOT NULL) DESC,
                 (NULLIF(TRIM(p.email), '') IS NOT NULL) DESC,
                 p.cedula
        LIMIT 1`,
      [normCedula]
    );

    if (result.rows.length > 0) {
      return res.json({ persona: result.rows[0] });
    }

    // 2. Si no existe en persona, buscar si está registrado en users (personal institucional)
    const userResult = await pool.query(
      `SELECT u.cedula, u.full_name, u.email, u.phone as telefono, u.position, u.department_id,
              d.name as department_name
       FROM users u
       LEFT JOIN departments d ON d.department_id = u.department_id
       WHERE REPLACE(REPLACE(TRIM(UPPER(u.cedula)), 'V-', ''), 'V', '') = REPLACE(REPLACE(TRIM(UPPER($1)), 'V-', ''), 'V', '')
       ORDER BY u.user_id
       LIMIT 1`,
      [normCedula]
    );

    if (userResult.rows.length > 0) {
      const u = userResult.rows[0];
      const nameParts = (u.full_name || '').trim().split(/\s+/);
      const nombre = nameParts[0] || '';
      const apellido = nameParts.slice(1).join(' ') || '';
      return res.json({
        persona: {
          cedula: u.cedula,
          nombre,
          apellido,
          email: u.email,
          telefono: u.telefono,
          position: u.position,
          department_id: u.department_id,
          department_name: u.department_name,
        }
      });
    }

    res.json({ persona: null });
  } catch (err) { next(err); }
}

async function createOrGetPersona(req, res, next) {
  try {
    const { cedula, nombre, apellido, email, telefono } = req.body;

    if (!cedula || !nombre || !apellido) {
      return res.status(400).json({ error: 'Cédula, nombre y apellido son obligatorios' });
    }

    // Upsert: si existe la persona, actualiza datos; si no, la crea
    const result = await pool.query(
      `INSERT INTO persona (cedula, nombre, apellido, email, telefono)
       VALUES (UPPER($1), UPPER($2), UPPER($3), $4, $5)
       ON CONFLICT (cedula) DO UPDATE
         SET nombre = EXCLUDED.nombre, apellido = EXCLUDED.apellido,
             email = COALESCE(EXCLUDED.email, persona.email),
             telefono = COALESCE(EXCLUDED.telefono, persona.telefono),
             updated_at = now()
       RETURNING cedula, nombre, apellido, email, telefono`,
      [normalizeText(cedula), normalizeText(nombre), normalizeText(apellido),
       email ? email.toLowerCase().trim() : null,
       telefono ? normalizeText(telefono) : null]
    );

    res.status(201).json({ persona: result.rows[0] });
  } catch (err) { next(err); }
}

async function createRequest(req, res, next) {
  try {
    const {
      cedula,
      nombre,
      apellido,
      applicantEmail,
      departmentId,
      moduleId,
      requestTypeId,
      priority,
      processDescription,
      currentBehavior,
      expectedBehavior,
      extension,
      equipment,
    } = req.body;

    if (!cedula || !nombre || !apellido || !applicantEmail || !departmentId) {
      return res.status(400).json({ error: 'Cédula, nombre, apellido, email y departamento son obligatorios' });
    }

    const deptId = parseInt(departmentId, 10);
    const modId = moduleId ? parseInt(moduleId, 10) : null;
    const typeId = parseInt(requestTypeId, 10);
    const isServiceTech = typeId === 8;
    const cleanEquipment = typeof equipment === 'string' ? equipment.trim().slice(0, 200) : '';
    const cleanProcessDescription = typeof processDescription === 'string' ? processDescription.trim() : '';
    const cleanCurrentBehavior = typeof currentBehavior === 'string' ? currentBehavior.trim() : '';
    const cleanExpectedBehavior = typeof expectedBehavior === 'string' ? expectedBehavior.trim() : '';

    if (isServiceTech) {
      if (!cleanEquipment) {
        return res.status(400).json({ error: 'Debe indicar el equipo que necesita reparación' });
      }
      if (cleanProcessDescription.length < 10) {
        return res.status(400).json({ error: 'La descripción del problema debe tener al menos 10 caracteres' });
      }
    } else {
      if (!modId) {
        return res.status(400).json({ error: 'Debe seleccionar el módulo o sistema afectado' });
      }
      if (!cleanProcessDescription || !cleanCurrentBehavior || !cleanExpectedBehavior) {
        return res.status(400).json({ error: 'Todos los campos del contexto funcional son obligatorios' });
      }
    }

    // Buscar o crear persona por cédula (sin acentos, mayúsculas, con email)
    let personaResult = await pool.query(
      `INSERT INTO persona (cedula, nombre, apellido, email)
       VALUES (UPPER($1), UPPER($2), UPPER($3), $4)
       ON CONFLICT (cedula) DO UPDATE
         SET nombre = EXCLUDED.nombre, apellido = EXCLUDED.apellido,
             email = COALESCE(EXCLUDED.email, persona.email),
             updated_at = now()
       RETURNING cedula, nombre, apellido, email`,
      [normalizeText(cedula), normalizeText(nombre), normalizeText(apellido),
       applicantEmail.toLowerCase().trim()]
    );
    const persona = personaResult.rows[0];

    // Buscar o crear usuario solicitante por email
    let userResult = await pool.query('SELECT user_id FROM users WHERE LOWER(email) = LOWER($1)', [applicantEmail.trim()]);
    let userId;

    if (userResult.rows.length > 0) {
      userId = userResult.rows[0].user_id;
      // Actualizar cédula si el usuario no la tenía
      await pool.query('UPDATE users SET cedula = $1 WHERE user_id = $2 AND cedula IS NULL', [normalizeText(cedula), userId]);
    } else {
      const dummyPasswordHash = await bcrypt.hash('public_user_nopass_' + Date.now(), 8);
      const fullName = `${persona.nombre} ${persona.apellido}`;
      const newUser = await pool.query(
        `INSERT INTO users (full_name, email, password_hash, role, department_id, cedula)
         VALUES ($1, $2, $3, 'requester', $4, $5) RETURNING user_id`,
        [fullName, applicantEmail.trim(), dummyPasswordHash, deptId, normalizeText(cedula)]
      );
      userId = newUser.rows[0].user_id;
    }

    const rawPriority = (priority || '').toLowerCase().trim();
    const validPriority = ['baja', 'media', 'alta'].includes(rawPriority) ? rawPriority : 'media';

    const requestData = {
      moduleId: isServiceTech ? null : modId,
      requestTypeId: typeId,
      priority: validPriority,
      processDescription: normalizeText(cleanProcessDescription),
      currentBehavior: cleanCurrentBehavior ? normalizeText(cleanCurrentBehavior) : '',
      expectedBehavior: cleanExpectedBehavior ? normalizeText(cleanExpectedBehavior) : '',
      extension: extension || null,
      equipment: isServiceTech && cleanEquipment ? normalizeText(cleanEquipment) : null,
    };

    const request = await requestService.create(requestData, userId, deptId);

    // Procesar archivos adjuntos si vienen
    const attachments = [];
    if (req.files) {
      const filesArray = Array.isArray(req.files)
        ? req.files
        : [...(req.files.screenshots || []), ...(req.files.documents || [])];

      for (const file of filesArray) {
        const fileType = file.fieldname === 'screenshots' ? 'screenshot' : 'document';
        try {
          const attachment = await fileService.saveAttachment(request.request_id, file, fileType);
          attachments.push(attachment);
        } catch (err) {
          console.error('Error guardando adjunto:', err.message);
        }
      }
    }

    // Crear tarea en ClickUp (asíncrono, no bloquea)
    console.log(`[ClickUp] Intentando crear tarea para ${request.ticket_code}...`);
    clickupService.createTaskFromRequest(request, request.ticket_code)
      .then(task => {
        if (task) {
          console.log(`[ClickUp] Tarea creada: ${task.id} para ${request.ticket_code}`);
          pool.query(
            'UPDATE requests SET clickup_task_id = $1 WHERE request_id = $2',
            [task.id, request.request_id]
          ).catch(err => console.error('[ClickUp] Error guardando task_id:', err.message));
        } else {
          console.log(`[ClickUp] No se creó tarea para ${request.ticket_code} (token o listId vacío)`);
        }
      })
      .catch(err => console.error('[ClickUp] Error creando tarea:', err.message));

    res.status(201).json({ request, attachments });
  } catch (err) { next(err); }
}

async function searchRequests(req, res, next) {
  try {
    const { q } = req.query;
    if (!q || q.trim().length < 2) {
      return res.status(400).json({ error: 'El parámetro de búsqueda debe tener al menos 2 caracteres' });
    }

    const rawTerm = q.trim();
    const cleanDigits = rawTerm.replace(/\D/g, '');
    const numericId = parseInt(rawTerm, 10);
    const isValidNumericId = !isNaN(numericId) && /^\d+$/.test(rawTerm);

    const result = await pool.query(
      `SELECT r.request_id, r.ticket_code, r.status, r.priority,
              r.request_type_id, r.equipment,
              r.process_description, r.created_at,
              m.name AS module_name,
              rt.name AS request_type_name,
              d.name AS department_name,
              COALESCE(u.full_name, p.nombre || ' ' || p.apellido) AS created_by_name,
              COALESCE(u.cedula, p.cedula) AS created_by_cedula
       FROM requests r
       LEFT JOIN modules m ON m.module_id = r.module_id
       LEFT JOIN request_types rt ON rt.request_type_id = r.request_type_id
       LEFT JOIN departments d ON d.department_id = r.department_id
       LEFT JOIN users u ON u.user_id = r.created_by
       LEFT JOIN persona p ON p.cedula = u.cedula
       WHERE UPPER(u.cedula) = UPPER($1)
          OR UPPER(REGEXP_REPLACE(u.cedula, '[^a-zA-Z0-9]', '', 'g')) = UPPER($2)
          OR UPPER(p.cedula) = UPPER($1)
          OR UPPER(REGEXP_REPLACE(p.cedula, '[^a-zA-Z0-9]', '', 'g')) = UPPER($2)
          OR UPPER(r.ticket_code) = UPPER($1)
          OR UPPER(r.ticket_code) LIKE UPPER('%' || $1 || '%')
          OR ($3::BOOLEAN = true AND r.request_id = $4)
       ORDER BY r.created_at DESC
       LIMIT 50`,
      [rawTerm, cleanDigits, isValidNumericId, isValidNumericId ? numericId : null]
    );

    res.json({ requests: result.rows });
  } catch (err) { next(err); }
}

async function getRequestPublic(req, res, next) {
  try {
    const { id } = req.params;
    const result = await pool.query(
      `SELECT r.request_id, r.ticket_code, r.status, r.priority,
              r.request_type_id, r.equipment,
              r.process_description, r.current_behavior, r.expected_behavior,
              r.rejection_reason, r.resolution_notes,
              r.ai_priority, r.ai_category, r.ai_module_suggested, r.ai_summary,
              r.ai_generated_response,
              r.created_at, r.updated_at,
              m.name AS module_name,
              rt.name AS request_type_name,
              d.name AS department_name,
              COALESCE(u.full_name, p.nombre || ' ' || p.apellido) AS created_by_name,
              COALESCE(u.cedula, p.cedula) AS created_by_cedula
       FROM requests r
       LEFT JOIN modules m ON m.module_id = r.module_id
       LEFT JOIN request_types rt ON rt.request_type_id = r.request_type_id
       LEFT JOIN departments d ON d.department_id = r.department_id
       LEFT JOIN users u ON u.user_id = r.created_by
       LEFT JOIN persona p ON p.cedula = u.cedula
       WHERE r.request_id = $1`,
      [parseInt(id, 10)]
    );

    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'Solicitud no encontrada' });
    }

    // Obtener historial de estados
    const historyResult = await pool.query(
      `SELECT h.history_id, h.from_status, h.to_status, h.comment, h.created_at,
              u.full_name AS changed_by_name
       FROM request_status_history h
       JOIN users u ON u.user_id = h.changed_by
       WHERE h.request_id = $1
       ORDER BY h.created_at DESC`,
      [parseInt(id, 10)]
    );

    // Obtener comentarios públicos (no internos)
    const commentsResult = await pool.query(
      `SELECT c.comment_id, c.content, c.is_internal, c.created_at,
              u.full_name AS author_name, u.role AS author_role
       FROM request_comments c
       JOIN users u ON u.user_id = c.author_id
       WHERE c.request_id = $1 AND c.is_internal = false
       ORDER BY c.created_at DESC`,
      [parseInt(id, 10)]
    );

    // Obtener attachments de los comentarios
    const comments = commentsResult.rows;
    if (comments.length > 0) {
      const commentIds = comments.map(c => c.comment_id);
      let attachmentsResult;
      try {
        attachmentsResult = await pool.query(
          `SELECT * FROM request_attachments WHERE comment_id = ANY($1::bigint[]) ORDER BY uploaded_at`,
          [commentIds]
        );
      } catch (_) {
        attachmentsResult = { rows: [] };
      }

      const attachmentsByComment = {};
      for (const att of attachmentsResult.rows) {
        if (!attachmentsByComment[att.comment_id]) {
          attachmentsByComment[att.comment_id] = [];
        }
        attachmentsByComment[att.comment_id].push(att);
      }

      for (const comment of comments) {
        comment.attachments = attachmentsByComment[comment.comment_id] || [];
      }
    }

    res.json({
      request: result.rows[0],
      history: historyResult.rows,
      comments: comments,
    });
  } catch (err) { next(err); }
}

module.exports = {
  getModules,
  getRequestTypes,
  getDepartments,
  getCargos,
  getPersona,
  createOrGetPersona,
  createRequest,
  searchRequests,
  getRequestPublic,
};
