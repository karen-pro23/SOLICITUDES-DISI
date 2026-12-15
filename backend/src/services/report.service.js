const pool = require('../db/pool');
const config = require('../config/env');
const { calculateReportDateRange, parseDateParts } = require('../utils/reportDateRange.util');

const EXECUTIVE_ROLES = ['super_admin', 'admin', 'director', 'sub_director'];
const REPORTING_ROLES = ['super_admin', 'admin', 'director', 'sub_director', 'jefe_area', 'jefe_st'];
const ST_REQUEST_TYPE_ID = 8;
const NO_SYSTEM_LABEL = 'SIN SISTEMA (OTRAS ÁREAS / ST)';
const NO_AREA_LABEL = 'SIN ÁREA ASIGNADA';
const UNASSIGNED_LABEL = 'SIN ASIGNAR';
const SPANISH_WEEKDAY_SHORT = ['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom'];
const DAY_BUCKET_SLOTS = [
  { key: '00-04', label: '00–04', rangeLabel: '00:00–04:00' },
  { key: '04-08', label: '04–08', rangeLabel: '04:00–08:00' },
  { key: '08-12', label: '08–12', rangeLabel: '08:00–12:00' },
  { key: '12-16', label: '12–16', rangeLabel: '12:00–16:00' },
  { key: '16-20', label: '16–20', rangeLabel: '16:00–20:00' },
  { key: '20-24', label: '20–24', rangeLabel: '20:00–24:00' },
];

const PERIOD_ACTIVITY_PREDICATE = `(
  (r.created_at >= $1::timestamptz AND r.created_at < $2::timestamptz)
  OR (r.status = 'COMPLETADA' AND COALESCE(r.completed_at, r.service_close_time, r.updated_at) >= $1::timestamptz AND COALESCE(r.completed_at, r.service_close_time, r.updated_at) < $2::timestamptz)
  OR (r.status IN ('PENDIENTE', 'ASIGNADA', 'EN_PROCESO', 'EN_PRUEBAS') AND r.created_at < $2::timestamptz)
  OR (r.status = 'RECHAZADA' AND r.updated_at >= $1::timestamptz AND r.updated_at < $2::timestamptz)
)`;

const METRIC_SELECT_COLUMNS = `
  COUNT(*) FILTER (
    WHERE r.created_at >= $1::timestamptz AND r.created_at < $2::timestamptz
  )::int AS received,
  COUNT(*) FILTER (
    WHERE r.status = 'COMPLETADA'
      AND COALESCE(r.completed_at, r.service_close_time, r.updated_at) >= $1::timestamptz
      AND COALESCE(r.completed_at, r.service_close_time, r.updated_at) < $2::timestamptz
  )::int AS completed,
  COUNT(*) FILTER (
    WHERE r.status IN ('PENDIENTE', 'ASIGNADA', 'EN_PROCESO', 'EN_PRUEBAS')
      AND r.created_at < $2::timestamptz
  )::int AS pending,
  COUNT(*) FILTER (
    WHERE r.status = 'RECHAZADA'
      AND r.updated_at >= $1::timestamptz AND r.updated_at < $2::timestamptz
  )::int AS rejected
`;

function createHttpError(status, message) {
  const err = new Error(message);
  err.status = status;
  return err;
}

function pad2(num) {
  return String(num).padStart(2, '0');
}

function addCalendarDays({ year, month, day }, deltaDays) {
  const dt = new Date(Date.UTC(year, month - 1, day + deltaDays));
  return {
    year: dt.getUTCFullYear(),
    month: dt.getUTCMonth() + 1,
    day: dt.getUTCDate(),
  };
}

function buildTimelineBuckets(range) {
  const refParts = parseDateParts(range.referenceDate);

  if (range.period === 'day') {
    const dayMonth = `${pad2(refParts.day)}/${pad2(refParts.month)}`;
    return DAY_BUCKET_SLOTS.map((slot) => ({
      key: slot.key,
      label: slot.label,
      fullLabel: `${dayMonth} ${slot.rangeLabel}`,
      received: 0,
      completed: 0,
    }));
  }

  if (range.period === 'week') {
    const dow = new Date(Date.UTC(refParts.year, refParts.month - 1, refParts.day)).getUTCDay();
    const daysFromMonday = (dow + 6) % 7;
    const monday = addCalendarDays(refParts, -daysFromMonday);
    const buckets = [];

    for (let i = 0; i < 7; i += 1) {
      const current = addCalendarDays(monday, i);
      const weekdayLabel = SPANISH_WEEKDAY_SHORT[i];
      buckets.push({
        key: `${current.year}-${pad2(current.month)}-${pad2(current.day)}`,
        label: weekdayLabel,
        fullLabel: `${weekdayLabel} ${pad2(current.day)}/${pad2(current.month)}`,
        received: 0,
        completed: 0,
      });
    }
    return buckets;
  }

  const daysInMonth = new Date(Date.UTC(refParts.year, refParts.month, 0)).getUTCDate();
  const monthStr = pad2(refParts.month);
  const buckets = [];

  for (let day = 1; day <= daysInMonth; day += 1) {
    const dayStr = pad2(day);
    buckets.push({
      key: `${refParts.year}-${monthStr}-${dayStr}`,
      label: dayStr,
      fullLabel: `${dayStr}/${monthStr}`,
      received: 0,
      completed: 0,
    });
  }
  return buckets;
}

function buildTimelineBucketSql(tsExpr, period) {
  if (period === 'day') {
    return `(
      LPAD((FLOOR(EXTRACT(HOUR FROM (${tsExpr} AT TIME ZONE $3)) / 4)::int * 4)::text, 2, '0')
      || '-' ||
      LPAD(((FLOOR(EXTRACT(HOUR FROM (${tsExpr} AT TIME ZONE $3)) / 4)::int + 1) * 4)::text, 2, '0')
    )`;
  }
  return `TO_CHAR((${tsExpr} AT TIME ZONE $3), 'YYYY-MM-DD')`;
}

function parseOptionalPositiveInt(value, fieldName) {
  if (value === undefined || value === null || value === '') {
    return null;
  }
  const str = String(value).trim();
  if (!/^\d+$/.test(str)) {
    throw createHttpError(400, `El parámetro ${fieldName} debe ser un número entero positivo`);
  }
  const num = Number(str);
  if (!Number.isSafeInteger(num) || num <= 0) {
    throw createHttpError(400, `El parámetro ${fieldName} debe ser un número entero positivo`);
  }
  return num;
}

function parseRequiredPositiveInt(value, fieldName) {
  const parsed = parseOptionalPositiveInt(value, fieldName);
  if (parsed === null) {
    throw createHttpError(400, `El parámetro ${fieldName} es obligatorio y debe ser un número entero positivo`);
  }
  return parsed;
}

function computeResolutionRate(received, completed) {
  const rec = Number(received) || 0;
  const comp = Number(completed) || 0;
  if (rec > 0) {
    return Math.round((comp / rec) * 100);
  }
  return comp > 0 ? 100 : 0;
}

/**
 * Enforces RBAC strictly on the server side from req.user.
 */
function resolveScope(user, { areaId, moduleId, systemId } = {}) {
  if (!user || !REPORTING_ROLES.includes(user.role)) {
    throw createHttpError(403, 'No tiene permisos para acceder a los reportes ejecutivos');
  }

  const parsedModuleId = parseOptionalPositiveInt(moduleId, 'moduleId');
  const parsedSystemId = parseOptionalPositiveInt(systemId, 'systemId');

  if (EXECUTIVE_ROLES.includes(user.role)) {
    const parsedAreaId = parseOptionalPositiveInt(areaId, 'areaId');
    return {
      scopeRole: user.role,
      areaId: parsedAreaId,
      moduleId: parsedModuleId,
      systemId: parsedSystemId,
      requestTypeId: null,
      lockedArea: false,
      lockedServiceTicket: false,
    };
  }

  if (user.role === 'jefe_area') {
    const userAreaId = Number(user.areaId);
    if (!Number.isSafeInteger(userAreaId) || userAreaId <= 0) {
      throw createHttpError(403, 'Su usuario de Jefatura de Área no tiene un área asignada');
    }
    // Always enforce user's own areaId; ignore any client-supplied areaId
    return {
      scopeRole: user.role,
      areaId: userAreaId,
      moduleId: parsedModuleId,
      systemId: parsedSystemId,
      requestTypeId: null,
      lockedArea: true,
      lockedServiceTicket: false,
    };
  }

  if (user.role === 'jefe_st') {
    const parsedAreaId = parseOptionalPositiveInt(areaId, 'areaId');
    return {
      scopeRole: user.role,
      areaId: parsedAreaId,
      moduleId: parsedModuleId,
      systemId: parsedSystemId,
      requestTypeId: ST_REQUEST_TYPE_ID,
      lockedArea: false,
      lockedServiceTicket: true,
    };
  }

  throw createHttpError(403, 'No tiene permisos para acceder a los reportes ejecutivos');
}

function buildRequestScopeClause(scope, params, alias = 'r') {
  const clauses = [];

  if (scope.areaId !== null && scope.areaId !== undefined) {
    params.push(scope.areaId);
    clauses.push(`${alias}.area_id = $${params.length}`);
  }
  if (scope.moduleId !== null && scope.moduleId !== undefined) {
    params.push(scope.moduleId);
    clauses.push(`${alias}.module_id = $${params.length}`);
  }
  if (scope.systemId !== null && scope.systemId !== undefined) {
    params.push(scope.systemId);
    clauses.push(
      `COALESCE(${alias}.system_id, (SELECT sm.system_id FROM modules sm WHERE sm.module_id = ${alias}.module_id)) = $${params.length}`
    );
  }
  if (scope.requestTypeId !== null && scope.requestTypeId !== undefined) {
    params.push(scope.requestTypeId);
    clauses.push(`${alias}.request_type_id = $${params.length}`);
  }
  if (scope.assignedTo !== null && scope.assignedTo !== undefined) {
    params.push(scope.assignedTo);
    clauses.push(`${alias}.assigned_to = $${params.length}`);
  }

  return clauses.length > 0 ? `AND ${clauses.join(' AND ')}` : '';
}

function mapKpisAndPending(row = {}) {
  const received = Number(row.received) || 0;
  const completed = Number(row.completed) || 0;
  const pending = Number(row.pending) || 0;
  const rejected = Number(row.rejected) || 0;

  return {
    kpis: {
      received,
      completed,
      pending,
      rejected,
      resolutionRate: computeResolutionRate(received, completed),
    },
    pendingByStatus: {
      PENDIENTE: Number(row.pending_pendiente) || 0,
      ASIGNADA: Number(row.pending_asignada) || 0,
      EN_PROCESO: Number(row.pending_en_proceso) || 0,
      EN_PRUEBAS: Number(row.pending_en_pruebas) || 0,
    },
  };
}

function mapSystemRows(rows = []) {
  return rows.map((row) => ({
    systemId: row.system_id !== null && row.system_id !== undefined ? Number(row.system_id) : null,
    name: row.system_id !== null && row.system_id !== undefined
      ? (row.name || `SISTEMA #${row.system_id}`)
      : NO_SYSTEM_LABEL,
    received: Number(row.received) || 0,
    completed: Number(row.completed) || 0,
    pending: Number(row.pending) || 0,
    rejected: Number(row.rejected) || 0,
  }));
}

function mapAreaRows(rows = []) {
  return rows.map((row) => ({
    areaId: row.area_id !== null && row.area_id !== undefined ? Number(row.area_id) : null,
    name: row.area_id !== null && row.area_id !== undefined
      ? (row.name || `ÁREA #${row.area_id}`)
      : NO_AREA_LABEL,
    received: Number(row.received) || 0,
    completed: Number(row.completed) || 0,
    pending: Number(row.pending) || 0,
    rejected: Number(row.rejected) || 0,
  }));
}

function mapPersonRows(rows = []) {
  return rows.map((row) => ({
    userId: row.user_id !== null && row.user_id !== undefined ? Number(row.user_id) : null,
    fullName: row.user_id !== null && row.user_id !== undefined
      ? row.full_name
      : UNASSIGNED_LABEL,
    username: row.username || null,
    role: row.role || null,
    position: row.position || null,
    areaId: row.area_id !== null && row.area_id !== undefined ? Number(row.area_id) : null,
    areaName: row.area_name || null,
    received: Number(row.received) || 0,
    completed: Number(row.completed) || 0,
    pending: Number(row.pending) || 0,
    rejected: Number(row.rejected) || 0,
  }));
}

async function queryKpis(db, range, scope) {
  const params = [range.startIso, range.endIso];
  const scopeClause = buildRequestScopeClause(scope, params, 'r');

  const sql = `
    SELECT
      ${METRIC_SELECT_COLUMNS},
      COUNT(*) FILTER (WHERE r.status = 'PENDIENTE' AND r.created_at < $2::timestamptz)::int AS pending_pendiente,
      COUNT(*) FILTER (WHERE r.status = 'ASIGNADA' AND r.created_at < $2::timestamptz)::int AS pending_asignada,
      COUNT(*) FILTER (WHERE r.status = 'EN_PROCESO' AND r.created_at < $2::timestamptz)::int AS pending_en_proceso,
      COUNT(*) FILTER (WHERE r.status = 'EN_PRUEBAS' AND r.created_at < $2::timestamptz)::int AS pending_en_pruebas
    FROM requests r
    WHERE ${PERIOD_ACTIVITY_PREDICATE}
    ${scopeClause}
  `;

  const result = await db.query(sql, params);
  return mapKpisAndPending(result.rows[0] || {});
}

async function queryBySystem(db, range, scope) {
  const params = [range.startIso, range.endIso];
  const scopeClause = buildRequestScopeClause(scope, params, 'r');

  const sql = `
    SELECT
      COALESCE(r.system_id, m.system_id) AS system_id,
      s.name,
      ${METRIC_SELECT_COLUMNS}
    FROM requests r
    LEFT JOIN modules m ON m.module_id = r.module_id
    LEFT JOIN systems s ON s.system_id = COALESCE(r.system_id, m.system_id)
    WHERE ${PERIOD_ACTIVITY_PREDICATE}
    ${scopeClause}
    GROUP BY COALESCE(r.system_id, m.system_id), s.name
    ORDER BY
      (COALESCE(r.system_id, m.system_id) IS NULL) ASC,
      (
        COUNT(*) FILTER (WHERE r.created_at >= $1::timestamptz AND r.created_at < $2::timestamptz)
        + COUNT(*) FILTER (WHERE r.status = 'COMPLETADA' AND COALESCE(r.completed_at, r.service_close_time, r.updated_at) >= $1::timestamptz AND COALESCE(r.completed_at, r.service_close_time, r.updated_at) < $2::timestamptz)
        + COUNT(*) FILTER (WHERE r.status IN ('PENDIENTE', 'ASIGNADA', 'EN_PROCESO', 'EN_PRUEBAS') AND r.created_at < $2::timestamptz)
        + COUNT(*) FILTER (WHERE r.status = 'RECHAZADA' AND r.updated_at >= $1::timestamptz AND r.updated_at < $2::timestamptz)
      ) DESC,
      COALESCE(s.name, '') ASC
  `;

  const result = await db.query(sql, params);
  return mapSystemRows(result.rows).filter(
    (item) => item.received + item.completed + item.pending + item.rejected > 0
  );
}

async function queryByArea(db, range, scope) {
  const params = [range.startIso, range.endIso];
  const scopeClause = buildRequestScopeClause(scope, params, 'r');

  const sql = `
    SELECT
      r.area_id,
      a.name,
      ${METRIC_SELECT_COLUMNS}
    FROM requests r
    LEFT JOIN areas a ON a.area_id = r.area_id
    WHERE ${PERIOD_ACTIVITY_PREDICATE}
    ${scopeClause}
    GROUP BY r.area_id, a.name
    ORDER BY
      (r.area_id IS NULL) ASC,
      (
        COUNT(*) FILTER (WHERE r.created_at >= $1::timestamptz AND r.created_at < $2::timestamptz)
        + COUNT(*) FILTER (WHERE r.status = 'COMPLETADA' AND COALESCE(r.completed_at, r.service_close_time, r.updated_at) >= $1::timestamptz AND COALESCE(r.completed_at, r.service_close_time, r.updated_at) < $2::timestamptz)
        + COUNT(*) FILTER (WHERE r.status IN ('PENDIENTE', 'ASIGNADA', 'EN_PROCESO', 'EN_PRUEBAS') AND r.created_at < $2::timestamptz)
        + COUNT(*) FILTER (WHERE r.status = 'RECHAZADA' AND r.updated_at >= $1::timestamptz AND r.updated_at < $2::timestamptz)
      ) DESC,
      COALESCE(a.name, '') ASC
  `;

  const result = await db.query(sql, params);
  return mapAreaRows(result.rows).filter(
    (item) => item.received + item.completed + item.pending + item.rejected > 0
  );
}

async function queryByPerson(db, range, scope) {
  const params = [range.startIso, range.endIso];
  const scopeClause = buildRequestScopeClause(scope, params, 'r');

  const userScopeClauses = [];
  if (scope.areaId !== null && scope.areaId !== undefined) {
    params.push(scope.areaId);
    userScopeClauses.push(`u.area_id = $${params.length}`);
  }
  if (scope.requestTypeId === ST_REQUEST_TYPE_ID) {
    userScopeClauses.push(`u.role IN ('tecnico', 'jefe_st')`);
  }
  const userScopeSql = userScopeClauses.length > 0 ? `AND ${userScopeClauses.join(' AND ')}` : '';

  const sql = `
    WITH scoped_requests AS (
      SELECT
        r.assigned_to,
        ${METRIC_SELECT_COLUMNS}
      FROM requests r
      WHERE ${PERIOD_ACTIVITY_PREDICATE}
      ${scopeClause}
      GROUP BY r.assigned_to
    )
    SELECT * FROM (
      SELECT
        u.user_id,
        u.full_name,
        u.username,
        u.role,
        u.position,
        u.area_id,
        a.name AS area_name,
        COALESCE(sr.received, 0)::int AS received,
        COALESCE(sr.completed, 0)::int AS completed,
        COALESCE(sr.pending, 0)::int AS pending,
        COALESCE(sr.rejected, 0)::int AS rejected,
        0 AS is_unassigned
      FROM users u
      LEFT JOIN areas a ON a.area_id = u.area_id
      LEFT JOIN scoped_requests sr ON sr.assigned_to = u.user_id
      WHERE u.role != 'requester'
        AND (
          (u.is_active = TRUE ${userScopeSql})
          OR sr.assigned_to IS NOT NULL
        )
      UNION ALL
      SELECT
        NULL::bigint AS user_id,
        '${UNASSIGNED_LABEL}'::text AS full_name,
        NULL::text AS username,
        NULL::text AS role,
        NULL::text AS position,
        NULL::bigint AS area_id,
        NULL::text AS area_name,
        sr.received,
        sr.completed,
        sr.pending,
        sr.rejected,
        1 AS is_unassigned
      FROM scoped_requests sr
      WHERE sr.assigned_to IS NULL
        AND (sr.received + sr.completed + sr.pending + sr.rejected) > 0
    ) combined
    ORDER BY
      is_unassigned ASC,
      completed DESC,
      received DESC,
      pending DESC,
      full_name ASC
  `;

  const result = await db.query(sql, params);
  return mapPersonRows(result.rows);
}

async function queryTimeline(scope, range, db = pool) {
  const params = [range.startIso, range.endIso, range.timeZone];
  const scopeClause = buildRequestScopeClause(scope, params, 'r');

  const receivedBucketExpr = buildTimelineBucketSql('r.created_at', range.period);
  const completedBucketExpr = buildTimelineBucketSql(
    'COALESCE(r.completed_at, r.service_close_time, r.updated_at)',
    range.period
  );

  const sql = `
    WITH timeline_events AS (
      SELECT
        ${receivedBucketExpr} AS bucket_key,
        1 AS received,
        0 AS completed
      FROM requests r
      WHERE r.created_at >= $1::timestamptz
        AND r.created_at < $2::timestamptz
        ${scopeClause}
      UNION ALL
      SELECT
        ${completedBucketExpr} AS bucket_key,
        0 AS received,
        1 AS completed
      FROM requests r
      WHERE r.status = 'COMPLETADA'
        AND COALESCE(r.completed_at, r.service_close_time, r.updated_at) >= $1::timestamptz
        AND COALESCE(r.completed_at, r.service_close_time, r.updated_at) < $2::timestamptz
        ${scopeClause}
    )
    SELECT
      bucket_key,
      SUM(received)::int AS received,
      SUM(completed)::int AS completed
    FROM timeline_events
    GROUP BY bucket_key
    ORDER BY bucket_key ASC
  `;

  const result = await db.query(sql, params);
  const countsByKey = new Map();

  for (const row of result.rows || []) {
    if (!row || row.bucket_key === null || row.bucket_key === undefined) continue;
    countsByKey.set(String(row.bucket_key), {
      received: Number(row.received) || 0,
      completed: Number(row.completed) || 0,
    });
  }

  return buildTimelineBuckets(range).map((bucket) => {
    const counts = countsByKey.get(bucket.key);
    if (!counts) return bucket;
    return {
      ...bucket,
      received: counts.received,
      completed: counts.completed,
    };
  });
}

async function queryDetailedRequests(db, range, scope) {
  const completedParams = [range.startIso, range.endIso];
  const completedScopeClause = buildRequestScopeClause(scope, completedParams, 'r');

  const completedSql = `
    SELECT
      r.request_id,
      r.ticket_code,
      rs.name AS system_name,
      rm.name AS module_name,
      ra.name AS area_name,
      assignee.full_name AS assigned_to_name,
      creator.full_name AS created_by_name,
      r.priority,
      r.status,
      COALESCE(NULLIF(TRIM(r.process_description), ''), NULLIF(TRIM(r.ai_summary), '')) AS description,
      COALESCE(NULLIF(TRIM(r.close_observations), ''), NULLIF(TRIM(r.resolution_notes), '')) AS resolution_note,
      r.created_at,
      COALESCE(r.completed_at, r.service_close_time, r.updated_at) AS completed_at
    FROM requests r
    LEFT JOIN modules rm ON rm.module_id = r.module_id
    LEFT JOIN systems rs ON rs.system_id = COALESCE(r.system_id, rm.system_id)
    LEFT JOIN areas ra ON ra.area_id = r.area_id
    LEFT JOIN users assignee ON assignee.user_id = r.assigned_to
    LEFT JOIN users creator ON creator.user_id = r.created_by
    WHERE r.status = 'COMPLETADA'
      AND COALESCE(r.completed_at, r.service_close_time, r.updated_at) >= $1::timestamptz
      AND COALESCE(r.completed_at, r.service_close_time, r.updated_at) < $2::timestamptz
      ${completedScopeClause}
    ORDER BY COALESCE(r.completed_at, r.service_close_time, r.updated_at) DESC, r.request_id DESC
    LIMIT 150
  `;

  const activeParams = [range.startIso, range.endIso];
  const activeScopeClause = buildRequestScopeClause(scope, activeParams, 'r');

  const activeSql = `
    SELECT
      r.request_id,
      r.ticket_code,
      rs.name AS system_name,
      rm.name AS module_name,
      ra.name AS area_name,
      assignee.full_name AS assigned_to_name,
      creator.full_name AS created_by_name,
      r.priority,
      r.status,
      COALESCE(NULLIF(TRIM(r.process_description), ''), NULLIF(TRIM(r.ai_summary), '')) AS description,
      r.created_at
    FROM requests r
    LEFT JOIN modules rm ON rm.module_id = r.module_id
    LEFT JOIN systems rs ON rs.system_id = COALESCE(r.system_id, rm.system_id)
    LEFT JOIN areas ra ON ra.area_id = r.area_id
    LEFT JOIN users assignee ON assignee.user_id = r.assigned_to
    LEFT JOIN users creator ON creator.user_id = r.created_by
    WHERE r.status != 'COMPLETADA'
      AND (
        (r.created_at >= $1::timestamptz AND r.created_at < $2::timestamptz)
        OR (r.status IN ('PENDIENTE', 'ASIGNADA', 'EN_PROCESO', 'EN_PRUEBAS') AND r.created_at < $2::timestamptz)
      )
      ${activeScopeClause}
    ORDER BY r.created_at DESC, r.request_id DESC
    LIMIT 150
  `;

  const [completedResult, activeResult] = await Promise.all([
    db.query(completedSql, completedParams),
    db.query(activeSql, activeParams),
  ]);

  return {
    completed: (completedResult.rows || []).map((row) => ({
      requestId: Number(row.request_id),
      ticketCode: row.ticket_code,
      systemName: row.system_name || null,
      moduleName: row.module_name || null,
      areaName: row.area_name || null,
      assignedToName: row.assigned_to_name || null,
      createdByName: row.created_by_name || null,
      priority: row.priority || null,
      status: row.status,
      description: row.description || null,
      resolutionNote: row.resolution_note || null,
      createdAt: row.created_at,
      completedAt: row.completed_at || null,
    })),
    active: (activeResult.rows || []).map((row) => ({
      requestId: Number(row.request_id),
      ticketCode: row.ticket_code,
      systemName: row.system_name || null,
      moduleName: row.module_name || null,
      areaName: row.area_name || null,
      assignedToName: row.assigned_to_name || null,
      createdByName: row.created_by_name || null,
      priority: row.priority || null,
      status: row.status,
      description: row.description || null,
      createdAt: row.created_at,
    })),
  };
}

async function queryFilterOptions(db, scope) {
  const areasQuery = scope.lockedArea
    ? db.query('SELECT area_id, name FROM areas WHERE area_id = $1 ORDER BY name ASC', [scope.areaId])
    : db.query(
        `SELECT a.area_id, a.name
         FROM areas a
         JOIN departments d ON d.department_id = a.department_id
         WHERE a.is_active = TRUE AND d.is_it = TRUE
         ORDER BY a.name ASC`
      );

  const modulesQuery = db.query('SELECT module_id, name FROM modules WHERE is_active = TRUE ORDER BY name ASC');

  const systemsQuery = db.query('SELECT system_id, name FROM systems WHERE is_active = TRUE ORDER BY name ASC');

  const [areasResult, modulesResult, systemsResult] = await Promise.all([areasQuery, modulesQuery, systemsQuery]);

  return {
    areas: areasResult.rows.map((row) => ({
      areaId: Number(row.area_id),
      name: row.name,
    })),
    modules: modulesResult.rows.map((row) => ({
      moduleId: Number(row.module_id),
      name: row.name,
    })),
    systems: (systemsResult.rows || []).map((row) => ({
      systemId: Number(row.system_id),
      name: row.name,
    })),
  };
}

/**
 * Generates the consolidated executive report summary for the caller's role and scope.
 */
async function getExecutiveSummary(user, { period, date, areaId, moduleId, systemId } = {}, db = pool) {
  const scope = resolveScope(user, { areaId, moduleId, systemId });
  const range = calculateReportDateRange({
    period,
    date,
    timeZone: config.appTimezone,
  });

  const [{ kpis, pendingByStatus }, bySystem, byArea, byPerson, timeline, detailedRequests, filterOptions] = await Promise.all([
    queryKpis(db, range, scope),
    queryBySystem(db, range, scope),
    queryByArea(db, range, scope),
    queryByPerson(db, range, scope),
    queryTimeline(scope, range, db),
    queryDetailedRequests(db, range, scope),
    queryFilterOptions(db, scope),
  ]);

  const matchedArea = scope.areaId
    ? filterOptions.areas.find((a) => a.areaId === scope.areaId) || null
    : null;
  const matchedModule = scope.moduleId
    ? filterOptions.modules.find((m) => m.moduleId === scope.moduleId) || null
    : null;
  const matchedSystem = scope.systemId
    ? (filterOptions.systems || []).find((s) => s.systemId === scope.systemId) || null
    : null;

  return {
    meta: {
      period: range.period,
      periodTypeLabel: range.periodTypeLabel,
      periodLabel: range.periodLabel,
      referenceDate: range.referenceDate,
      fileSlug: range.fileSlug,
      startIso: range.startIso,
      endIso: range.endIso,
      timeZone: range.timeZone,
      scopeRole: scope.scopeRole,
      appliedFilters: {
        areaId: scope.areaId,
        areaName: matchedArea ? matchedArea.name : null,
        moduleId: scope.moduleId,
        moduleName: matchedModule ? matchedModule.name : null,
        systemId: scope.systemId ?? null,
        systemName: matchedSystem ? matchedSystem.name : null,
        requestTypeId: scope.requestTypeId,
        requestTypeName: scope.requestTypeId === ST_REQUEST_TYPE_ID ? 'SERVICIO TÉCNICO' : null,
        lockedArea: scope.lockedArea,
        lockedServiceTicket: scope.lockedServiceTicket,
      },
    },
    kpis,
    pendingByStatus,
    bySystem,
    byArea,
    byPerson,
    timeline,
    detailedRequests,
    filterOptions,
  };
}

/**
 * Generates the individual collaborator report with strict RBAC verification.
 */
async function getPersonReport(user, targetUserId, { period, date } = {}, db = pool) {
  if (!user || !REPORTING_ROLES.includes(user.role)) {
    throw createHttpError(403, 'No tiene permisos para acceder a los reportes individuales');
  }

  const parsedTargetUserId = parseRequiredPositiveInt(targetUserId, 'userId');
  const range = calculateReportDateRange({
    period,
    date,
    timeZone: config.appTimezone,
  });

  const userResult = await db.query(
    `SELECT
       u.user_id,
       u.full_name,
       u.username,
       u.email,
       u.role,
       u.position,
       u.area_id,
       a.name AS area_name,
       u.is_active
     FROM users u
     LEFT JOIN areas a ON a.area_id = u.area_id
     WHERE u.user_id = $1 AND u.role != 'requester'`,
    [parsedTargetUserId]
  );

  if (userResult.rows.length === 0) {
    throw createHttpError(404, 'Colaborador no encontrado');
  }

  const target = userResult.rows[0];
  let scopedAreaId = null;
  let scopedAreaName = null;
  let requestTypeId = null;

  if (user.role === 'jefe_area') {
    const callerAreaId = Number(user.areaId);
    if (!Number.isSafeInteger(callerAreaId) || callerAreaId <= 0) {
      throw createHttpError(403, 'Su usuario de Jefatura de Área no tiene un área asignada');
    }
    const isSelf = Number(target.user_id) === Number(user.userId);
    const sameArea = target.area_id !== null && target.area_id !== undefined && Number(target.area_id) === callerAreaId;
    if (!isSelf && !sameArea) {
      const areaCheck = await db.query(
        'SELECT 1 FROM requests WHERE assigned_to = $1 AND area_id = $2 LIMIT 1',
        [parsedTargetUserId, callerAreaId]
      );
      if (areaCheck.rows.length === 0) {
        throw createHttpError(403, 'No tiene permisos para consultar colaboradores fuera de su área');
      }
    }
    scopedAreaId = callerAreaId;
    const areaResult = await db.query(
      'SELECT name FROM areas WHERE area_id = $1 LIMIT 1',
      [callerAreaId]
    );
    scopedAreaName = areaResult.rows[0]?.name || (sameArea ? (target.area_name || null) : null);
  } else if (user.role === 'jefe_st') {
    const isStRole = target.role === 'tecnico' || target.role === 'jefe_st';
    const isSelf = Number(target.user_id) === Number(user.userId);

    if (!isStRole && !isSelf) {
      const stCheck = await db.query(
        'SELECT 1 FROM requests WHERE assigned_to = $1 AND request_type_id = $2 LIMIT 1',
        [parsedTargetUserId, ST_REQUEST_TYPE_ID]
      );
      if (stCheck.rows.length === 0) {
        throw createHttpError(403, 'No tiene permisos para consultar colaboradores fuera del ámbito de Servicio Técnico');
      }
    }
    requestTypeId = ST_REQUEST_TYPE_ID;
  } else if (!EXECUTIVE_ROLES.includes(user.role)) {
    throw createHttpError(403, 'No tiene permisos para acceder a los reportes individuales');
  }

  const personScope = {
    areaId: scopedAreaId,
    moduleId: null,
    requestTypeId,
    assignedTo: parsedTargetUserId,
  };

  const reqParams = [range.startIso, range.endIso];
  const reqScopeClause = buildRequestScopeClause(personScope, reqParams, 'r');

  const requestsSql = `
    SELECT
      r.request_id,
      r.ticket_code,
      s.name AS system_name,
      m.name AS module_name,
      a.name AS area_name,
      rt.name AS request_type_name,
      r.status,
      r.priority,
      r.created_at,
      CASE WHEN r.status = 'COMPLETADA' THEN COALESCE(r.completed_at, r.service_close_time, r.updated_at) ELSE NULL END AS completed_at
    FROM requests r
    LEFT JOIN modules m ON m.module_id = r.module_id
    LEFT JOIN systems s ON s.system_id = COALESCE(r.system_id, m.system_id)
    LEFT JOIN areas a ON a.area_id = r.area_id
    LEFT JOIN request_types rt ON rt.request_type_id = r.request_type_id
    WHERE ${PERIOD_ACTIVITY_PREDICATE}
    ${reqScopeClause}
    ORDER BY r.created_at DESC, r.request_id DESC
  `;

  const [{ kpis, pendingByStatus }, bySystem, byArea, requestsResult] = await Promise.all([
    queryKpis(db, range, personScope),
    queryBySystem(db, range, personScope),
    queryByArea(db, range, personScope),
    db.query(requestsSql, reqParams),
  ]);

  return {
    meta: {
      period: range.period,
      periodTypeLabel: range.periodTypeLabel,
      periodLabel: range.periodLabel,
      referenceDate: range.referenceDate,
      fileSlug: range.fileSlug,
      startIso: range.startIso,
      endIso: range.endIso,
      timeZone: range.timeZone,
      scopeRole: user.role,
      appliedFilters: {
        areaId: scopedAreaId,
        areaName: scopedAreaName,
        moduleId: null,
        moduleName: null,
        systemId: null,
        systemName: null,
        requestTypeId,
        requestTypeName: requestTypeId === ST_REQUEST_TYPE_ID ? 'SERVICIO TÉCNICO' : null,
        lockedArea: user.role === 'jefe_area',
        lockedServiceTicket: user.role === 'jefe_st',
      },
    },
    person: {
      userId: Number(target.user_id),
      fullName: target.full_name,
      username: target.username || null,
      email: target.email || null,
      role: target.role,
      position: target.position || null,
      areaId: target.area_id !== null && target.area_id !== undefined ? Number(target.area_id) : null,
      areaName: target.area_name || null,
      isActive: Boolean(target.is_active),
    },
    kpis,
    pendingByStatus,
    bySystem,
    byArea,
    requests: requestsResult.rows.map((row) => ({
      request_id: Number(row.request_id),
      ticket_code: row.ticket_code,
      system_name: row.system_name || null,
      module_name: row.module_name || null,
      area_name: row.area_name || null,
      request_type_name: row.request_type_name || null,
      status: row.status,
      priority: row.priority,
      created_at: row.created_at,
      completed_at: row.completed_at || null,
    })),
  };
}

/**
 * Fetches minimal issuer profile for institutional PDF header and signature block.
 */
async function getIssuerProfile(user, db = pool) {
  if (!user || !user.userId) {
    return {
      userId: null,
      fullName: 'Sistema de Solicitudes',
      role: user?.role || null,
      position: null,
    };
  }

  try {
    const result = await db.query(
      'SELECT user_id, full_name, username, role, position FROM users WHERE user_id = $1',
      [user.userId]
    );
    if (result.rows.length > 0) {
      const row = result.rows[0];
      return {
        userId: Number(row.user_id),
        fullName: row.full_name,
        username: row.username || null,
        role: row.role,
        position: row.position || null,
      };
    }
  } catch (err) {
    // Non-fatal fallback for PDF issuer label
  }

  return {
    userId: user.userId,
    fullName: user.fullName || user.email || 'Usuario Autorizado',
    role: user.role || null,
    position: user.position || null,
  };
}

module.exports = {
  EXECUTIVE_ROLES,
  REPORTING_ROLES,
  ST_REQUEST_TYPE_ID,
  NO_SYSTEM_LABEL,
  NO_AREA_LABEL,
  UNASSIGNED_LABEL,
  computeResolutionRate,
  resolveScope,
  queryDetailedRequests,
  getExecutiveSummary,
  getPersonReport,
  getIssuerProfile,
};
