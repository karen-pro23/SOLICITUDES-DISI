const test = require('node:test');
const assert = require('node:assert/strict');

const pool = require('../src/db/pool');
const publicController = require('../src/controllers/public.controller');
const requestController = require('../src/controllers/request.controller');
const serviceTicketController = require('../src/controllers/serviceTicket.controller');
const requestService = require('../src/services/request.service');
const serviceTicketService = require('../src/services/serviceTicket.service');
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

test('public createRequest with requestTypeId=8 succeeds with equipment + processDescription and without software behavior fields or moduleId', async (t) => {
  const origQuery = pool.query;
  const origCreate = requestService.create;
  const origClickup = clickupService.createTaskFromRequest;

  let receivedData = null;

  pool.query = async (sql) => {
    if (sql.includes('INSERT INTO persona')) {
      return { rows: [{ cedula: 'V-12345678', nombre: 'MARIA', apellido: 'GOMEZ', email: 'maria@gob.ve' }] };
    }
    if (sql.includes('SELECT user_id FROM users')) {
      return { rows: [{ user_id: 77 }] };
    }
    return { rows: [] };
  };

  requestService.create = async (data, userId, deptId) => {
    receivedData = { data, userId, deptId };
    return {
      request_id: 301,
      ticket_code: 'SOL-2026-301',
      request_type_id: data.requestTypeId,
      equipment: data.equipment,
      status: 'PENDIENTE',
    };
  };

  clickupService.createTaskFromRequest = async () => null;

  t.after(() => {
    pool.query = origQuery;
    requestService.create = origCreate;
    clickupService.createTaskFromRequest = origClickup;
  });

  const req = {
    body: {
      cedula: 'V-12345678',
      nombre: 'María',
      apellido: 'Gómez',
      applicantEmail: 'maria@gob.ve',
      departmentId: '5',
      requestTypeId: '8',
      priority: 'alta',
      equipment: 'Impresora - HP LaserJet Piso 3',
      processDescription: 'La impresora del piso 3 no enciende ni responde',
    },
  };
  const res = createMockResponse();

  await publicController.createRequest(req, res, (err) => { throw err; });

  assert.equal(res.statusCode, 201);
  assert.equal(receivedData.userId, 77);
  assert.equal(receivedData.deptId, 5);
  assert.equal(receivedData.data.requestTypeId, 8);
  assert.equal(receivedData.data.moduleId, null);
  assert.equal(receivedData.data.currentBehavior, '');
  assert.equal(receivedData.data.expectedBehavior, '');
  assert.equal(receivedData.data.equipment, 'IMPRESORA - HP LASERJET PISO 3');
  assert.equal(res.body.request.equipment, 'IMPRESORA - HP LASERJET PISO 3');
});

test('public createRequest with requestTypeId=8 rejects missing equipment with 400', async () => {
  const req = {
    body: {
      cedula: 'V-12345678',
      nombre: 'María',
      apellido: 'Gómez',
      applicantEmail: 'maria@gob.ve',
      departmentId: '5',
      requestTypeId: '8',
      processDescription: 'El equipo no enciende desde esta mañana',
    },
  };
  const res = createMockResponse();

  await publicController.createRequest(req, res, (err) => { throw err; });

  assert.equal(res.statusCode, 400);
  assert.match(res.body.error, /equipo/i);
});

test('public createRequest for non-ST still requires moduleId, currentBehavior, and expectedBehavior', async () => {
  // Missing moduleId -> 400
  const reqNoModule = {
    body: {
      cedula: 'V-12345678',
      nombre: 'María',
      apellido: 'Gómez',
      applicantEmail: 'maria@gob.ve',
      departmentId: '5',
      requestTypeId: '1',
      processDescription: 'Proceso de cierre mensual',
      currentBehavior: 'Muestra error 500 al guardar',
      expectedBehavior: 'Debe guardar el registro sin error',
    },
  };
  const resNoModule = createMockResponse();
  await publicController.createRequest(reqNoModule, resNoModule, (err) => { throw err; });
  assert.equal(resNoModule.statusCode, 400);
  assert.match(resNoModule.body.error, /módulo/i);

  // Missing currentBehavior / expectedBehavior -> 400
  const reqNoBehaviors = {
    body: {
      cedula: 'V-12345678',
      nombre: 'María',
      apellido: 'Gómez',
      applicantEmail: 'maria@gob.ve',
      departmentId: '5',
      moduleId: '2',
      requestTypeId: '1',
      processDescription: 'Proceso de cierre mensual',
    },
  };
  const resNoBehaviors = createMockResponse();
  await publicController.createRequest(reqNoBehaviors, resNoBehaviors, (err) => { throw err; });
  assert.equal(resNoBehaviors.statusCode, 400);
  assert.match(resNoBehaviors.body.error, /contexto funcional/i);
});

test('authenticated requestController.create handles requestTypeId=8 with equipment and rejects missing equipment', async (t) => {
  const origCreate = requestService.create;
  const origClickup = clickupService.createTaskFromRequest;

  let captured = null;
  requestService.create = async (data) => {
    captured = data;
    return { request_id: 401, ticket_code: 'SOL-2026-401', equipment: data.equipment, status: 'PENDIENTE' };
  };
  clickupService.createTaskFromRequest = async () => null;

  t.after(() => {
    requestService.create = origCreate;
    clickupService.createTaskFromRequest = origClickup;
  });

  // Missing equipment -> 400
  const badRes = createMockResponse();
  await requestController.create(
    {
      user: { userId: 10, role: 'requester', departmentId: 3 },
      body: {
        requestTypeId: '8',
        processDescription: 'El monitor parpadea constantemente al encender',
      },
    },
    badRes,
    (err) => { throw err; }
  );
  assert.equal(badRes.statusCode, 400);
  assert.match(badRes.body.error, /equipo/i);

  // Valid ST request -> 201
  const okRes = createMockResponse();
  await requestController.create(
    {
      user: { userId: 10, role: 'requester', departmentId: 3 },
      body: {
        requestTypeId: '8',
        equipment: 'Monitor - Dell 24 pulgadas',
        processDescription: 'El monitor parpadea constantemente al encender',
      },
    },
    okRes,
    (err) => { throw err; }
  );
  assert.equal(okRes.statusCode, 201);
  assert.equal(captured.moduleId, null);
  assert.equal(captured.currentBehavior, '');
  assert.equal(captured.expectedBehavior, '');
  assert.equal(captured.equipment, 'Monitor - Dell 24 pulgadas');
});

test('serviceTicketController.create requires equipment and forwards it to serviceTicketService.create', async (t) => {
  const origCreate = serviceTicketService.create;
  let captured = null;

  serviceTicketService.create = async (payload) => {
    captured = payload;
    return { request_id: 501, ticket_code: 'ST-2026-0001', equipment: payload.equipment };
  };

  t.after(() => {
    serviceTicketService.create = origCreate;
  });

  // Missing equipment -> 400
  const badRes = createMockResponse();
  await serviceTicketController.create(
    {
      body: {
        cedula: 'V-12345678',
        nombre: 'Juan',
        apellido: 'Pérez',
        email: 'juan@gob.ve',
        description: 'La computadora no arranca desde esta mañana',
      },
    },
    badRes,
    (err) => { throw err; }
  );
  assert.equal(badRes.statusCode, 400);
  assert.match(badRes.body.error, /equipo/i);

  // Valid payload -> 201
  const okRes = createMockResponse();
  await serviceTicketController.create(
    {
      body: {
        cedula: 'V-12345678',
        nombre: 'Juan',
        apellido: 'Pérez',
        email: 'juan@gob.ve',
        equipment: '  Laptop - Lenovo ThinkPad  ',
        description: 'La computadora no arranca desde esta mañana',
      },
    },
    okRes,
    (err) => { throw err; }
  );
  assert.equal(okRes.statusCode, 201);
  assert.equal(captured.equipment, 'Laptop - Lenovo ThinkPad');
});
