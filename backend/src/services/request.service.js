const pool = require('../db/pool');

// VALID_TRANSITIONS se eliminó para permitir cualquier cambio de estado

const VALID_PRIORITIES = ['baja', 'media', 'alta'];
const INTERNAL_INTAKE_ROLES = [
  'super_admin',
  'admin',
  'director',
  'sub_director',
  'jefe_area',
  'jefe_st',
];

function normalizeOptionalPositiveInt(raw) {
  if (raw === undefined || raw === null) {
    return { provided: false, value: null, invalid: false };
  }
  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (!trimmed || trimmed.toLowerCase() === 'null' || trimmed.toLowerCase() === 'undefined') {
      return { provided: false, value: null, invalid: false };
    }
    if (!/^\d+$/.test(trimmed)) {
      return { provided: true, value: null, invalid: true };
    }
    const parsed = Number(trimmed);
    if (!Number.isSafeInteger(parsed) || parsed <= 0) {
      return { provided: true, value: null, invalid: true };
    }
    return { provided: true, value: parsed, invalid: false };
  }
  if (typeof raw === 'number') {
    if (!Number.isSafeInteger(raw) || raw <= 0) {
      return { provided: true, value: null, invalid: true };
    }
    return { provided: true, value: raw, invalid: false };
  }
  return { provided: true, value: null, invalid: true };
}

function deriveInternalInitialStatus(assignedTo) {
  const hasAssignee = Number.isSafeInteger(assignedTo) && assignedTo > 0;
  return {
    status: hasAssignee ? 'ASIGNADA' : 'PENDIENTE',
    shouldSetServiceStartTime: hasAssignee,
  };
}

function isSupportAreaName(areaName) {
  if (!areaName || typeof areaName !== 'string') return false;
  const normalized = areaName
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toUpperCase()
    .trim();
  return (
    normalized.includes('SOPORTE') ||
    normalized.includes('SERVICIO TECNICO') ||
    /\bST\b/.test(normalized)
  );
}

async function resolveInternalRequestTypeId(client, { requestTypeId, moduleId, areaName }) {
  if (requestTypeId) {
    const explicit = await client.query(
      'SELECT request_type_id FROM request_types WHERE request_type_id = $1',
      [requestTypeId]
    );
    if (explicit.rows.length === 0) {
      throw Object.assign(new Error('Tipo de solicitud no encontrado'), { status: 404 });
    }
    return Number(explicit.rows[0].request_type_id);
  }

  const preferServiceTicket = !moduleId && isSupportAreaName(areaName);
  const primaryId = preferServiceTicket ? 8 : 2;
  const secondaryId = preferServiceTicket ? 2 : 8;

  const fallback = await client.query(
    `SELECT request_type_id
     FROM request_types
     ORDER BY
       CASE
         WHEN request_type_id = $1 THEN 1
         WHEN request_type_id = $2 THEN 2
         ELSE 3
       END,
       request_type_id ASC
     LIMIT 1`,
    [primaryId, secondaryId]
  );

  if (fallback.rows.length === 0) {
    throw Object.assign(new Error('No existen tipos de solicitud configurados en el sistema'), { status: 500 });
  }

  return Number(fallback.rows[0].request_type_id);
}

// Devuelve el área del actor para el rol jefe_area. El token ya incluye areaId;
// los tokens antiguos pueden no traerla, así que en ese caso la consultamos en
// la BD (una sola consulta barata) sin modificar la forma del token.
async function getActorAreaId(userId, userRole, userAreaId = null) {
  if (userRole !== 'jefe_area') return userAreaId || null;
  if (userAreaId) return userAreaId;
  const result = await pool.query('SELECT area_id FROM users WHERE user_id = $1', [userId]);
  return result.rows[0] && result.rows[0].area_id ? result.rows[0].area_id : null;
}

async function findAll(filters, userId, userRole, userDeptId, isBoss, isDeptBoss = false, userAreaId = null) {
  let baseSql = `FROM requests r
                 LEFT JOIN users creator ON creator.user_id = r.created_by
                 LEFT JOIN users assignee ON assignee.user_id = r.assigned_to
                 LEFT JOIN modules m ON m.module_id = r.module_id
                 LEFT JOIN systems s ON s.system_id = COALESCE(r.system_id, m.system_id)
                 LEFT JOIN request_types rt ON rt.request_type_id = r.request_type_id
                 LEFT JOIN departments d ON d.department_id = r.department_id
                 LEFT JOIN departments creator_d ON creator_d.department_id = creator.department_id
                 LEFT JOIN departments assigned_d ON assigned_d.department_id = r.assigned_department_id
                 LEFT JOIN areas a ON a.area_id = r.area_id`;
  const conditions = [];
  const values = [];
  let idx = 1;

  // Lógica de Control de Acceso por Rol
  switch (userRole) {
    case 'super_admin':
    case 'admin':
    case 'director':
    case 'sub_director':
      // Ven TODO — sin filtros
      break;

    case 'recepcion':
      // Su bandeja es SOLO la cola de filtrar: las que esperan decidir
      // (derivar a un área o rechazar). No ve el listado general.
      // Para responder en mostrador: consulta puntual por id (findById) o
      // búsqueda por cédula/código en /buscar.
      conditions.push(`r.status = 'PENDIENTE'`);
      break;

    case 'jefe_st':
      // Jefe de servicio técnico ve solicitudes tipo Servicio Técnico (type_id = 8) o las que él mismo cargó
      conditions.push(`(r.request_type_id = 8 OR r.created_by = $${idx})`);
      values.push(userId);
      idx++;
      break;

    case 'jefe_area': {
      // Ve las solicitudes de SU área, las que él creó y las asignadas a él
      const actorAreaId = await getActorAreaId(userId, userRole, userAreaId);
      if (actorAreaId) {
        conditions.push(`(r.area_id = $${idx} OR r.created_by = $${idx + 1} OR r.assigned_to = $${idx + 1})`);
        values.push(actorAreaId, userId);
        idx += 2;
      } else {
        conditions.push(`(r.created_by = $${idx} OR r.assigned_to = $${idx})`);
        values.push(userId);
        idx += 1;
      }
      break;
    }

    case 'developer':
    case 'tecnico':
      // Ven las asignadas a ellos o las que crearon
      conditions.push(`(r.assigned_to = $${idx} OR r.created_by = $${idx})`);
      values.push(userId);
      idx++;
      break;

    case 'requester':
      // Solo ven sus propias solicitudes
      conditions.push(`r.created_by = $${idx}`);
      values.push(userId);
      idx++;
      break;

    default:
      // Sin rol conocido, no ve nada
      conditions.push(`1 = 0`);
      break;
  }

  // En recepción el estado ya está fijado arriba a PENDIENTE: aplicar además
  // el filtro del usuario generaría `status = X AND status = 'PENDIENTE'` (lista
  // vacía) o, peor, abriría otra cola con un ?status= armado a mano.
  if (filters.status && userRole !== 'recepcion') {
    const statuses = filters.status.split(',').map(s => s.trim()).filter(Boolean);
    if (statuses.length === 1) {
      conditions.push(`r.status = $${idx++}`);
      values.push(filters.status.trim());
    } else if (statuses.length > 1) {
      const placeholders = statuses.map(() => `$${idx++}`).join(', ');
      conditions.push(`r.status IN (${placeholders})`);
      values.push(...statuses);
    }
  }
  if (filters.moduleId) {
    conditions.push(`r.module_id = $${idx++}`);
    values.push(parseInt(filters.moduleId, 10));
  }
  if (filters.priority) {
    conditions.push(`r.priority = $${idx++}`);
    values.push(filters.priority);
  }
  if (filters.createdBy) {
    conditions.push(`r.created_by = $${idx++}`);
    values.push(parseInt(filters.createdBy, 10));
  }
  if (filters.search) {
    conditions.push(`(
      r.ticket_code ILIKE $${idx} OR 
      CAST(r.request_id AS TEXT) ILIKE $${idx} OR 
      creator.cedula ILIKE $${idx} OR 
      creator.full_name ILIKE $${idx} OR 
      r.process_description ILIKE $${idx} OR 
      r.equipment ILIKE $${idx}
    )`);
    values.push(`%${filters.search}%`);
    idx++;
  }
  if (filters.unassigned === 'true' || filters.unassigned === '1') {
    // Solicitudes derivadas pero aún no asignadas a un empleado
    conditions.push(`r.assigned_to IS NULL`);
  }

  const whereClause = conditions.length > 0 ? ' WHERE ' + conditions.join(' AND ') : '';

  // Contar total de registros filtrados
  const countResult = await pool.query(`SELECT COUNT(*) ${baseSql} ${whereClause}`, values);
  const totalItems = parseInt(countResult.rows[0].count, 10);

  const page = Math.max(parseInt(filters.page, 10) || 1, 1);
  const limit = Math.min(parseInt(filters.limit, 10) || 10, 100);
  const totalPages = Math.ceil(totalItems / limit) || 1;

  let querySql = `SELECT r.*, 
             creator.full_name as created_by_name,
             creator.cedula as created_by_cedula,
             assignee.full_name as assigned_to_name,
             COALESCE(m.name, s.name) as module_name,
             s.name as system_name,
             m.is_systems,
             rt.name as request_type_name,
             COALESCE(d.name, creator_d.name, 'SIN DEPARTAMENTO') as department_name,
             assigned_d.name as assigned_department_name,
             a.name as area_name
             ${baseSql} ${whereClause}`;

  const queryValues = [...values];
  let qIdx = values.length + 1;

  if (filters.cursor) {
    querySql += (whereClause ? ' AND ' : ' WHERE ') + `r.created_at < $${qIdx++}`;
    queryValues.push(filters.cursor);
  }

  let orderByClause = ` ORDER BY
    CASE r.priority
      WHEN 'alta' THEN 3
      WHEN 'media' THEN 2
      WHEN 'baja' THEN 1
      ELSE 0
    END DESC,
    r.created_at DESC`;

  if (!filters.cursor && filters.sort) {
    const validSortColumns = {
      'ticket_code': 'r.ticket_code',
      'created_by_name': 'creator.full_name',
      'module_name': 'm.name',
      'status': `CASE r.status
                   WHEN 'PENDIENTE' THEN 1
                   WHEN 'ASIGNADA' THEN 2
                   WHEN 'EN_PROCESO' THEN 3
                   WHEN 'EN_PRUEBAS' THEN 4
                   WHEN 'COMPLETADA' THEN 5
                   WHEN 'RECHAZADA' THEN 6
                   ELSE 0
                 END`,
      'priority': `CASE r.priority
                     WHEN 'alta' THEN 3
                     WHEN 'media' THEN 2
                     WHEN 'baja' THEN 1
                     ELSE 0
                   END`,
      'assigned_to_name': 'assignee.full_name',
      'created_at': 'r.created_at'
    };

    if (validSortColumns[filters.sort]) {
      const order = filters.order && filters.order.toUpperCase() === 'ASC' ? 'ASC' : 'DESC';
      orderByClause = ` ORDER BY ${validSortColumns[filters.sort]} ${order} NULLS LAST, r.request_id ASC`;
    }
  }

  querySql += orderByClause;

  if (!filters.cursor) {
    querySql += ` LIMIT $${qIdx++} OFFSET $${qIdx++}`;
    queryValues.push(limit, (page - 1) * limit);
  } else {
    querySql += ` LIMIT $${qIdx++}`;
    queryValues.push(limit + 1);
  }

  const result = await pool.query(querySql, queryValues);
  let rows = result.rows;
  let hasMore = false;

  if (filters.cursor) {
    rows = result.rows.slice(0, limit);
    hasMore = result.rows.length > limit;
  } else {
    hasMore = page < totalPages;
  }

  return {
    requests: rows,
    pagination: {
      page,
      limit,
      totalItems,
      totalPages,
      hasPrevPage: page > 1,
      hasNextPage: page < totalPages,
      hasMore,
      nextCursor: hasMore && rows.length > 0 ? rows[rows.length - 1].created_at : null,
    },
  };
}

async function findById(requestId, userRole, userDeptId, isBoss, userId, isDeptBoss = false, userAreaId = null) {
  let sql = `SELECT r.*,
             creator.full_name as created_by_name,
             creator.cedula as created_by_cedula,
             assignee.full_name as assigned_to_name,
             COALESCE(m.name, s.name) as module_name,
             s.name as system_name,
             m.is_systems,
             rt.name as request_type_name,
             COALESCE(d.name, creator_d.name, 'SIN DEPARTAMENTO') as department_name,
             assigned_d.name as assigned_department_name,
             a.name as area_name
             FROM requests r
             LEFT JOIN users creator ON creator.user_id = r.created_by
             LEFT JOIN users assignee ON assignee.user_id = r.assigned_to
             LEFT JOIN modules m ON m.module_id = r.module_id
             LEFT JOIN systems s ON s.system_id = COALESCE(r.system_id, m.system_id)
             LEFT JOIN request_types rt ON rt.request_type_id = r.request_type_id
             LEFT JOIN departments d ON d.department_id = r.department_id
             LEFT JOIN departments creator_d ON creator_d.department_id = creator.department_id
             LEFT JOIN departments assigned_d ON assigned_d.department_id = r.assigned_department_id
             LEFT JOIN areas a ON a.area_id = r.area_id
             WHERE r.request_id = $1`;
  const values = [requestId];
  let idx = 2;

  // Control de acceso por rol
  switch (userRole) {
    case 'super_admin':
    case 'admin':
    case 'director':
    case 'sub_director':
      // Ven todo — sin filtros adicionales
      break;

    case 'recepcion':
      // SIN restricción acá a propósito: la consulta puntual por id es la
      // habilidad de "¿en qué estado está esta solicitud?" para responder en
      // mostrador (y para que el refetch posterior a su propio rechazo/derivación
      // no devuelva 404). Lo restringido es el LISTADO, no la consulta de una.
      break;

    case 'jefe_area': {
      // Ve las solicitudes de SU área, las que él creó y las asignadas a él
      const actorAreaId = await getActorAreaId(userId, userRole, userAreaId);
      if (actorAreaId) {
        sql += ` AND (r.area_id = $${idx} OR r.created_by = $${idx + 1} OR r.assigned_to = $${idx + 1})`;
        values.push(actorAreaId, userId);
        idx += 2;
      } else {
        sql += ` AND (r.created_by = $${idx} OR r.assigned_to = $${idx})`;
        values.push(userId);
        idx += 1;
      }
      break;
    }

    case 'developer':
    case 'tecnico':
      sql += ` AND (r.assigned_to = $${idx} OR r.created_by = $${idx})`;
      values.push(userId);
      idx++;
      break;

    case 'jefe_st':
      // Jefe de servicio técnico: ve solicitudes tipo ST (type_id = 8) o las creadas por él mismo
      sql += ` AND (r.request_type_id = 8 OR r.created_by = $${idx})`;
      values.push(userId);
      idx++;
      break;

    case 'requester':
      sql += ` AND r.created_by = $${idx}`;
      values.push(userId);
      idx++;
      break;

    default:
      sql += ` AND 1 = 0`;
      break;
  }

  const result = await pool.query(sql, values);
  return result.rows[0] || null;
}

// Resolves the system for a request. When a module is given without a system the
// system is derived from the module; when both are given the module must belong
// to the system (400 otherwise). Returns { moduleId, systemId } (nullable).
async function resolveSystemForModule(db, { moduleId, systemId }) {
  const cleanModuleId = Number.isSafeInteger(moduleId) && moduleId > 0 ? moduleId : null;
  const cleanSystemId = Number.isSafeInteger(systemId) && systemId > 0 ? systemId : null;
  let resolvedSystemId = cleanSystemId;

  if (cleanSystemId) {
    const sys = await db.query(
      'SELECT system_id FROM systems WHERE system_id = $1 AND is_active = true',
      [cleanSystemId]
    );
    if (sys.rows.length === 0) {
      throw Object.assign(new Error('Sistema no encontrado o inactivo'), { status: 404 });
    }
  }

  if (cleanModuleId) {
    const mod = await db.query(
      'SELECT module_id, system_id FROM modules WHERE module_id = $1 AND is_active = true',
      [cleanModuleId]
    );
    if (mod.rows.length === 0) {
      throw Object.assign(new Error('Módulo no encontrado o inactivo'), { status: 404 });
    }
    const moduleSystemId = mod.rows[0].system_id ? Number(mod.rows[0].system_id) : null;
    if (cleanSystemId && moduleSystemId !== cleanSystemId) {
      throw Object.assign(new Error('El módulo seleccionado no pertenece al sistema indicado'), { status: 400 });
    }
    if (!cleanSystemId) resolvedSystemId = moduleSystemId;
  }

  return { moduleId: cleanModuleId, systemId: resolvedSystemId };
}

async function create(data, userId, userDeptId) {
  const { requestTypeId, priority, processDescription, currentBehavior, expectedBehavior, extension, equipment } = data;
  const cleanPriority = ['baja', 'media', 'alta'].includes((priority || '').toLowerCase().trim())
    ? priority.toLowerCase().trim()
    : 'media';
  const cleanEquipment = typeof equipment === 'string' && equipment.trim()
    ? equipment.trim().slice(0, 200)
    : null;

  const resolved = await resolveSystemForModule(pool, {
    moduleId: data.moduleId,
    systemId: data.systemId,
  });

  const result = await pool.query(
    `INSERT INTO requests (created_by, department_id, module_id, system_id, request_type_id, priority,
      process_description, current_behavior, expected_behavior, extension, equipment)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
     RETURNING *`,
    [userId, userDeptId, resolved.moduleId, resolved.systemId, requestTypeId, cleanPriority,
     processDescription, currentBehavior ?? '', expectedBehavior ?? '', extension || null, cleanEquipment]
  );

  return result.rows[0];
}

async function createInternal(data, user, db = pool) {
  if (!user || !INTERNAL_INTAKE_ROLES.includes(user.role)) {
    throw Object.assign(new Error('No tienes permiso para registrar solicitudes internas'), { status: 403 });
  }

  const areaParsed = normalizeOptionalPositiveInt(data.areaId);
  if (!areaParsed.provided || areaParsed.invalid) {
    throw Object.assign(new Error('El área destino es obligatoria y debe ser un identificador válido'), { status: 400 });
  }

  const processDescription = typeof data.processDescription === 'string'
    ? data.processDescription.trim()
    : '';
  if (!processDescription) {
    throw Object.assign(new Error('Los detalles de la solicitud son obligatorios'), { status: 400 });
  }

  const moduleParsed = normalizeOptionalPositiveInt(data.moduleId);
  if (moduleParsed.invalid) {
    throw Object.assign(new Error('El módulo seleccionado no es válido'), { status: 400 });
  }

  const systemParsed = normalizeOptionalPositiveInt(data.systemId);
  if (systemParsed.invalid) {
    throw Object.assign(new Error('El sistema seleccionado no es válido'), { status: 400 });
  }

  const assigneeRaw = data.assignedTo !== undefined ? data.assignedTo : data.assigneeId;
  const assigneeParsed = normalizeOptionalPositiveInt(assigneeRaw);
  if (assigneeParsed.invalid) {
    throw Object.assign(new Error('El usuario asignado no es válido'), { status: 400 });
  }

  const requestTypeParsed = normalizeOptionalPositiveInt(data.requestTypeId);
  if (requestTypeParsed.invalid) {
    throw Object.assign(new Error('El tipo de solicitud no es válido'), { status: 400 });
  }

  const rawPriority = typeof data.priority === 'string' ? data.priority.trim().toLowerCase() : '';
  let cleanPriority = 'media';
  if (rawPriority) {
    if (!VALID_PRIORITIES.includes(rawPriority)) {
      throw Object.assign(new Error('Prioridad inválida. Valores permitidos: baja, media o alta'), { status: 400 });
    }
    cleanPriority = rawPriority;
  }

  const rawNote = typeof data.requesterNote === 'string' && data.requesterNote.trim()
    ? data.requesterNote
    : (typeof data.observation === 'string' ? data.observation : '');
  const cleanNote = rawNote.trim();
  const currentBehavior = cleanNote
    ? `SOLICITADO POR / OBSERVACIÓN: ${cleanNote}`
    : 'CARGA INTERNA DIRECTA';
  const expectedBehavior = 'ATENCIÓN INTERNA DEL ÁREA ASIGNADA';
  const cleanExtension = typeof data.extension === 'string' && data.extension.trim()
    ? data.extension.trim()
    : null;

  const { status: initialStatus, shouldSetServiceStartTime } = deriveInternalInitialStatus(assigneeParsed.value);

  const client = await db.connect();
  try {
    await client.query('BEGIN');
    await client.query(`SELECT set_config('app.current_user_id', $1, true)`, [String(user.userId)]);

    const areaResult = await client.query(
      `SELECT area_id, name, department_id
       FROM areas
       WHERE area_id = $1 AND is_active = true`,
      [areaParsed.value]
    );
    if (areaResult.rows.length === 0) {
      throw Object.assign(new Error('Área no encontrada o inactiva'), { status: 404 });
    }
    const area = areaResult.rows[0];

    const resolvedSystem = await resolveSystemForModule(client, {
      moduleId: moduleParsed.value,
      systemId: systemParsed.value,
    });

    if (assigneeParsed.value) {
      const userResult = await client.query(
        `SELECT user_id
         FROM users
         WHERE user_id = $1 AND is_active = true AND role != 'requester'`,
        [assigneeParsed.value]
      );
      if (userResult.rows.length === 0) {
        throw Object.assign(new Error('Usuario asignado no encontrado o no elegible'), { status: 404 });
      }
    }

    const resolvedRequestTypeId = await resolveInternalRequestTypeId(client, {
      requestTypeId: requestTypeParsed.value,
      moduleId: moduleParsed.value,
      areaName: area.name,
    });

    const departmentId = user.departmentId || area.department_id || null;
    const assignedDepartmentId = area.department_id || null;

    const insertResult = await client.query(
      `INSERT INTO requests (
         created_by, department_id, assigned_department_id, area_id,
         module_id, request_type_id, priority,
         process_description, current_behavior, expected_behavior,
         assigned_to, status, service_start_time, extension, system_id       )
       VALUES (
         $1, $2, $3, $4,
         $5, $6, $7,
         $8, $9, $10,
         $11, $12, CASE WHEN $13::boolean THEN now() ELSE NULL END, $14, $15
       )
       RETURNING *`,
      [
        user.userId,
        departmentId,
        assignedDepartmentId,
        area.area_id,
        moduleParsed.value,
        resolvedRequestTypeId,
        cleanPriority,
        processDescription,
        currentBehavior,
        expectedBehavior,
        assigneeParsed.value,
        initialStatus,
        shouldSetServiceStartTime,
        cleanExtension,
        resolvedSystem.systemId,
      ]
    );

    const createdRequest = insertResult.rows[0];

    await client.query(
      `INSERT INTO request_status_history (request_id, from_status, to_status, changed_by, comment)
       VALUES ($1, NULL, $2, $3, $4)`,
      [
        createdRequest.request_id,
        initialStatus,
        user.userId,
        assigneeParsed.value
          ? 'CARGA INTERNA CON ASIGNACIÓN DIRECTA'
          : 'CARGA INTERNA DIRECTA',
      ]
    );

    await client.query('COMMIT');
    return createdRequest;
  } catch (err) {
    try { await client.query('ROLLBACK'); } catch (_) { /* ya terminada */ }
    throw err;
  } finally {
    client.release();
  }
}

async function getIntakeOptions(db = pool) {
  const [areasRes, modulesRes, usersRes, systemsRes] = await Promise.all([
    db.query(
      `SELECT a.area_id, a.name, a.description, a.department_id,
              d.name as department_name
       FROM areas a
       JOIN departments d ON d.department_id = a.department_id
       WHERE a.is_active = TRUE AND d.is_it = TRUE
       ORDER BY a.name ASC`
    ),
    db.query(
      `SELECT m.module_id, m.name, m.is_systems, m.system_id
       FROM modules m
       WHERE m.is_active = true
       ORDER BY m.name ASC`
    ),
    db.query(
      `SELECT u.user_id, u.full_name, u.username, u.role, u.position,
              u.department_id, d.name as department_name,
              u.area_id, a.name as area_name
       FROM users u
       LEFT JOIN departments d ON d.department_id = u.department_id
       LEFT JOIN areas a ON a.area_id = u.area_id
       WHERE u.is_active = true AND u.role != 'requester'
       ORDER BY u.full_name ASC`
    ),
    db.query(
      `SELECT s.system_id, s.name
       FROM systems s
       WHERE s.is_active = true
       ORDER BY s.name ASC`
    ),
  ]);

  const modules = modulesRes.rows;
  const systems = systemsRes.rows.map((s) => ({
    ...s,
    modules: modules.filter((m) => m.system_id !== null && m.system_id !== undefined
      && String(m.system_id) === String(s.system_id)),
  }));

  return {
    areas: areasRes.rows,
    modules,
    systems,
    users: usersRes.rows,
  };
}

async function updateStatus(requestId, newStatus, rejectionReason, userId, userRole, userDeptId, isBoss, isDeptBoss = false, assetConsecutive = null, observation = null) {
  // Defense in depth: además del gate de visibilidad (findById), validamos aquí
  // qué roles pueden cambiar estado y a qué estados.
  if (userRole === 'requester') {
    throw Object.assign(new Error('No tienes permiso para cambiar el estado de solicitudes'), { status: 403 });
  }

  // recepcion: solo puede rechazar (PENDIENTE → RECHAZADA) desde el mostrador.
  // La derivación a áreas se hace vía assign, no vía updateStatus.
  if (userRole === 'recepcion' && newStatus !== 'RECHAZADA') {
    throw Object.assign(
      new Error('Recepción solo puede rechazar solicitudes. Para derivar, usá la asignación a área.'),
      { status: 403 }
    );
  }

  // Verificar que la solicitud existe y es accesible
  const request = await findById(requestId, userRole, userDeptId, isBoss, userId, isDeptBoss);
  if (!request) {
    throw Object.assign(new Error('Solicitud no encontrada'), { status: 404 });
  }

  // Transiciones libres: se permite cualquier cambio de estado (ya no se valida en backend)

  // RECHAZADA requiere motivo
  if (newStatus === 'RECHAZADA' && !rejectionReason) {
    throw Object.assign(
      new Error('El motivo de rechazo es obligatorio'),
      { status: 400 }
    );
  }

  // Si la solicitud es de soporte técnico y va a pasar de PENDIENTE a otro estado, exigir número de bien
  const isSupport =
    Number(request.request_type_id) === 8 ||
    Number(request.area_id) === 1 ||
    request.request_type_code === 'ST' ||
    (request.request_type_name && request.request_type_name.toUpperCase().includes('SERVICIO TÉCNICO'));

  const cleanAsset = assetConsecutive ? String(assetConsecutive).trim().toUpperCase() : null;

  // Al completar una solicitud de soporte técnico, exigir número de bien
  if (isSupport && newStatus === 'COMPLETADA') {
    if (!cleanAsset && !request.asset_consecutive) {
      throw Object.assign(
        new Error('El número de bien es obligatorio para completar solicitudes de soporte técnico'),
        { status: 400 }
      );
    }
  }

  // COMPLETADA requiere observación obligatoria
  const cleanObs = observation ? String(observation).trim() : null;
  if (newStatus === 'COMPLETADA') {
    const existingObs = (request.close_observations && request.close_observations.trim()) || (request.resolution_notes && request.resolution_notes.trim());
    if (!cleanObs && !existingObs) {
      throw Object.assign(
        new Error('La observación es obligatoria al completar la tarea o solicitud'),
        { status: 400 }
      );
    }
  }

  // COMPLETADA marca completed_at y service_close_time
  const completedAt = newStatus === 'COMPLETADA' ? new Date() : null;
  const closeTime = newStatus === 'COMPLETADA' ? new Date() : null;

  // Registrar el cambio en el historial vía trigger de BD:
  // el trigger lee el actor real de la variable de sesión app.current_user_id,
  // seteada dentro de esta transacción (set_config con is_local=true la
  // descarta automáticamente al hacer COMMIT/ROLLBACK).
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query(`SELECT set_config('app.current_user_id', $1, true)`, [userId]);

    // Optimistic locking con version_number
    const result = await client.query(
      `UPDATE requests SET status = $1, rejection_reason = $2, completed_at = $3,
              service_close_time = COALESCE($6, service_close_time),
              close_observations = COALESCE($7, close_observations),
              resolution_notes = COALESCE($7, resolution_notes),
              asset_consecutive = COALESCE($8, asset_consecutive),
              version_number = version_number + 1
       WHERE request_id = $4 AND version_number = $5
       RETURNING *`,
      [newStatus, rejectionReason || null, completedAt, requestId, request.version_number, closeTime, cleanObs, cleanAsset]
    );

    if (result.rows.length === 0) {
      await client.query('ROLLBACK');
      throw Object.assign(new Error('Conflicto de concurrencia. Intentá de nuevo.'), { status: 409 });
    }

    await client.query('COMMIT');
    return result.rows[0];
  } catch (err) {
    try { await client.query('ROLLBACK'); } catch (_) { /* ya terminada */ }
    throw err;
  } finally {
    client.release();
  }
}

async function updatePriority(requestId, priority, userRole, userDeptId, isBoss, userId, isDeptBoss = false) {
  // Solo roles de flujo/gestión pueden repriorizar. requester no.
  if (userRole === 'requester') {
    throw Object.assign(new Error('No tienes permiso para cambiar la prioridad'), { status: 403 });
  }

  // Verificar que la solicitud existe y es accesible
  const request = await findById(requestId, userRole, userDeptId, isBoss, userId, isDeptBoss);
  if (!request) {
    throw Object.assign(new Error('Solicitud no encontrada'), { status: 404 });
  }

  // Validar prioridad (se almacena en minúsculas: baja/media/alta)
  if (!VALID_PRIORITIES.includes(priority)) {
    throw Object.assign(new Error('Prioridad inválida'), { status: 400 });
  }

  // Optimistic locking con version_number
  const result = await pool.query(
    `UPDATE requests SET priority = $1, version_number = version_number + 1
     WHERE request_id = $2 AND version_number = $3
     RETURNING *`,
    [priority, requestId, request.version_number]
  );

  if (result.rows.length === 0) {
    throw Object.assign(new Error('Conflicto de concurrencia'), { status: 409 });
  }

  return result.rows[0];
}

async function assign(requestId, assigneeId, assignedDepartmentId, userRole, userDeptId, isBoss, userId, isDeptBoss = false, areaId = null, userAreaId = null, assetConsecutive = null) {
  // Defensa en profundidad: además del gate de rol en la ruta, validamos aquí
  // qué puede hacer cada rol sobre la solicitud.
  const actorAreaId = userRole === 'jefe_area'
    ? await getActorAreaId(userId, userRole, userAreaId)
    : null;
  if (userRole === 'jefe_area' && !actorAreaId) {
    throw Object.assign(new Error('No tienes un área asignada para asignar solicitudes'), { status: 403 });
  }

  const request = await findById(requestId, userRole, userDeptId, isBoss, userId, isDeptBoss, actorAreaId || userAreaId);
  if (!request) {
    // Para jefe_area distinguimos "existe pero pertenece a otra área" (403)
    // de "no existe" (404)
    if (actorAreaId) {
      const rawResult = await pool.query('SELECT area_id FROM requests WHERE request_id = $1', [requestId]);
      if (rawResult.rows.length > 0 && rawResult.rows[0].area_id) {
        throw Object.assign(new Error('La solicitud pertenece a otra área'), { status: 403 });
      }
    }
    throw Object.assign(new Error('Solicitud no encontrada'), { status: 404 });
  }

  if (userRole === 'recepcion') {
    // Recepción solo filtra: deriva la solicitud a un área, no la asigna a un empleado
    if (assigneeId) {
      throw Object.assign(
        new Error('El rol de recepción solo puede derivar la solicitud a un área; no puede asignarla a un empleado'),
        { status: 400 }
      );
    }
    if (!areaId) {
      throw Object.assign(
        new Error('Debe indicar el área a la que se deriva la solicitud'),
        { status: 400 }
      );
    }
    if (request.status !== 'PENDIENTE') {
      throw Object.assign(
        new Error('La solicitud solo puede derivarse a un área si está en estado PENDIENTE'),
        { status: 400 }
      );
    }
  } else if (userRole === 'jefe_area') {
    // El jefe de área solo asigna empleados de SU área
    if (areaId && Number(areaId) !== Number(actorAreaId)) {
      throw Object.assign(
        new Error('No puedes derivar la solicitud a otra área que no sea la tuya'),
        { status: 400 }
      );
    }
    if (request.area_id && Number(request.area_id) !== Number(actorAreaId)) {
      throw Object.assign(
        new Error('La solicitud pertenece a otra área'),
        { status: 403 }
      );
    }
    if (!assigneeId) {
      throw Object.assign(
        new Error('Debe indicar el empleado que tomará la solicitud'),
        { status: 400 }
      );
    }
    const employeeResult = await pool.query(
      `SELECT user_id, area_id, is_active FROM users WHERE user_id = $1`,
      [assigneeId]
    );
    if (employeeResult.rows.length === 0) {
      throw Object.assign(new Error('Empleado no encontrado'), { status: 404 });
    }
    const employee = employeeResult.rows[0];
    if (!employee.is_active) {
      throw Object.assign(new Error('El empleado seleccionado no está activo'), { status: 400 });
    }
    if (!employee.area_id || Number(employee.area_id) !== Number(actorAreaId)) {
      throw Object.assign(new Error('El empleado seleccionado no pertenece a tu área'), { status: 400 });
    }
    // La solicitud queda (o se mantiene) en el área del jefe; si no viene el
    // departamento en el payload, conservamos el que ya tenía
    areaId = actorAreaId;
    if (!assignedDepartmentId && request.assigned_department_id) {
      assignedDepartmentId = request.assigned_department_id;
    }
  }

  // Verificar que el asignado existe
  if (assigneeId) {
    const userResult = await pool.query(
      `SELECT user_id FROM users WHERE user_id = $1 AND is_active = true`,
      [assigneeId]
    );
    if (userResult.rows.length === 0) {
      throw Object.assign(new Error('Empleado no encontrado'), { status: 404 });
    }
  }

  // Verificar que el área existe si se proporciona
  if (areaId) {
    const areaResult = await pool.query(
      `SELECT area_id FROM areas WHERE area_id = $1 AND is_active = true`,
      [areaId]
    );
    if (areaResult.rows.length === 0) {
      throw Object.assign(new Error('Área no encontrada'), { status: 404 });
    }
  }

  const isSupport =
    Number(request.request_type_id) === 8 ||
    Number(request.area_id) === 1 ||
    Number(areaId) === 1 ||
    request.request_type_code === 'ST' ||
    (request.request_type_name && request.request_type_name.toUpperCase().includes('SERVICIO TÉCNICO'));

  const cleanAsset = assetConsecutive ? String(assetConsecutive).trim().toUpperCase() : null;

  // Update
  const client = await pool.connect();
  let result;
  try {
    await client.query('BEGIN');
    await client.query(`SELECT set_config('app.current_user_id', $1, true)`, [userId]);
    
    result = await client.query(
      `UPDATE requests SET 
        assigned_to = $1, 
        assigned_department_id = $2, 
        area_id = $3, 
        status = CASE WHEN status = 'PENDIENTE' THEN 'ASIGNADA' ELSE status END,
        service_start_time = CASE WHEN status = 'PENDIENTE' THEN now() ELSE service_start_time END,
        asset_consecutive = COALESCE($6, asset_consecutive),
        version_number = version_number + 1 
       WHERE request_id = $4 AND version_number = $5 
       RETURNING *`,
      [assigneeId || null, assignedDepartmentId || null, areaId || null, requestId, request.version_number, cleanAsset]
    );

    if (result.rows.length === 0) {
      await client.query('ROLLBACK');
      throw Object.assign(new Error('Conflicto de concurrencia. Intentá de nuevo.'), { status: 409 });
    }

    await client.query('COMMIT');
  } catch (err) {
    try { await client.query('ROLLBACK'); } catch (_) {}
    throw err;
  } finally {
    client.release();
  }

  return result.rows[0];
}

async function getAttachments(requestId) {
  const result = await pool.query(
    `SELECT * FROM request_attachments WHERE request_id = $1 ORDER BY uploaded_at`,
    [requestId]
  );
  return result.rows;
}

async function getHistory(requestId) {
  const result = await pool.query(
    `SELECT h.*, u.full_name as changed_by_name
     FROM request_status_history h
     JOIN users u ON u.user_id = h.changed_by
     WHERE h.request_id = $1
     ORDER BY h.created_at DESC`,
    [requestId]
  );
  return result.rows;
}

async function remove(requestId, userRole, userDeptId, isBoss, userId, isDeptBoss = false) {
  // Solo roles de gestión pueden eliminar solicitudes permanentemente.
  // recepcion/jefe_area/tecnico/etc. gestionan el flujo pero no borran historia.
  const DELETE_ROLES = ['super_admin', 'admin', 'director', 'sub_director'];
  if (!DELETE_ROLES.includes(userRole)) {
    throw Object.assign(new Error('No tienes permiso para eliminar solicitudes'), { status: 403 });
  }

  const request = await findById(requestId, userRole, userDeptId, isBoss, userId, isDeptBoss);
  if (!request) {
    throw Object.assign(new Error('Solicitud no encontrada'), { status: 404 });
  }

  const result = await pool.query('DELETE FROM requests WHERE request_id = $1 RETURNING *', [requestId]);
  return result.rows[0];
}

module.exports = {
  INTERNAL_INTAKE_ROLES,
  normalizeOptionalPositiveInt,
  deriveInternalInitialStatus,
  isSupportAreaName,
  resolveInternalRequestTypeId,
  resolveSystemForModule,
  findAll,
  findById,
  create,
  createInternal,
  getIntakeOptions,
  updateStatus,
  updatePriority,
  assign,
  getAttachments,
  getHistory,
  remove,
};

