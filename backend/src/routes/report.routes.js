const { Router } = require('express');
const { requireRole } = require('../middleware/auth.middleware');
const { REPORTING_ROLES, EXECUTIVE_ROLES } = require('../services/report.service');
const {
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
} = require('../controllers/report.controller');

const router = Router();

// Todos los endpoints de reportes ejecutivos requieren un rol directivo o de jefatura
router.use(requireRole(REPORTING_ROLES));

router.get('/summary', getSummary);
router.get('/executive-pdf', downloadExecutivePdf);
router.get('/whatsapp-summary', getWhatsappSummary);

// Gestión de entregas por correo y programación automática: exclusivo roles directivos
router.get('/delivery-settings', requireRole(EXECUTIVE_ROLES), getDeliverySettings);
router.put('/delivery-settings', requireRole(EXECUTIVE_ROLES), updateDeliverySettings);
router.post('/send-email', requireRole(EXECUTIVE_ROLES), sendExecutiveEmail);
router.get('/email-preview/:previewId', requireRole(EXECUTIVE_ROLES), getEmailPreview);
router.get('/email-preview/:previewId/pdf', requireRole(EXECUTIVE_ROLES), downloadEmailPreviewPdf);

router.get('/person/:userId', getPersonReport);
router.get('/person/:userId/pdf', downloadPersonPdf);

module.exports = router;
