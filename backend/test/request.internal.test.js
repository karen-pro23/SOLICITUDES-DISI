const test = require('node:test');
const assert = require('node:assert/strict');

const requestService = require('../src/services/request.service');
const requestController = require('../src/controllers/request.controller');
const fileService = require('../src/services/file.service');
const clickupService = require('../src/services/clickup.service');

function createMockResponse() {
  return {
    statusCode: 200,
    body: null,
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(payload) {
      this.body = payload;
      return this;
    },
  };
}

function createMockDb({
  areaRow = { area_id: 3, name: 'DESARROLLO', department_id: 13 },
  moduleRow = { module_id: 5 },
  assigneeRow = { user_id: 42 },
  requestTypeIdResolved = 2,
} = {}) {
  const queries = [];
  let released = false;

  const client = {
    async query(sql, params = []) {
      queries.push({ sql, params });
      if (sql === 'BEGIN' || sql === 'COMMIT' || sql === 'ROLLBACK') {
        return { rows: [] };
      }
      if (sql.includes("set_config('app.current_user_id'")) {
        return { rows: [] };
      }
      if (sql.includes('FROM areas') && sql.includes('WHERE area_id = $1')) {
        return { rows: areaRow ? [areaRow] : [] };
      }
      if (sql.includes('FROM modules') && sql.includes('WHERE module_id = $1')) {
        return { rows: moduleRow ? [moduleRow] : [] };
      }
      if (sql.includes('FROM users') && sql.includes("role != 'requester'")) {
        return { rows: assigneeRow ? [assigneeRow] : [] };
      }
      if (sql.includes('FROM request_types')) {
        if (requestTypeIdResolved === null) return { rows: [] };
        return { rows: [{ request_type_id: requestTypeIdResolved }] };
      }
      if (sql.includes('INSERT INTO requests')) {
        return {
          rows: [{
            request_id: 901,
            ticket_code: 'SOL-2026-901',
            created_by: params[0],
            department_id: params[1],
            assigned_department_id: params[2],
            area_id: params[3],
            module_id: params[4],
            request_type_id: params[5],
            priority: params[6],
            process_description: params[7],
            current_behavior: params[8],
            expected_behavior: params[9],
            assigned_to: params[10],
            status: params[11],
            service_start_time: params[12] ? '2026-12-11T15:00:00.000Z' : null,
            extension: params[13],
          }],
        };
      }
      if (sql.includes('INSERT INTO request_status_history')) {
        return { rows: [{ history_id: 1 }] };
      }
      return { rows: [] };
    },
    release() {
      released = true;
    },
  };

  return {
    queries,
    get released() { return released; },
    async connect() {
      return client;
    },
  };
}

test('extractUploadedFiles flattens Multer upload.fields objects and Array fallbacks safely', () => {
  assert.deepEqual(requestController.extractUploadedFiles(null), []);
  assert.deepEqual(requestController.extractUploadedFiles(undefined), []);

  const fieldsFiles = {
    screenshots: [
      { originalname: 'cap1.png', fieldname: 'screenshots', path: '/tmp/cap1.png' },
      { originalname: 'cap2.png', path: '/tmp/cap2.png' },
    ],
    documents: [
      { originalname: 'oficio.pdf', fieldname: 'documents', path: '/tmp/oficio.pdf' },
    ],
  };

  const flattened = requestController.extractUploadedFiles(fieldsFiles);
  assert.equal(flattened.length, 3);
  assert.equal(flattened[0].fieldname, 'screenshots');
  assert.equal(flattened[1].fieldname, 'screenshots');
  assert.equal(flattened[2].fieldname, 'documents');

  const arrayFiles = [
    { originalname: 'a.png', fieldname: 'screenshots' },
    { originalname: 'b.pdf', fieldname: 'documents' },
  ];
  assert.equal(requestController.extractUploadedFiles(arrayFiles).length, 2);
});

test('controller create handles req.files object (screenshots + documents) without iteration error', async (t) => {
  const origCreateInternal = requestService.createInternal;
  const origSaveAttachment = fileService.saveAttachment;
  const origClickup = clickupService.createTaskFromRequest;

  const savedCalls = [];
  requestService.createInternal = async () => ({
    request_id: 55,
    ticket_code: 'SOL-2026-055',
    status: 'PENDIENTE',
  });
  fileService.saveAttachment = async (requestId, file, fileType) => {
    savedCalls.push({ requestId, originalname: file.originalname, fileType });
    return { attachment_id: savedCalls.length, file_type: fileType, file_name: file.originalname };
  };
  clickupService.createTaskFromRequest = async () => null;

  t.after(() => {
    requestService.createInternal = origCreateInternal;
    fileService.saveAttachment = origSaveAttachment;
    clickupService.createTaskFromRequest = origClickup;
  });

  const req = {
    user: { userId: 7, role: 'sub_director', departmentId: 13 },
    body: {
      mode: 'internal',
      areaId: '3',
      processDescription: 'Ajuste de reporte presupuestario',
    },
    files: {
      screenshots: [{ originalname: 'screen.png', fieldname: 'screenshots' }],
      documents: [{ originalname: 'memo.pdf', fieldname: 'documents' }],
    },
  };
  const res = createMockResponse();
  let nextErr = null;

  await requestController.create(req, res, (err) => { nextErr = err; });

  assert.equal(nextErr, null);
  assert.equal(res.statusCode, 201);
  assert.equal(res.body.attachments.length, 2);
  assert.deepEqual(savedCalls, [
    { requestId: 55, originalname: 'screen.png', fileType: 'screenshot' },
    { requestId: 55, originalname: 'memo.pdf', fileType: 'document' },
  ]);
});

test('controller create rejects unauthorized role (requester) attempting mode=internal with 403', async () => {
  const req = {
    user: { userId: 99, role: 'requester', departmentId: 2 },
    body: {
      mode: 'internal',
      areaId: '3',
      processDescription: 'Intento no autorizado',
    },
    files: {},
  };
  const res = createMockResponse();
  let nextErr = null;

  await requestController.create(req, res, (err) => { nextErr = err; });

  assert.equal(nextErr, null);
  assert.equal(res.statusCode, 403);
  assert.match(res.body.error, /permiso/i);
});

test('createInternal rejects unauthorized roles and invalid/missing required fields', async () => {
  const mockDb = createMockDb();

  // Unauthorized roles -> 403
  for (const role of ['requester', 'developer', 'tecnico', 'recepcion']) {
    await assert.rejects(
      () => requestService.createInternal(
        { areaId: 3, processDescription: 'Detalle válido' },
        { userId: 10, role },
        mockDb
      ),
      (err) => err.status === 403
    );
  }

  // Missing areaId -> 400
  await assert.rejects(
    () => requestService.createInternal(
      { processDescription: 'Detalle válido' },
      { userId: 1, role: 'director' },
      mockDb
    ),
    (err) => err.status === 400
  );

  // Invalid areaId -> 400
  await assert.rejects(
    () => requestService.createInternal(
      { areaId: 'abc', processDescription: 'Detalle válido' },
      { userId: 1, role: 'director' },
      mockDb
    ),
    (err) => err.status === 400
  );

  // Missing or whitespace-only processDescription -> 400
  await assert.rejects(
    () => requestService.createInternal(
      { areaId: '3', processDescription: '   ' },
      { userId: 1, role: 'sub_director' },
      mockDb
    ),
    (err) => err.status === 400
  );

  // Invalid priority -> 400
  await assert.rejects(
    () => requestService.createInternal(
      { areaId: '3', processDescription: 'Detalle', priority: 'urgente' },
      { userId: 1, role: 'admin' },
      mockDb
    ),
    (err) => err.status === 400
  );

  // Inactive / non-existent area -> 404
  const noAreaDb = createMockDb({ areaRow: null });
  await assert.rejects(
    () => requestService.createInternal(
      { areaId: '999', processDescription: 'Detalle' },
      { userId: 1, role: 'director' },
      noAreaDb
    ),
    (err) => err.status === 404
  );
  assert.equal(noAreaDb.released, true);

  // Non-existent / requester assignee -> 404
  const noAssigneeDb = createMockDb({ assigneeRow: null });
  await assert.rejects(
    () => requestService.createInternal(
      { areaId: '3', processDescription: 'Detalle', assignedTo: '88' },
      { userId: 1, role: 'director' },
      noAssigneeDb
    ),
    (err) => err.status === 404
  );
  assert.equal(noAssigneeDb.released, true);
});

test('deriveInternalInitialStatus returns ASIGNADA when assignedTo provided and PENDIENTE otherwise', () => {
  assert.deepEqual(requestService.deriveInternalInitialStatus(42), {
    status: 'ASIGNADA',
    shouldSetServiceStartTime: true,
  });
  assert.deepEqual(requestService.deriveInternalInitialStatus(null), {
    status: 'PENDIENTE',
    shouldSetServiceStartTime: false,
  });
  assert.deepEqual(requestService.deriveInternalInitialStatus(undefined), {
    status: 'PENDIENTE',
    shouldSetServiceStartTime: false,
  });
});

test('createInternal creates ASIGNADA request with service_start_time, requesterNote, and history audit when assignedTo is provided', async () => {
  const mockDb = createMockDb({
    areaRow: { area_id: 3, name: 'DESARROLLO', department_id: 13 },
    moduleRow: { module_id: 5 },
    assigneeRow: { user_id: 42 },
    requestTypeIdResolved: 2,
  });

  const created = await requestService.createInternal(
    {
      areaId: '3',
      moduleId: '5',
      assignedTo: '42',
      priority: 'alta',
      processDescription: 'Corregir cálculo de retención en módulo SIGES',
      requesterNote: 'WhatsApp - Dirección de Tesorería',
    },
    { userId: 7, role: 'sub_director', departmentId: 13 },
    mockDb
  );

  assert.equal(created.status, 'ASIGNADA');
  assert.equal(created.assigned_to, 42);
  assert.ok(created.service_start_time, 'service_start_time should be set when assignedTo is provided');
  assert.equal(created.area_id, 3);
  assert.equal(created.assigned_department_id, 13);
  assert.equal(created.department_id, 13);
  assert.equal(created.module_id, 5);
  assert.equal(created.request_type_id, 2);
  assert.equal(created.priority, 'alta');
  assert.equal(created.created_by, 7);
  assert.equal(created.current_behavior, 'SOLICITADO POR / OBSERVACIÓN: WhatsApp - Dirección de Tesorería');
  assert.equal(created.expected_behavior, 'ATENCIÓN INTERNA DEL ÁREA ASIGNADA');
  assert.equal(mockDb.released, true);

  const gucCall = mockDb.queries.find((q) => q.sql.includes("set_config('app.current_user_id'"));
  assert.ok(gucCall, 'app.current_user_id must be set inside the transaction');
  assert.deepEqual(gucCall.params, ['7']);

  const historyCall = mockDb.queries.find((q) => q.sql.includes('INSERT INTO request_status_history'));
  assert.ok(historyCall, 'request_status_history entry must be recorded');
  assert.equal(historyCall.params[1], 'ASIGNADA');
  assert.equal(historyCall.params[2], 7);
});

test('createInternal creates PENDIENTE request without service_start_time and prefers ST request_type for Soporte Técnico without module', async () => {
  const mockDb = createMockDb({
    areaRow: { area_id: 1, name: 'SOPORTE TÉCNICO', department_id: 13 },
    requestTypeIdResolved: 8,
  });

  const created = await requestService.createInternal(
    {
      areaId: '1',
      moduleId: '',
      assignedTo: '',
      processDescription: 'Revisar conectividad en estación de compras',
    },
    { userId: 4, role: 'director', departmentId: null },
    mockDb
  );

  assert.equal(created.status, 'PENDIENTE');
  assert.equal(created.assigned_to, null);
  assert.equal(created.service_start_time, null);
  assert.equal(created.module_id, null);
  assert.equal(created.request_type_id, 8);
  assert.equal(created.department_id, 13);
  assert.equal(created.assigned_department_id, 13);
  assert.equal(created.priority, 'media');
  assert.equal(created.current_behavior, 'CARGA INTERNA DIRECTA');
  assert.equal(mockDb.released, true);

  // Confirm request_types query prioritized 8 (ST) before 2 (ADJUSTMENT)
  const rtCall = mockDb.queries.find((q) => q.sql.includes('FROM request_types'));
  assert.deepEqual(rtCall.params, [8, 2]);
});

test('controller create preserves standard non-internal request flow when mode and areaId are omitted', async (t) => {
  const origCreate = requestService.create;
  const origClickup = clickupService.createTaskFromRequest;

  let receivedData = null;
  requestService.create = async (data, userId, deptId) => {
    receivedData = { data, userId, deptId };
    return { request_id: 10, ticket_code: 'SOL-2026-010', status: 'PENDIENTE' };
  };
  clickupService.createTaskFromRequest = async () => null;

  t.after(() => {
    requestService.create = origCreate;
    clickupService.createTaskFromRequest = origClickup;
  });

  const req = {
    user: { userId: 12, role: 'requester', departmentId: 4 },
    body: {
      moduleId: '2',
      requestTypeId: '1',
      priority: 'media',
      processDescription: 'Proceso normal',
      currentBehavior: 'Error al guardar',
      expectedBehavior: 'Debe guardar sin error',
    },
  };
  const res = createMockResponse();

  await requestController.create(req, res, (err) => { throw err; });

  assert.equal(res.statusCode, 201);
  assert.equal(receivedData.userId, 12);
  assert.equal(receivedData.deptId, 4);
  assert.equal(receivedData.data.moduleId, 2);
  assert.equal(receivedData.data.requestTypeId, 1);
});

test('getIntakeOptions returns IT-department areas, modules, and assignable users', async () => {
  const executedSql = [];
  const mockDb = {
    async query(sql) {
      executedSql.push(sql);
      if (sql.includes('FROM areas a') && sql.includes('d.is_it = TRUE')) {
        return { rows: [{ area_id: 1, name: 'DESARROLLO', department_id: 13, department_name: 'SISTEMAS' }] };
      }
      if (sql.includes('FROM modules m')) {
        return { rows: [{ module_id: 2, name: 'SIGES', is_systems: true }] };
      }
      if (sql.includes('FROM users u')) {
        return {
          rows: [{
            user_id: 15,
            full_name: 'ANA PÉREZ',
            username: 'aperez',
            role: 'developer',
            position: 'ANALISTA',
            department_id: 13,
            department_name: 'SISTEMAS',
            area_id: 1,
            area_name: 'DESARROLLO',
          }],
        };
      }
      return { rows: [] };
    },
  };

  const options = await requestService.getIntakeOptions(mockDb);
  assert.equal(options.areas.length, 1);
  assert.equal(options.modules.length, 1);
  assert.equal(options.users.length, 1);
  assert.equal(options.users[0].role, 'developer');
  assert.deepEqual(options.systems, []);
  assert.ok(
    executedSql.some((sql) => sql.includes('FROM areas a') && sql.includes('d.is_it = TRUE')),
    'getIntakeOptions must scope areas to IT departments (d.is_it = TRUE)'
  );
});

test('getIntakeOptions nests active modules under each active system', async () => {
  const mockDb = {
    async query(sql) {
      if (sql.includes('FROM systems s')) {
        return { rows: [{ system_id: '1', name: 'SIGES' }, { system_id: '2', name: 'CIRTA' }] };
      }
      if (sql.includes('FROM modules m')) {
        return { rows: [
          { module_id: 10, name: 'TESORERIA', is_systems: false, system_id: '1' },
          { module_id: 11, name: 'COMPRAS', is_systems: false, system_id: '1' },
          { module_id: 12, name: 'HUERFANO', is_systems: false, system_id: null },
        ] };
      }
      return { rows: [] };
    },
  };
  const options = await requestService.getIntakeOptions(mockDb);
  assert.equal(options.modules.length, 3);
  assert.equal(options.systems.length, 2);
  assert.deepEqual(options.systems[0].modules.map((m) => m.name), ['TESORERIA', 'COMPRAS']);
  assert.deepEqual(options.systems[1].modules, []);
});

test('resolveSystemForModule derives system from module and rejects mismatches', async () => {
  const db = {
    async query(sql, params) {
      if (sql.includes('FROM systems')) {
        return { rows: [1, 2].includes(params[0]) ? [{ system_id: params[0] }] : [] };
      }
      if (sql.includes('FROM modules')) {
        return { rows: params[0] === 10 ? [{ module_id: 10, system_id: '1' }] : [] };
      }
      return { rows: [] };
    },
  };

  assert.deepEqual(
    await requestService.resolveSystemForModule(db, { moduleId: 10, systemId: null }),
    { moduleId: 10, systemId: 1 }
  );
  assert.deepEqual(
    await requestService.resolveSystemForModule(db, { moduleId: 10, systemId: 1 }),
    { moduleId: 10, systemId: 1 }
  );
  assert.deepEqual(
    await requestService.resolveSystemForModule(db, { moduleId: NaN, systemId: NaN }),
    { moduleId: null, systemId: null }
  );
  await assert.rejects(
    () => requestService.resolveSystemForModule(db, { moduleId: 10, systemId: 2 }),
    (err) => err.status === 400
  );
  await assert.rejects(
    () => requestService.resolveSystemForModule(db, { moduleId: 10, systemId: 99 }),
    (err) => err.status === 404
  );
});

test('requestService exports all core CRUD methods required by requestController', () => {
  for (const method of [
    'findAll',
    'findById',
    'create',
    'createInternal',
    'getIntakeOptions',
    'updateStatus',
    'updatePriority',
    'assign',
    'getAttachments',
    'getHistory',
    'remove',
  ]) {
    assert.equal(typeof requestService[method], 'function', `Expected requestService.${method} to be exported`);
  }
});
