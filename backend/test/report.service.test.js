const test = require('node:test');
const assert = require('node:assert/strict');
const {
  computeResolutionRate,
  resolveScope,
  getExecutiveSummary,
  getPersonReport,
  NO_SYSTEM_LABEL,
  NO_AREA_LABEL,
  UNASSIGNED_LABEL,
} = require('../src/services/report.service');

test('computeResolutionRate handles zero division and backlog closures safely', () => {
  assert.equal(computeResolutionRate(0, 0), 0);
  assert.equal(computeResolutionRate(0, 3), 100);
  assert.equal(computeResolutionRate(10, 7), 70);
  assert.equal(computeResolutionRate(4, 6), 150);
  assert.equal(computeResolutionRate(3, 1), 33);
});

test('resolveScope enforces RBAC for executive, jefe_area, jefe_st, and denied roles', () => {
  // Executive roles honor valid optional filters
  const dirScope = resolveScope(
    { userId: 1, role: 'director' },
    { areaId: '3', moduleId: '5', systemId: '2' }
  );
  assert.deepEqual(dirScope, {
    scopeRole: 'director',
    areaId: 3,
    moduleId: 5,
    systemId: 2,
    requestTypeId: null,
    lockedArea: false,
    lockedServiceTicket: false,
  });

  const subDirScope = resolveScope({ userId: 2, role: 'sub_director' }, {});
  assert.equal(subDirScope.areaId, null);
  assert.equal(subDirScope.moduleId, null);
  assert.equal(subDirScope.requestTypeId, null);

  // jefe_area forces user.areaId and ignores client-supplied different areaId
  const jefeAreaScope = resolveScope(
    { userId: 3, role: 'jefe_area', areaId: 7 },
    { areaId: '99', moduleId: '4' }
  );
  assert.equal(jefeAreaScope.areaId, 7);
  assert.equal(jefeAreaScope.moduleId, 4);
  assert.equal(jefeAreaScope.lockedArea, true);

  // jefe_area without assigned areaId is rejected with 403
  assert.throws(
    () => resolveScope({ userId: 4, role: 'jefe_area', areaId: null }, {}),
    (err) => err.status === 403
  );

  // jefe_st forces requestTypeId = 8
  const jefeStScope = resolveScope({ userId: 5, role: 'jefe_st' }, {});
  assert.equal(jefeStScope.requestTypeId, 8);
  assert.equal(jefeStScope.lockedServiceTicket, true);

  // Invalid filter params throw 400
  assert.throws(
    () => resolveScope({ userId: 1, role: 'director' }, { areaId: 'abc' }),
    (err) => err.status === 400
  );
  assert.throws(
    () => resolveScope({ userId: 1, role: 'director' }, { moduleId: '0' }),
    (err) => err.status === 400
  );

  // Unauthorized roles throw 403
  for (const role of ['developer', 'tecnico', 'recepcion', 'requester']) {
    assert.throws(
      () => resolveScope({ userId: 10, role }, {}),
      (err) => err.status === 403
    );
  }
});

test('getExecutiveSummary aggregates KPIs, breakdowns, fallback buckets, and filterOptions', async () => {
  const capturedCalls = [];
  const mockDb = {
    async query(sql, params) {
      capturedCalls.push({ sql, params });
      if (sql.includes('pending_pendiente')) {
        return {
          rows: [{
            received: 12,
            completed: 9,
            pending: 5,
            rejected: 1,
            pending_pendiente: 1,
            pending_asignada: 2,
            pending_en_proceso: 1,
            pending_en_pruebas: 1,
          }],
        };
      }
      if (sql.includes('LEFT JOIN modules m')) {
        return {
          rows: [
            { system_id: '1', name: 'SIGES', received: 8, completed: 6, pending: 3, rejected: 1 },
            { system_id: null, name: null, received: 4, completed: 3, pending: 2, rejected: 0 },
          ],
        };
      }
      if (sql.includes('LEFT JOIN areas a ON a.area_id = r.area_id')) {
        return {
          rows: [
            { area_id: '2', name: 'DESARROLLO', received: 8, completed: 6, pending: 3, rejected: 1 },
            { area_id: null, name: null, received: 4, completed: 3, pending: 2, rejected: 0 },
          ],
        };
      }
      if (sql.includes('WITH scoped_requests')) {
        return {
          rows: [
            {
              user_id: '11',
              full_name: 'Ana Pérez',
              username: 'aperez',
              role: 'developer',
              position: 'Analista Programador',
              area_id: '2',
              area_name: 'DESARROLLO',
              received: 8,
              completed: 6,
              pending: 3,
              rejected: 1,
            },
            {
              user_id: null,
              full_name: UNASSIGNED_LABEL,
              username: null,
              role: null,
              position: null,
              area_id: null,
              area_name: null,
              received: 4,
              completed: 3,
              pending: 2,
              rejected: 0,
            },
          ],
        };
      }
      if (sql.includes('WITH timeline_events')) {
        return {
          rows: [
            { bucket_key: '08-12', received: 7, completed: 4 },
            { bucket_key: '12-16', received: 5, completed: 5 },
          ],
        };
      }
      if (sql.includes('AS resolution_note')) {
        return {
          rows: [
            {
              request_id: '501',
              ticket_code: 'SOL-2026-501',
              system_name: 'SIGES',
              module_name: 'NÓMINA',
              area_name: 'DESARROLLO',
              assigned_to_name: 'Ana Pérez',
              created_by_name: 'Pedro Salas',
              priority: 'alta',
              status: 'COMPLETADA',
              description: 'Ajuste en cálculo de retenciones',
              resolution_note: 'Se actualizó la fórmula fiscal en producción',
              created_at: '2026-12-11T12:30:00.000Z',
              completed_at: '2026-12-11T15:45:00.000Z',
            },
          ],
        };
      }
      if (sql.includes("WHERE r.status != 'COMPLETADA'") && sql.includes('LIMIT 150')) {
        return {
          rows: [
            {
              request_id: '502',
              ticket_code: 'SOL-2026-502',
              system_name: 'SIGES',
              module_name: 'PRESUPUESTO',
              area_name: 'DESARROLLO',
              assigned_to_name: 'Ana Pérez',
              created_by_name: 'Luisa Díaz',
              priority: 'media',
              status: 'EN_PROCESO',
              description: 'Validación de partidas presupuestarias',
              created_at: '2026-12-11T14:10:00.000Z',
            },
          ],
        };
      }
      if (sql.includes('FROM areas a') && sql.includes('d.is_it = TRUE')) {
        return { rows: [{ area_id: '2', name: 'DESARROLLO' }] };
      }
      if (sql.includes('FROM systems WHERE')) {
        return { rows: [{ system_id: '7', name: 'SIGES' }] };
      }
      if (sql.includes('FROM modules WHERE')) {
        return { rows: [{ module_id: '1', name: 'SIGES' }] };
      }
      return { rows: [] };
    },
  };

  const result = await getExecutiveSummary(
    { userId: 1, role: 'sub_director' },
    { period: 'day', date: '2026-12-11', areaId: '2', moduleId: '1', systemId: '7' },
    mockDb
  );

  assert.equal(result.meta.period, 'day');
  assert.equal(result.meta.periodTypeLabel, 'DIARIO');
  assert.equal(result.meta.periodLabel, '11/12/2026');
  assert.equal(result.meta.appliedFilters.areaName, 'DESARROLLO');
  assert.equal(result.meta.appliedFilters.moduleName, 'SIGES');
  assert.equal(result.meta.appliedFilters.systemId, 7);
  assert.equal(result.meta.appliedFilters.systemName, 'SIGES');
  const sysCall = capturedCalls.find((c) => c.sql.includes('LEFT JOIN systems s'));
  assert.ok(sysCall.params.includes(7), 'systemId must be passed as a bound parameter');

  assert.deepEqual(result.kpis, {
    received: 12,
    completed: 9,
    pending: 5,
    rejected: 1,
    resolutionRate: 75,
  });
  assert.deepEqual(result.pendingByStatus, {
    PENDIENTE: 1,
    ASIGNADA: 2,
    EN_PROCESO: 1,
    EN_PRUEBAS: 1,
  });

  assert.equal(result.bySystem.length, 2);
  assert.equal(result.bySystem[0].systemId, 1);
  assert.equal(result.bySystem[1].systemId, null);
  assert.equal(result.bySystem[1].name, NO_SYSTEM_LABEL);

  assert.equal(result.byArea.length, 2);
  assert.equal(result.byArea[1].areaId, null);
  assert.equal(result.byArea[1].name, NO_AREA_LABEL);

  assert.equal(result.byPerson.length, 2);
  assert.equal(result.byPerson[0].userId, 11);
  assert.equal(result.byPerson[1].userId, null);
  assert.equal(result.byPerson[1].fullName, UNASSIGNED_LABEL);

  assert.equal(result.filterOptions.areas.length, 1);
  assert.equal(result.filterOptions.modules.length, 1);
  assert.deepEqual(result.filterOptions.systems, [{ systemId: 7, name: 'SIGES' }]);
  assert.equal(result.timeline.length, 6);
  assert.deepEqual(result.timeline[0], {
    key: '00-04',
    label: '00–04',
    fullLabel: '11/12 00:00–04:00',
    received: 0,
    completed: 0,
  });
  assert.deepEqual(result.timeline[2], {
    key: '08-12',
    label: '08–12',
    fullLabel: '11/12 08:00–12:00',
    received: 7,
    completed: 4,
  });
  assert.deepEqual(result.timeline[3], {
    key: '12-16',
    label: '12–16',
    fullLabel: '11/12 12:00–16:00',
    received: 5,
    completed: 5,
  });
  assert.equal(result.detailedRequests.completed.length, 1);
  assert.deepEqual(result.detailedRequests.completed[0], {
    requestId: 501,
    ticketCode: 'SOL-2026-501',
    systemName: 'SIGES',
    moduleName: 'NÓMINA',
    areaName: 'DESARROLLO',
    assignedToName: 'Ana Pérez',
    createdByName: 'Pedro Salas',
    priority: 'alta',
    status: 'COMPLETADA',
    description: 'Ajuste en cálculo de retenciones',
    resolutionNote: 'Se actualizó la fórmula fiscal en producción',
    createdAt: '2026-12-11T12:30:00.000Z',
    completedAt: '2026-12-11T15:45:00.000Z',
  });
  assert.equal(result.detailedRequests.active.length, 1);
  assert.deepEqual(result.detailedRequests.active[0], {
    requestId: 502,
    ticketCode: 'SOL-2026-502',
    systemName: 'SIGES',
    moduleName: 'PRESUPUESTO',
    areaName: 'DESARROLLO',
    assignedToName: 'Ana Pérez',
    createdByName: 'Luisa Díaz',
    priority: 'media',
    status: 'EN_PROCESO',
    description: 'Validación de partidas presupuestarias',
    createdAt: '2026-12-11T14:10:00.000Z',
  });
  assert.ok(capturedCalls.length >= 9);
});

test('getExecutiveSummary builds zero-filled timeline for week and month periods with scoped timezone SQL', async () => {
  // 1) Week period (Fri 2026-12-11 -> Mon 2026-12-07 .. Sun 2026-12-13)
  const weekCalls = [];
  const weekMockDb = {
    async query(sql, params) {
      weekCalls.push({ sql, params });
      if (sql.includes('pending_pendiente')) {
        return { rows: [{ received: 9, completed: 6, pending: 2, rejected: 0 }] };
      }
      if (sql.includes('WITH timeline_events')) {
        return {
          rows: [
            { bucket_key: '2026-12-07', received: 4, completed: 2 },
            { bucket_key: '2026-12-10', received: 5, completed: 3 },
            { bucket_key: '2026-12-13', received: 0, completed: 1 },
          ],
        };
      }
      return { rows: [] };
    },
  };

  const weekSummary = await getExecutiveSummary(
    { userId: 30, role: 'jefe_st' },
    { period: 'week', date: '2026-12-11', areaId: '4' },
    weekMockDb
  );

  assert.equal(weekSummary.timeline.length, 7);
  assert.deepEqual(
    weekSummary.timeline.map((b) => b.label),
    ['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom']
  );
  assert.deepEqual(weekSummary.timeline[0], {
    key: '2026-12-07',
    label: 'Lun',
    fullLabel: 'Lun 07/12',
    received: 4,
    completed: 2,
  });
  assert.deepEqual(weekSummary.timeline[1], {
    key: '2026-12-08',
    label: 'Mar',
    fullLabel: 'Mar 08/12',
    received: 0,
    completed: 0,
  });
  assert.deepEqual(weekSummary.timeline[3], {
    key: '2026-12-10',
    label: 'Jue',
    fullLabel: 'Jue 10/12',
    received: 5,
    completed: 3,
  });
  assert.deepEqual(weekSummary.timeline[6], {
    key: '2026-12-13',
    label: 'Dom',
    fullLabel: 'Dom 13/12',
    received: 0,
    completed: 1,
  });

  const weekTimelineCall = weekCalls.find((c) => c.sql.includes('WITH timeline_events'));
  assert.ok(weekTimelineCall, 'Expected timeline query to execute');
  assert.ok(weekTimelineCall.sql.includes('AT TIME ZONE $3'));
  assert.equal(weekTimelineCall.params[2], weekSummary.meta.timeZone);
  assert.ok(weekTimelineCall.sql.includes('r.area_id = $4'));
  assert.ok(weekTimelineCall.sql.includes('r.request_type_id = $5'));
  assert.equal(weekTimelineCall.params[3], 4);
  assert.equal(weekTimelineCall.params[4], 8);

  // 2) Month period (December 2026 -> 31 zero-filled days)
  const monthMockDb = {
    async query(sql) {
      if (sql.includes('pending_pendiente')) {
        return { rows: [{ received: 10, completed: 8, pending: 2, rejected: 0 }] };
      }
      if (sql.includes('WITH timeline_events')) {
        return {
          rows: [
            { bucket_key: '2026-12-01', received: 3, completed: 1 },
            { bucket_key: '2026-12-15', received: 7, completed: 5 },
            { bucket_key: '2026-12-31', received: 0, completed: 2 },
          ],
        };
      }
      return { rows: [] };
    },
  };

  const monthSummary = await getExecutiveSummary(
    { userId: 1, role: 'director' },
    { period: 'month', date: '2026-12-11' },
    monthMockDb
  );

  assert.equal(monthSummary.timeline.length, 31);
  assert.deepEqual(monthSummary.timeline[0], {
    key: '2026-12-01',
    label: '01',
    fullLabel: '01/12',
    received: 3,
    completed: 1,
  });
  assert.deepEqual(monthSummary.timeline[1], {
    key: '2026-12-02',
    label: '02',
    fullLabel: '02/12',
    received: 0,
    completed: 0,
  });
  assert.deepEqual(monthSummary.timeline[14], {
    key: '2026-12-15',
    label: '15',
    fullLabel: '15/12',
    received: 7,
    completed: 5,
  });
  assert.deepEqual(monthSummary.timeline[30], {
    key: '2026-12-31',
    label: '31',
    fullLabel: '31/12',
    received: 0,
    completed: 2,
  });

  // 3) Non-leap February month period (2026-02 -> 28 days)
  const febSummary = await getExecutiveSummary(
    { userId: 1, role: 'director' },
    { period: 'month', date: '2026-02-10' },
    { async query() { return { rows: [] }; } }
  );
  assert.equal(febSummary.timeline.length, 28);
  assert.equal(febSummary.timeline[27].key, '2026-02-28');
  assert.equal(febSummary.timeline[27].label, '28');
  assert.equal(febSummary.timeline[27].fullLabel, '28/02');
});

test('getExecutiveSummary enforces jefe_area forced areaId in SQL params', async () => {
  const capturedParams = [];
  const mockDb = {
    async query(sql, params) {
      capturedParams.push({ sql, params });
      if (sql.includes('pending_pendiente')) {
        return { rows: [{}] };
      }
      if (sql.includes('FROM areas WHERE area_id = $1')) {
        return { rows: [{ area_id: '7', name: 'REDES' }] };
      }
      return { rows: [] };
    },
  };

  const result = await getExecutiveSummary(
    { userId: 20, role: 'jefe_area', areaId: 7 },
    { period: 'month', date: '2026-12-11', areaId: '999' },
    mockDb
  );

  assert.equal(result.meta.appliedFilters.areaId, 7);
  assert.equal(result.meta.appliedFilters.lockedArea, true);
  assert.equal(result.kpis.received, 0);
  assert.equal(result.kpis.resolutionRate, 0);
  assert.deepEqual(result.bySystem, []);
  assert.deepEqual(result.byArea, []);

  // Verify 999 was never passed to any SQL query
  for (const call of capturedParams) {
    assert.ok(!call.params?.includes(999), 'Client-supplied areaId must never reach SQL for jefe_area');
  }
});

test('getPersonReport enforces RBAC for jefe_area, jefe_st, 400 invalid id, and 404 missing user', async () => {
  // Invalid userId -> 400
  await assert.rejects(
    () => getPersonReport({ userId: 1, role: 'director' }, 'not-a-number', {}, { query: async () => ({ rows: [] }) }),
    (err) => err.status === 400
  );

  // Missing user -> 404
  await assert.rejects(
    () => getPersonReport({ userId: 1, role: 'director' }, '999', {}, { query: async () => ({ rows: [] }) }),
    (err) => err.status === 404
  );

  // jefe_area attempting cross-area user with zero requests in callerAreaId -> 403
  const crossAreaDb = {
    async query(sql) {
      if (sql.includes('FROM users u')) {
        return {
          rows: [{
            user_id: '50',
            full_name: 'Carlos Ruiz',
            username: 'cruiz',
            email: 'cruiz@gob.ve',
            role: 'developer',
            position: 'Desarrollador',
            area_id: '9',
            area_name: 'ELECTRÓNICA',
            is_active: true,
          }],
        };
      }
      if (sql.includes('area_id = $2 LIMIT 1')) {
        return { rows: [] };
      }
      return { rows: [] };
    },
  };
  await assert.rejects(
    () => getPersonReport({ userId: 20, role: 'jefe_area', areaId: 7 }, '50', {}, crossAreaDb),
    (err) => err.status === 403
  );

  // jefe_st attempting developer with zero ST tickets -> 403
  const nonStDevDb = {
    async query(sql) {
      if (sql.includes('FROM users u')) {
        return {
          rows: [{
            user_id: '51',
            full_name: 'María Gómez',
            username: 'mgomez',
            email: 'mgomez@gob.ve',
            role: 'developer',
            position: 'Desarrolladora',
            area_id: '2',
            area_name: 'DESARROLLO',
            is_active: true,
          }],
        };
      }
      if (sql.includes('request_type_id = $2 LIMIT 1')) {
        return { rows: [] };
      }
      return { rows: [] };
    },
  };
  await assert.rejects(
    () => getPersonReport({ userId: 30, role: 'jefe_st' }, '51', {}, nonStDevDb),
    (err) => err.status === 403
  );

  // jefe_st querying a tecnico succeeds and filters requests by request_type_id = 8
  const stQueries = [];
  const stTecDb = {
    async query(sql, params) {
      stQueries.push({ sql, params });
      if (sql.includes('FROM users u')) {
        return {
          rows: [{
            user_id: '52',
            full_name: 'Luis Soto',
            username: 'lsoto',
            email: 'lsoto@gob.ve',
            role: 'tecnico',
            position: 'Técnico de Soporte',
            area_id: '4',
            area_name: 'SOPORTE TÉCNICO',
            is_active: true,
          }],
        };
      }
      if (sql.includes('pending_pendiente')) {
        return {
          rows: [{
            received: 3,
            completed: 2,
            pending: 1,
            rejected: 0,
            pending_pendiente: 0,
            pending_asignada: 0,
            pending_en_proceso: 1,
            pending_en_pruebas: 0,
          }],
        };
      }
      if (sql.includes('r.ticket_code')) {
        return {
          rows: [{
            request_id: '100',
            ticket_code: 'ST-2026-0010',
            module_name: null,
            area_name: 'SOPORTE TÉCNICO',
            request_type_name: 'SERVICIO TÉCNICO',
            status: 'COMPLETADA',
            priority: 'media',
            created_at: '2026-12-11T13:00:00.000Z',
            completed_at: '2026-12-11T16:00:00.000Z',
          }],
        };
      }
      return { rows: [] };
    },
  };

  const report = await getPersonReport(
    { userId: 30, role: 'jefe_st' },
    '52',
    { period: 'day', date: '2026-12-11' },
    stTecDb
  );

  assert.equal(report.person.userId, 52);
  assert.equal(report.kpis.received, 3);
  assert.equal(report.kpis.completed, 2);
  assert.equal(report.kpis.resolutionRate, 67);
  assert.equal(report.requests.length, 1);
  assert.equal(report.requests[0].ticket_code, 'ST-2026-0010');
  assert.equal(report.meta.appliedFilters.requestTypeId, 8);

  // Confirm request_type_id = 8 was enforced in KPI and requests queries
  const reqQuery = stQueries.find((q) => q.sql.includes('r.ticket_code'));
  assert.ok(reqQuery.sql.includes('r.request_type_id = $'));
  assert.ok(reqQuery.params.includes(8));
});

test('getPersonReport for jefe_area forces areaId = callerAreaId and permits cross-area collaborators with in-area tickets', async () => {
  const capturedQueries = [];
  const mockDb = {
    async query(sql, params) {
      capturedQueries.push({ sql, params });
      if (sql.includes('FROM users u')) {
        return {
          rows: [{
            user_id: '60',
            full_name: 'Elena Vargas',
            username: 'evargas',
            email: 'evargas@gob.ve',
            role: 'developer',
            position: 'Analista',
            area_id: '9',
            area_name: 'ELECTRÓNICA',
            is_active: true,
          }],
        };
      }
      if (sql.includes('assigned_to = $1 AND area_id = $2 LIMIT 1')) {
        return { rows: [{ '?column?': 1 }] };
      }
      if (sql.includes('SELECT name FROM areas WHERE area_id = $1')) {
        return { rows: [{ name: 'REDES' }] };
      }
      if (sql.includes('pending_pendiente')) {
        return {
          rows: [{
            received: 2,
            completed: 1,
            pending: 1,
            rejected: 0,
            pending_pendiente: 0,
            pending_asignada: 1,
            pending_en_proceso: 0,
            pending_en_pruebas: 0,
          }],
        };
      }
      if (sql.includes('r.ticket_code')) {
        return {
          rows: [{
            request_id: '201',
            ticket_code: 'SOL-2026-0201',
            module_name: 'SIGES',
            area_name: 'REDES',
            request_type_name: 'SOPORTE',
            status: 'COMPLETADA',
            priority: 'media',
            created_at: '2026-12-11T13:00:00.000Z',
            completed_at: '2026-12-11T16:00:00.000Z',
          }],
        };
      }
      return { rows: [] };
    },
  };

  const report = await getPersonReport(
    { userId: 20, role: 'jefe_area', areaId: 7 },
    '60',
    { period: 'day', date: '2026-12-11' },
    mockDb
  );

  assert.equal(report.person.userId, 60);
  assert.equal(report.meta.appliedFilters.areaId, 7);
  assert.equal(report.meta.appliedFilters.areaName, 'REDES');
  assert.equal(report.meta.appliedFilters.lockedArea, true);
  assert.equal(report.kpis.received, 2);
  assert.equal(report.requests.length, 1);

  const kpiQuery = capturedQueries.find((q) => q.sql.includes('pending_pendiente'));
  const bySystemQuery = capturedQueries.find((q) => q.sql.includes('LEFT JOIN modules m') && !q.sql.includes('r.ticket_code'));
  const byAreaQuery = capturedQueries.find((q) => q.sql.includes('LEFT JOIN areas a ON a.area_id = r.area_id') && !q.sql.includes('r.ticket_code'));
  const reqQuery = capturedQueries.find((q) => q.sql.includes('r.ticket_code'));

  for (const query of [kpiQuery, bySystemQuery, byAreaQuery, reqQuery]) {
    assert.ok(query, 'Expected scoped person query to execute');
    assert.ok(query.sql.includes('r.area_id = $'), 'jefe_area person queries must filter by r.area_id');
    assert.ok(query.params.includes(7), 'jefe_area person queries must pass callerAreaId = 7');
  }

  assert.ok(
    reqQuery.sql.includes("CASE WHEN r.status = 'COMPLETADA' THEN COALESCE(r.completed_at, r.service_close_time, r.updated_at) ELSE NULL END AS completed_at"),
    'requests query must only return completed_at when status is COMPLETADA'
  );
});
