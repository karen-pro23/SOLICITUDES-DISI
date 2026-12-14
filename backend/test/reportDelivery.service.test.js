const test = require('node:test');
const assert = require('node:assert/strict');
const {
  MAX_WHATSAPP_CHARS,
  MAX_PREVIEWS,
  parseRecipientEmails,
  validateTimeHHMM,
  validateWeeklyDay,
  sanitizeWhatsappPhone,
  buildWhatsappSummaryText,
  buildExecutiveEmailHtml,
  sendExecutiveReportEmail,
  getStoredEmailPreview,
  clearEmailPreviewStore,
  updateDeliverySettings,
} = require('../src/services/reportDelivery.service');
const {
  evaluateDueSchedules,
  getNowLocalParts,
  tick,
  SMTP_MISSING_WARNING,
} = require('../src/services/reportScheduler.service');

test('parseRecipientEmails splits comma/semicolon lists, deduplicates, and rejects invalid addresses', () => {
  assert.deepEqual(parseRecipientEmails(''), []);
  assert.deepEqual(parseRecipientEmails(null), []);
  assert.deepEqual(
    parseRecipientEmails(' Director@gob.ve ; subdirector@gob.ve, DIRECTOR@gob.ve ,, sistemas@gob.ve '),
    ['director@gob.ve', 'subdirector@gob.ve', 'sistemas@gob.ve']
  );
  assert.deepEqual(
    parseRecipientEmails(['Jefe1@gob.ve', 'jefe2@gob.ve; jefe1@gob.ve']),
    ['jefe1@gob.ve', 'jefe2@gob.ve']
  );

  assert.throws(
    () => parseRecipientEmails('director@gob.ve, correo-invalido'),
    (err) => err.status === 400 && err.message.includes('correo-invalido')
  );
  assert.throws(
    () => parseRecipientEmails('sin-dominio@localhost'),
    (err) => err.status === 400
  );
});

test('validateTimeHHMM, validateWeeklyDay, and sanitizeWhatsappPhone enforce input formats', () => {
  assert.equal(validateTimeHHMM('00:00'), '00:00');
  assert.equal(validateTimeHHMM(' 17:00 '), '17:00');
  assert.equal(validateTimeHHMM('23:59'), '23:59');

  for (const invalidTime of ['24:00', '17:60', '7:00', '1700', '', null]) {
    assert.throws(
      () => validateTimeHHMM(invalidTime),
      (err) => err.status === 400
    );
  }

  assert.equal(validateWeeklyDay(1), 1);
  assert.equal(validateWeeklyDay('5'), 5);
  assert.equal(validateWeeklyDay(7), 7);
  for (const invalidDay of [0, 8, 'lunes', '']) {
    assert.throws(
      () => validateWeeklyDay(invalidDay),
      (err) => err.status === 400
    );
  }

  assert.equal(sanitizeWhatsappPhone('+58 (412) 555-1234'), '+584125551234');
  assert.equal(sanitizeWhatsappPhone('0414-123.45.67'), '04141234567');
  assert.equal(sanitizeWhatsappPhone('   '), '');
  assert.equal(sanitizeWhatsappPhone(null), '');
});

test('buildWhatsappSummaryText includes detailed completed and active requests and caps length <= 3400 chars', () => {
  const sampleSummary = {
    meta: {
      period: 'day',
      periodTypeLabel: 'DIARIO',
      periodLabel: '11/12/2026',
      appliedFilters: { areaName: 'DESARROLLO' },
    },
    kpis: { received: 4, completed: 2, pending: 2, rejected: 0, resolutionRate: 50 },
    detailedRequests: {
      completed: [
        {
          requestId: 10,
          ticketCode: 'SOL-2026-010',
          systemName: 'SIGES',
          moduleName: 'NÓMINA',
          areaName: 'DESARROLLO',
          assignedToName: 'Ana Pérez',
          description: 'Error al calcular deducción de seguro social',
          resolutionNote: 'Se corrigió parámetro porcentual en tabla base',
        },
      ],
      active: [
        {
          requestId: 11,
          ticketCode: 'SOL-2026-011',
          systemName: 'SUGES',
          areaName: 'DESARROLLO',
          assignedToName: 'Carlos Ruiz',
          status: 'EN_PROCESO',
          description: 'Generación de reporte consolidado trimestral',
        },
      ],
    },
  };

  const text = buildWhatsappSummaryText(sampleSummary);
  assert.ok(text.includes('*REPORTE DE GESTIÓN — DEPARTAMENTO DE SISTEMAS*'));
  assert.ok(text.includes('11/12/2026'));
  assert.ok(text.includes('Recibidas: *4*'));
  assert.ok(text.includes('Atendidas: *2*'));
  assert.ok(text.includes('*1. Solicitudes Atendidas:*'));
  assert.ok(text.includes('*SOL-2026-010*'));
  assert.ok(text.includes('Atendió: Ana Pérez'));
  assert.ok(text.includes('Solución: Se corrigió parámetro porcentual'));
  assert.ok(text.includes('*2. En Gestión / Pendientes:*'));
  assert.ok(text.includes('*SOL-2026-011* [En Proceso]'));

  // Empty lists message check
  const emptyText = buildWhatsappSummaryText({
    meta: { periodTypeLabel: 'DIARIO', periodLabel: '11/12/2026', appliedFilters: {} },
    kpis: { received: 0, completed: 0, pending: 0, rejected: 0, resolutionRate: 0 },
    detailedRequests: { completed: [], active: [] },
  });
  assert.ok(emptyText.includes('_Sin solicitudes finalizadas en este corte_'));

  // Length cap check on 90 completed + 90 active items
  const hugeSummary = {
    meta: { periodTypeLabel: 'SEMANAL', periodLabel: 'Semana del 07/12/2026 al 13/12/2026', appliedFilters: {} },
    kpis: { received: 180, completed: 90, pending: 90, rejected: 0, resolutionRate: 50 },
    detailedRequests: {
      completed: Array.from({ length: 90 }, (_, i) => ({
        requestId: i + 1,
        ticketCode: `SOL-2026-${100 + i}`,
        systemName: 'SIGES',
        moduleName: 'PRESUPUESTO',
        areaName: 'DESARROLLO',
        assignedToName: 'Colaborador de Sistemas',
        description: 'Descripción extensa de requerimiento operativo institucional para prueba de límite de caracteres',
        resolutionNote: 'Solución aplicada con actualización de procedimiento almacenado y validación funcional',
      })),
      active: Array.from({ length: 90 }, (_, i) => ({
        requestId: 500 + i,
        ticketCode: `SOL-2026-${500 + i}`,
        systemName: 'SUGES',
        areaName: 'SOPORTE TÉCNICO',
        assignedToName: 'Técnico Especialista',
        status: 'EN_PROCESO',
        description: 'Revisión técnica integral de conectividad y sincronización de servicios internos',
      })),
    },
  };

  const cappedText = buildWhatsappSummaryText(hugeSummary);
  assert.ok(
    cappedText.length <= MAX_WHATSAPP_CHARS,
    `Expected WhatsApp text length <= ${MAX_WHATSAPP_CHARS}, got ${cappedText.length}`
  );
  assert.ok(cappedText.includes('*1. Solicitudes Atendidas:*'));
  assert.ok(cappedText.includes('*2. En Gestión / Pendientes:*'));
  assert.ok(cappedText.includes('adicional(es) en el PDF'));
});

test('buildExecutiveEmailHtml renders institutional tables and escapes HTML characters safely', () => {
  const xssSummary = {
    meta: {
      periodTypeLabel: 'DIARIO',
      periodLabel: '11/12/2026',
      timeZone: 'America/Caracas',
      appliedFilters: { areaName: 'ÁREA <script>alert("xss")</script>' },
    },
    kpis: { received: 3, completed: 1, pending: 2, rejected: 0, resolutionRate: 33 },
    pendingByStatus: { PENDIENTE: 1, ASIGNADA: 0, EN_PROCESO: 1, EN_PRUEBAS: 0 },
    detailedRequests: {
      completed: [
        {
          requestId: 1,
          ticketCode: 'SOL-2026-001',
          systemName: 'SIGES & BIENES',
          areaName: 'DESARROLLO',
          assignedToName: 'Ana "Dev" <admin>',
          description: 'Falla con etiqueta <img src=x onerror=alert(1)>',
          resolutionNote: 'Resuelto usando filtro & validación > 0',
          completedAt: '2026-12-11T19:30:00.000Z',
        },
      ],
      active: [
        {
          requestId: 2,
          ticketCode: 'SOL-2026-002',
          systemName: 'CIRTA',
          areaName: 'SOPORTE',
          assignedToName: null,
          status: 'PENDIENTE',
          description: 'Pendiente revisión <iframe src="evil"></iframe>',
          createdAt: '2026-12-11T15:00:00.000Z',
        },
      ],
    },
  };

  const html = buildExecutiveEmailHtml(xssSummary);
  assert.ok(html.includes('#4E7E32'), 'Should use institutional pistachio header accent');
  assert.ok(html.includes('#EBF6DC'), 'Should use soft pistachio banner accent');
  assert.ok(html.includes('SOL-2026-001'));
  assert.ok(html.includes('SOL-2026-002'));
  assert.ok(html.includes('Reporte Ejecutivo en formato PDF'));

  // Verify zero unescaped XSS payloads
  assert.ok(!html.includes('<script>'));
  assert.ok(!html.includes('<img src=x'));
  assert.ok(!html.includes('<iframe'));
  assert.ok(html.includes('&lt;script&gt;alert(&quot;xss&quot;)&lt;/script&gt;'));
  assert.ok(html.includes('SIGES &amp; BIENES'));
  assert.ok(html.includes('&lt;img src=x onerror=alert(1)&gt;'));
});

test('evaluateDueSchedules and scheduler tick handle daily/weekly due windows and deduplication', async () => {
  const baseSettings = {
    recipients: 'director@gob.ve, subdirector@gob.ve',
    daily_enabled: true,
    daily_time: '17:00',
    weekly_enabled: true,
    weekly_day: 5, // Friday
    weekly_time: '17:30',
    last_daily_sent_date: null,
    last_weekly_sent_key: null,
  };

  // Before 17:00 on Friday -> neither due
  assert.deepEqual(
    evaluateDueSchedules(baseSettings, {
      ymd: '2026-12-11',
      hhmm: '16:59',
      isoWeekday: 5,
      weekKey: '2026-12-07',
    }),
    {
      dailyDue: false,
      weeklyDue: false,
      recipients: ['director@gob.ve', 'subdirector@gob.ve'],
    }
  );

  // At 17:10 on Friday -> daily due, weekly not yet due (17:30)
  const at1710 = evaluateDueSchedules(baseSettings, {
    ymd: '2026-12-11',
    hhmm: '17:10',
    isoWeekday: 5,
    weekKey: '2026-12-07',
  });
  assert.equal(at1710.dailyDue, true);
  assert.equal(at1710.weeklyDue, false);

  // At 17:35 on Friday with daily already sent today -> only weekly due
  const at1735 = evaluateDueSchedules(
    { ...baseSettings, last_daily_sent_date: '2026-12-11' },
    {
      ymd: '2026-12-11',
      hhmm: '17:35',
      isoWeekday: 5,
      weekKey: '2026-12-07',
    }
  );
  assert.equal(at1735.dailyDue, false);
  assert.equal(at1735.weeklyDue, true);

  // Both already sent for today / this week -> neither due
  const alreadySent = evaluateDueSchedules(
    {
      ...baseSettings,
      last_daily_sent_date: '2026-12-11',
      last_weekly_sent_key: '2026-12-07',
    },
    {
      ymd: '2026-12-11',
      hhmm: '18:00',
      isoWeekday: 5,
      weekKey: '2026-12-07',
    }
  );
  assert.equal(alreadySent.dailyDue, false);
  assert.equal(alreadySent.weeklyDue, false);

  // Verify getNowLocalParts ISO weekday & Monday weekKey calculation (2026-12-11 21:30Z = 17:30 America/Caracas Friday)
  const localParts = getNowLocalParts(new Date('2026-12-11T21:30:00.000Z'), 'America/Caracas');
  assert.deepEqual(localParts, {
    ymd: '2026-12-11',
    hhmm: '17:30',
    isoWeekday: 5,
    weekKey: '2026-12-07',
  });

  // Scheduler tick without SMTP configured records warning without dispatching fake previews
  const recordedUpdates = [];
  let sendCalled = 0;
  const noSmtpDb = {
    async query(sql, params) {
      if (sql.startsWith('SELECT * FROM report_delivery_settings')) {
        return {
          rows: [{
            settings_id: 1,
            recipients: 'director@gob.ve',
            daily_enabled: true,
            daily_time: '17:00',
            weekly_enabled: false,
            weekly_day: 5,
            weekly_time: '17:00',
            last_daily_sent_date: null,
            last_error: null,
          }],
        };
      }
      recordedUpdates.push({ sql, params });
      return { rows: [], rowCount: 1 };
    },
  };

  const noSmtpTick = await tick({
    db: noSmtpDb,
    now: new Date('2026-12-11T21:15:00.000Z'),
    smtpConfiguredOverride: false,
    sendFn: async () => { sendCalled += 1; },
  });
  assert.equal(noSmtpTick.skipped, 'smtp_not_configured');
  assert.equal(sendCalled, 0);
  assert.equal(recordedUpdates.length, 1);
  assert.equal(recordedUpdates[0].params[0], SMTP_MISSING_WARNING);
});

test('sendExecutiveReportEmail generates stored local PDF preview and supports SMTP transport', async () => {
  clearEmailPreviewStore();

  const mockDb = {
    async query(sql) {
      if (sql.includes('pending_pendiente')) {
        return {
          rows: [{
            received: 5,
            completed: 4,
            pending: 1,
            rejected: 0,
            pending_pendiente: 0,
            pending_asignada: 0,
            pending_en_proceso: 1,
            pending_en_pruebas: 0,
          }],
        };
      }
      if (sql.includes('AS resolution_note')) {
        return {
          rows: [{
            request_id: '77',
            ticket_code: 'SOL-2026-077',
            system_name: 'SIGES',
            module_name: 'CONTABILIDAD',
            area_name: 'DESARROLLO',
            assigned_to_name: 'Ana Pérez',
            created_by_name: 'Solicitante Demo',
            priority: 'alta',
            status: 'COMPLETADA',
            description: 'Cierre contable mensual',
            resolution_note: 'Asiento cuadrado y validado',
            created_at: '2026-12-11T13:00:00.000Z',
            completed_at: '2026-12-11T16:20:00.000Z',
          }],
        };
      }
      if (sql.includes('FROM users WHERE user_id = $1')) {
        return {
          rows: [{
            user_id: '1',
            full_name: 'Directora de Sistemas',
            username: 'directora',
            role: 'director',
            position: 'Directora General',
          }],
        };
      }
      return { rows: [] };
    },
  };

  // 1) Local preview mode (when SMTP is not configured)
  const previewResult = await sendExecutiveReportEmail(
    { userId: 1, role: 'director' },
    {
      period: 'day',
      date: '2026-12-11',
      recipients: 'directora@gob.ve; subdirector@gob.ve',
    },
    {
      db: mockDb,
      smtpConfiguredOverride: false,
      skipEthereal: true,
    }
  );

  assert.equal(previewResult.sent, true);
  assert.equal(previewResult.mode, 'local_preview');
  assert.deepEqual(previewResult.recipients, ['directora@gob.ve', 'subdirector@gob.ve']);
  assert.equal(previewResult.filename, 'reporte-ejecutivo-diario-2026-12-11.pdf');
  assert.ok(previewResult.previewId);

  const stored = getStoredEmailPreview(previewResult.previewId);
  assert.ok(stored, 'Expected preview entry in bounded store');
  assert.equal(stored.filename, 'reporte-ejecutivo-diario-2026-12-11.pdf');
  assert.ok(stored.html.includes('SOL-2026-077'));
  assert.ok(Buffer.isBuffer(stored.pdfBuffer));
  assert.equal(stored.pdfBuffer.subarray(0, 5).toString('ascii'), '%PDF-');

  // 2) Real SMTP mode with mock transport
  let capturedMail = null;
  const smtpResult = await sendExecutiveReportEmail(
    { userId: 1, role: 'director' },
    {
      period: 'day',
      date: '2026-12-11',
      recipients: 'directora@gob.ve',
    },
    {
      db: mockDb,
      smtpConfiguredOverride: true,
      transportFactory: () => ({
        async sendMail(mailOpts) {
          capturedMail = mailOpts;
          return { messageId: '<msg-123@sistemas.gob>' };
        },
      }),
    }
  );

  assert.equal(smtpResult.sent, true);
  assert.equal(smtpResult.mode, 'smtp');
  assert.equal(smtpResult.messageId, '<msg-123@sistemas.gob>');
  assert.ok(capturedMail);
  assert.equal(capturedMail.to, 'directora@gob.ve');
  assert.equal(capturedMail.attachments.length, 1);
  assert.equal(capturedMail.attachments[0].filename, 'reporte-ejecutivo-diario-2026-12-11.pdf');
  assert.equal(capturedMail.attachments[0].content.subarray(0, 5).toString('ascii'), '%PDF-');

  // 3) Verify MAX_PREVIEWS bounded eviction
  const createdIds = [];
  for (let i = 0; i < MAX_PREVIEWS + 3; i += 1) {
    // eslint-disable-next-line no-await-in-loop
    const res = await sendExecutiveReportEmail(
      { userId: 1, role: 'director' },
      { period: 'day', date: '2026-12-11', recipients: 'directora@gob.ve' },
      { db: mockDb, smtpConfiguredOverride: false, skipEthereal: true }
    );
    createdIds.push(res.previewId);
  }
  assert.equal(getStoredEmailPreview(createdIds[0]), null, 'Oldest preview should be evicted past MAX_PREVIEWS');
  assert.ok(getStoredEmailPreview(createdIds[createdIds.length - 1]), 'Newest preview must remain available');

  // 4) Verify updateDeliverySettings rejects enabling schedules without recipients
  await assert.rejects(
    () => updateDeliverySettings(
      { recipients: '', dailyEnabled: true, dailyTime: '17:00' },
      1,
      { async query() { return { rows: [{}] }; } }
    ),
    (err) => err.status === 400
  );
});
