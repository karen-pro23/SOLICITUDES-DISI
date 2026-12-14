const reportService = require('../services/report.service');
const reportPdfService = require('../services/reportPdf.service');
const reportDeliveryService = require('../services/reportDelivery.service');

function assertExecutiveUser(user) {
  if (!user || !reportService.EXECUTIVE_ROLES.includes(user.role)) {
    const err = new Error('No tiene permisos directivos para gestionar la entrega de reportes');
    err.status = 403;
    throw err;
  }
}

function sanitizeFilenameSegment(value, fallback = 'colaborador') {
  if (!value) return fallback;
  const cleaned = String(value)
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '');
  return cleaned || fallback;
}

function handleReportError(err, res, next) {
  if (err && err.status) {
    return res.status(err.status).json({ error: err.message });
  }
  return next(err);
}

async function getSummary(req, res, next) {
  try {
    const { period, date, areaId, moduleId, systemId } = req.query;
    const summary = await reportService.getExecutiveSummary(req.user, {
      period,
      date,
      areaId,
      moduleId,
      systemId,
    });
    return res.json(summary);
  } catch (err) {
    return handleReportError(err, res, next);
  }
}

async function getPersonReport(req, res, next) {
  try {
    const { period, date } = req.query;
    const report = await reportService.getPersonReport(req.user, req.params.userId, {
      period,
      date,
    });
    return res.json(report);
  } catch (err) {
    return handleReportError(err, res, next);
  }
}

async function downloadExecutivePdf(req, res, next) {
  try {
    const { period, date, areaId, moduleId, systemId } = req.query;
    const [summary, issuer] = await Promise.all([
      reportService.getExecutiveSummary(req.user, {
        period,
        date,
        areaId,
        moduleId,
        systemId,
      }),
      reportService.getIssuerProfile(req.user),
    ]);

    const pdfBuffer = await reportPdfService.generateExecutiveReportPdf(summary, issuer);
    const filename = `reporte-ejecutivo-${summary.meta.fileSlug}.pdf`;

    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    res.setHeader('Access-Control-Expose-Headers', 'Content-Disposition');
    res.setHeader('Content-Length', pdfBuffer.length);
    return res.send(pdfBuffer);
  } catch (err) {
    return handleReportError(err, res, next);
  }
}

async function downloadPersonPdf(req, res, next) {
  try {
    const { period, date } = req.query;
    const [personReport, issuer] = await Promise.all([
      reportService.getPersonReport(req.user, req.params.userId, {
        period,
        date,
      }),
      reportService.getIssuerProfile(req.user),
    ]);

    const pdfBuffer = await reportPdfService.generatePersonReportPdf(personReport, issuer);
    const safeUsername = sanitizeFilenameSegment(
      personReport.person.username || personReport.person.fullName,
      `usuario-${personReport.person.userId}`
    );
    const filename = `reporte-persona-${safeUsername}-${personReport.meta.fileSlug}.pdf`;

    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    res.setHeader('Access-Control-Expose-Headers', 'Content-Disposition');
    res.setHeader('Content-Length', pdfBuffer.length);
    return res.send(pdfBuffer);
  } catch (err) {
    return handleReportError(err, res, next);
  }
}

async function getWhatsappSummary(req, res, next) {
  try {
    const { period, date, areaId, moduleId, systemId } = req.query;
    const summaryPayload = await reportDeliveryService.getWhatsappSummary(req.user, {
      period,
      date,
      areaId,
      moduleId,
      systemId,
    });
    return res.json(summaryPayload);
  } catch (err) {
    return handleReportError(err, res, next);
  }
}

async function getDeliverySettings(req, res, next) {
  try {
    assertExecutiveUser(req.user);
    const settings = await reportDeliveryService.getDeliverySettings();
    return res.json(settings);
  } catch (err) {
    return handleReportError(err, res, next);
  }
}

async function updateDeliverySettings(req, res, next) {
  try {
    assertExecutiveUser(req.user);
    const updated = await reportDeliveryService.updateDeliverySettings(req.body || {}, req.user.userId);
    return res.json(updated);
  } catch (err) {
    return handleReportError(err, res, next);
  }
}

async function sendExecutiveEmail(req, res, next) {
  try {
    assertExecutiveUser(req.user);
    const { period, date, areaId, moduleId, systemId, recipients } = req.body || {};
    const result = await reportDeliveryService.sendExecutiveReportEmail(req.user, {
      period,
      date,
      areaId,
      moduleId,
      systemId,
      recipients,
    });
    return res.json(result);
  } catch (err) {
    return handleReportError(err, res, next);
  }
}

async function getEmailPreview(req, res, next) {
  try {
    assertExecutiveUser(req.user);
    const preview = reportDeliveryService.getStoredEmailPreview(req.params.previewId);
    if (!preview) {
      return res.status(404).json({ error: 'La vista previa del correo no existe o ha expirado' });
    }
    return res.json({
      previewId: preview.previewId,
      subject: preview.subject,
      recipients: preview.recipients,
      html: preview.html,
      filename: preview.filename,
      createdAt: preview.createdAt,
    });
  } catch (err) {
    return handleReportError(err, res, next);
  }
}

async function downloadEmailPreviewPdf(req, res, next) {
  try {
    assertExecutiveUser(req.user);
    const preview = reportDeliveryService.getStoredEmailPreview(req.params.previewId);
    if (!preview || !preview.pdfBuffer) {
      return res.status(404).json({ error: 'El archivo PDF de la vista previa no existe o ha expirado' });
    }
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="${preview.filename}"`);
    res.setHeader('Access-Control-Expose-Headers', 'Content-Disposition');
    res.setHeader('Content-Length', preview.pdfBuffer.length);
    return res.send(preview.pdfBuffer);
  } catch (err) {
    return handleReportError(err, res, next);
  }
}

module.exports = {
  getSummary,
  getPersonReport,
  downloadExecutivePdf,
  downloadPersonPdf,
  getWhatsappSummary,
  getDeliverySettings,
  updateDeliverySettings,
  sendExecutiveEmail,
  getEmailPreview,
  downloadEmailPreviewPdf,
  sanitizeFilenameSegment,
};
