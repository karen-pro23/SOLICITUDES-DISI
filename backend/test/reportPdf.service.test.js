const test = require('node:test');
const assert = require('node:assert/strict');
const {
  generateExecutiveReportPdf,
  generatePersonReportPdf,
} = require('../src/services/reportPdf.service');

function assertValidPdfBuffer(buffer) {
  assert.ok(Buffer.isBuffer(buffer), 'Output must be a Buffer');
  assert.ok(buffer.length > 500, 'PDF buffer should be non-empty');
  assert.equal(buffer.subarray(0, 5).toString('ascii'), '%PDF-', 'Buffer must start with %PDF-');
  assert.ok(buffer.toString('latin1').includes('%%EOF'), 'Buffer must contain %%EOF marker');
}

function countPdfPages(buffer) {
  const content = buffer.toString('latin1');
  const matches = content.match(/\/Type\s*\/Page\b(?!s)/g);
  return matches ? matches.length : 0;
}

const sampleIssuer = {
  userId: 2,
  fullName: 'MarÃ­a Fernanda LÃ³pez',
  role: 'sub_director',
  position: 'Subdirectora de Sistemas',
};

test('generateExecutiveReportPdf produces valid PDF for standard data', async () => {
  const summary = {
    meta: {
      period: 'day',
      periodTypeLabel: 'DIARIO',
      periodLabel: '11/12/2026',
      referenceDate: '2026-12-11',
      fileSlug: 'diario-2026-12-11',
      timeZone: 'America/Caracas',
      appliedFilters: {
        areaId: null,
        areaName: null,
        systemId: null,
        moduleName: null,
        requestTypeId: null,
        requestTypeName: null,
      },
    },
    kpis: { received: 15, completed: 12, pending: 6, rejected: 1, resolutionRate: 80 },
    pendingByStatus: { PENDIENTE: 1, ASIGNADA: 2, EN_PROCESO: 2, EN_PRUEBAS: 1 },
    bySystem: [
      { systemId: 1, name: 'SIGES', received: 7, completed: 6, pending: 2, rejected: 0 },
      { systemId: 2, name: 'SUGES', received: 5, completed: 4, pending: 2, rejected: 1 },
      { systemId: null, name: 'SIN SISTEMA (OTRAS ÃREAS / ST)', received: 3, completed: 2, pending: 2, rejected: 0 },
    ],
    byArea: [
      { areaId: 1, name: 'DESARROLLO', received: 12, completed: 10, pending: 4, rejected: 1 },
      { areaId: 2, name: 'SOPORTE TÃ‰CNICO', received: 3, completed: 2, pending: 2, rejected: 0 },
    ],
    byPerson: [
      { userId: 10, fullName: 'Ana PÃ©rez', areaName: 'DESARROLLO', received: 8, completed: 7, pending: 2, rejected: 0 },
      { userId: 11, fullName: 'Carlos Ruiz', areaName: 'SOPORTE TÃ‰CNICO', received: 5, completed: 5, pending: 2, rejected: 1 },
      { userId: null, fullName: 'SIN ASIGNAR', areaName: null, received: 2, completed: 0, pending: 2, rejected: 0 },
    ],
    detailedRequests: {
      completed: [
        {
          requestId: 101,
          ticketCode: 'SOL-2026-101',
          systemName: 'SIGES',
          moduleName: 'NÓMINA',
          areaName: 'DESARROLLO',
          assignedToName: 'Ana Pérez',
          status: 'COMPLETADA',
          description: 'Corrección de cálculo de deducciones',
          resolutionNote: 'Se desplegó parche en motor de cálculo',
          completedAt: '2026-12-11T16:30:00.000Z',
        },
      ],
      active: [
        {
          requestId: 102,
          ticketCode: 'SOL-2026-102',
          systemName: 'SUGES',
          moduleName: null,
          areaName: 'DESARROLLO',
          assignedToName: null,
          status: 'EN_PROCESO',
          description: 'Actualización de reporte mensual de ejecución',
          createdAt: '2026-12-11T14:00:00.000Z',
        },
      ],
    },
  };

  const buffer = await generateExecutiveReportPdf(summary, sampleIssuer);
  assertValidPdfBuffer(buffer);
  assert.ok(countPdfPages(buffer) >= 1);
});

test('generateExecutiveReportPdf handles empty period gracefully', async () => {
  const emptySummary = {
    meta: {
      period: 'week',
      periodTypeLabel: 'SEMANAL',
      periodLabel: 'Semana del 07/12/2026 al 13/12/2026',
      referenceDate: '2026-12-11',
      fileSlug: 'semanal-2026-12-07',
      timeZone: 'America/Caracas',
      appliedFilters: {},
    },
    kpis: { received: 0, completed: 0, pending: 0, rejected: 0, resolutionRate: 0 },
    pendingByStatus: { PENDIENTE: 0, ASIGNADA: 0, EN_PROCESO: 0, EN_PRUEBAS: 0 },
    bySystem: [],
    byArea: [],
    byPerson: [],
  };

  const buffer = await generateExecutiveReportPdf(emptySummary, sampleIssuer);
  assertValidPdfBuffer(buffer);
  assert.equal(countPdfPages(buffer), 1);
});

test('generateExecutiveReportPdf auto-paginates 60+ person rows cleanly', async () => {
  const manyPeople = Array.from({ length: 65 }, (_, i) => ({
    userId: i + 1,
    fullName: `Colaborador Institucional NÃºmero ${i + 1}`,
    areaName: i % 2 === 0 ? 'DESARROLLO Y AUTOMATIZACIÃ“N' : 'SOPORTE TÃ‰CNICO Y REDES',
    received: (i % 7) + 1,
    completed: i % 6,
    pending: i % 4,
    rejected: i % 5 === 0 ? 1 : 0,
  }));

  const multiPageSummary = {
    meta: {
      period: 'month',
      periodTypeLabel: 'MENSUAL',
      periodLabel: 'Diciembre 2026',
      referenceDate: '2026-12-11',
      fileSlug: 'mensual-2026-12',
      timeZone: 'America/Caracas',
      appliedFilters: {},
    },
    kpis: { received: 210, completed: 175, pending: 45, rejected: 8, resolutionRate: 83 },
    pendingByStatus: { PENDIENTE: 5, ASIGNADA: 12, EN_PROCESO: 20, EN_PRUEBAS: 8 },
    bySystem: Array.from({ length: 12 }, (_, i) => ({
      systemId: i + 1,
      name: `SISTEMA INSTITUCIONAL ${i + 1}`,
      received: 17,
      completed: 14,
      pending: 3,
      rejected: 1,
    })),
    byArea: Array.from({ length: 8 }, (_, i) => ({
      areaId: i + 1,
      name: `ÃREA OPERATIVA ${i + 1}`,
      received: 26,
      completed: 21,
      pending: 5,
      rejected: 1,
    })),
    byPerson: manyPeople,
  };

  const buffer = await generateExecutiveReportPdf(multiPageSummary, sampleIssuer);
  assertValidPdfBuffer(buffer);
  const pages = countPdfPages(buffer);
  assert.ok(pages >= 3, `Expected multi-page executive PDF (>= 3 pages), got ${pages}`);
});

test('generatePersonReportPdf handles normal, empty, and 60-row multi-page datasets', async () => {
  const basePersonReport = {
    meta: {
      period: 'month',
      periodTypeLabel: 'MENSUAL',
      periodLabel: 'Diciembre 2026',
      referenceDate: '2026-12-11',
      fileSlug: 'mensual-2026-12',
      timeZone: 'America/Caracas',
      appliedFilters: {},
    },
    person: {
      userId: 10,
      fullName: 'Ana PÃ©rez',
      username: 'aperez',
      role: 'developer',
      position: 'Analista Programador Senior',
      areaName: 'DESARROLLO',
    },
    kpis: { received: 5, completed: 4, pending: 1, rejected: 0, resolutionRate: 80 },
    pendingByStatus: { PENDIENTE: 0, ASIGNADA: 0, EN_PROCESO: 1, EN_PRUEBAS: 0 },
    bySystem: [{ systemId: 1, name: 'SIGES', received: 5, completed: 4, pending: 1, rejected: 0 }],
    byArea: [{ areaId: 1, name: 'DESARROLLO', received: 5, completed: 4, pending: 1, rejected: 0 }],
    requests: [
      {
        request_id: 1,
        ticket_code: 'SOL-2026-001',
        module_name: 'SIGES',
        area_name: 'DESARROLLO',
        request_type_name: 'MEJORA',
        status: 'COMPLETADA',
        priority: 'alta',
        created_at: '2026-12-02T14:00:00.000Z',
        completed_at: '2026-12-04T18:30:00.000Z',
      },
      {
        request_id: 2,
        ticket_code: 'SOL-2026-002',
        module_name: 'SIGES',
        area_name: 'DESARROLLO',
        request_type_name: 'FALLA',
        status: 'EN_PROCESO',
        priority: 'media',
        created_at: '2026-12-10T15:00:00.000Z',
        completed_at: null,
      },
    ],
  };

  // Normal
  const normalBuf = await generatePersonReportPdf(basePersonReport, sampleIssuer);
  assertValidPdfBuffer(normalBuf);

  // Empty
  const emptyBuf = await generatePersonReportPdf(
    {
      ...basePersonReport,
      kpis: { received: 0, completed: 0, pending: 0, rejected: 0, resolutionRate: 0 },
      pendingByStatus: { PENDIENTE: 0, ASIGNADA: 0, EN_PROCESO: 0, EN_PRUEBAS: 0 },
      bySystem: [],
      byArea: [],
      requests: [],
    },
    sampleIssuer
  );
  assertValidPdfBuffer(emptyBuf);
  assert.equal(countPdfPages(emptyBuf), 1);

  // 60 requests multi-page
  const sixtyRequests = Array.from({ length: 60 }, (_, i) => ({
    request_id: i + 1,
    ticket_code: `SOL-2026-${String(i + 1).padStart(3, '0')}`,
    module_name: i % 3 === 0 ? 'SIGES' : (i % 3 === 1 ? 'SUGES' : 'SIRTA'),
    area_name: 'DESARROLLO',
    request_type_name: 'SOPORTE',
    status: i % 4 === 0 ? 'EN_PROCESO' : 'COMPLETADA',
    priority: 'media',
    created_at: '2026-12-05T14:00:00.000Z',
    completed_at: i % 4 === 0 ? null : '2026-12-08T17:15:00.000Z',
  }));

  const multiBuf = await generatePersonReportPdf(
    {
      ...basePersonReport,
      kpis: { received: 60, completed: 45, pending: 15, rejected: 0, resolutionRate: 75 },
      requests: sixtyRequests,
    },
    sampleIssuer
  );
  assertValidPdfBuffer(multiBuf);
  const pages = countPdfPages(multiBuf);
  assert.ok(pages >= 2, `Expected multi-page person PDF (>= 2 pages), got ${pages}`);
});
