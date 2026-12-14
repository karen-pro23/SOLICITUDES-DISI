const crypto = require('crypto');
const nodemailer = require('nodemailer');
const pool = require('../db/pool');
const config = require('../config/env');
const reportService = require('./report.service');
const reportPdfService = require('./reportPdf.service');
const { formatDateTimeInTimeZone } = require('../utils/reportDateRange.util');

const MAX_WHATSAPP_CHARS = 3400;
const MAX_PREVIEWS = 15;
const PREVIEW_TTL_MS = 60 * 60 * 1000; // 60 minutes
const DEFAULT_ETHEREAL_TIMEOUT_MS = 5000;

const EMAIL_REGEX = /^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]{2,}$/;
const HHMM_REGEX = /^(?:[01]\d|2[0-3]):[0-5]\d$/;

const STATUS_LABELS = {
  PENDIENTE: 'Pendiente',
  ASIGNADA: 'Asignada',
  EN_PROCESO: 'En Proceso',
  EN_PRUEBAS: 'En Pruebas',
  COMPLETADA: 'Completada',
  RECHAZADA: 'Rechazada',
};

const previewStore = new Map();

function createHttpError(status, message) {
  const err = new Error(message);
  err.status = status;
  return err;
}

function escapeHtml(value) {
  if (value === undefined || value === null) return '';
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function cleanSingleLine(value, maxLen = 120) {
  if (value === undefined || value === null) return '';
  const cleaned = String(value).replace(/\s+/g, ' ').trim();
  if (!cleaned) return '';
  if (cleaned.length <= maxLen) return cleaned;
  return `${cleaned.slice(0, maxLen - 1).trimEnd()}…`;
}

function getStatusLabel(status) {
  return STATUS_LABELS[status] || status || 'En gestión';
}

function isSmtpConfigured() {
  return Boolean(config.smtp && config.smtp.user && config.smtp.pass);
}

/**
 * Parses, validates, and deduplicates a comma/semicolon-separated list (or array) of emails.
 * Throws HTTP 400 if any token is not a valid email address.
 */
function parseRecipientEmails(raw) {
  if (raw === undefined || raw === null) {
    return [];
  }

  const tokens = (Array.isArray(raw) ? raw.join(',') : String(raw))
    .split(/[,;]+/)
    .map((entry) => entry.trim())
    .filter(Boolean);

  const seen = new Set();
  const result = [];

  for (const token of tokens) {
    if (!EMAIL_REGEX.test(token)) {
      throw createHttpError(400, `Dirección de correo electrónico inválida: ${token}`);
    }
    const lower = token.toLowerCase();
    if (!seen.has(lower)) {
      seen.add(lower);
      result.push(lower);
    }
  }

  return result;
}

function parseRecipientEmailsSafe(raw) {
  try {
    return parseRecipientEmails(raw);
  } catch (err) {
    return [];
  }
}

/**
 * Validates a 24-hour HH:MM string (00:00..23:59).
 */
function validateTimeHHMM(str, fieldLabel = 'horario') {
  if (typeof str !== 'string') {
    throw createHttpError(400, `El campo ${fieldLabel} debe tener el formato HH:MM (00:00 a 23:59)`);
  }
  const trimmed = str.trim();
  if (!HHMM_REGEX.test(trimmed)) {
    throw createHttpError(400, `El campo ${fieldLabel} debe tener el formato HH:MM (00:00 a 23:59)`);
  }
  return trimmed;
}

/**
 * Validates ISO weekday 1..7 (1 = Lunes .. 7 = Domingo).
 */
function validateWeeklyDay(value) {
  const str = String(value ?? '').trim();
  if (!/^[1-7]$/.test(str)) {
    throw createHttpError(400, 'El día semanal debe ser un número entero entre 1 (Lunes) y 7 (Domingo)');
  }
  return Number(str);
}

/**
 * Sanitizes a WhatsApp phone number keeping an optional leading '+' and digits.
 * Allows empty string.
 */
function sanitizeWhatsappPhone(raw) {
  if (raw === undefined || raw === null) return '';
  const trimmed = String(raw).trim();
  if (!trimmed) return '';
  const hasLeadingPlus = trimmed.startsWith('+');
  const digits = trimmed.replace(/\D/g, '');
  if (!digits) return '';
  return hasLeadingPlus ? `+${digits}` : digits;
}

function formatScopeLabel(appliedFilters = {}) {
  const parts = [];
  if (appliedFilters.requestTypeName) {
    parts.push(`Ámbito: ${appliedFilters.requestTypeName}`);
  }
  if (appliedFilters.areaName) {
    parts.push(`Área: ${appliedFilters.areaName}`);
  } else if (appliedFilters.areaId) {
    parts.push(`Área #${appliedFilters.areaId}`);
  }
  if (appliedFilters.systemName) {
    parts.push(`Sistema: ${appliedFilters.systemName}`);
  } else if (appliedFilters.systemId) {
    parts.push(`Sistema #${appliedFilters.systemId}`);
  } else if (appliedFilters.moduleName) {
    parts.push(`Módulo: ${appliedFilters.moduleName}`);
  } else if (appliedFilters.moduleId) {
    parts.push(`Módulo #${appliedFilters.moduleId}`);
  }
  return parts.length > 0 ? parts.join(' | ') : 'Oficina completa (todas las áreas y sistemas)';
}

function formatItemSystemArea(item = {}) {
  const sysPart = item.systemName
    ? (item.moduleName && item.moduleName !== item.systemName
      ? `${item.systemName} (${item.moduleName})`
      : item.systemName)
    : (item.moduleName || 'General');
  const areaPart = item.areaName || 'Sin área';
  return `${sysPart} / ${areaPart}`;
}

function mapDeliverySettingsRow(row = {}) {
  const recipients = row.recipients || '';
  const whatsappPhone = row.whatsapp_phone || '';
  const dailyEnabled = Boolean(row.daily_enabled);
  const dailyTime = row.daily_time || '17:00';
  const weeklyEnabled = Boolean(row.weekly_enabled);
  const weeklyDay = Number(row.weekly_day) || 5;
  const weeklyTime = row.weekly_time || '17:00';
  const lastDailySentDate = row.last_daily_sent_date || null;
  const lastWeeklySentKey = row.last_weekly_sent_key || null;
  const lastSentAt = row.last_sent_at || null;
  const lastError = row.last_error || null;
  const updatedBy = row.updated_by !== null && row.updated_by !== undefined ? Number(row.updated_by) : null;
  const updatedAt = row.updated_at || null;

  return {
    settings_id: 1,
    settingsId: 1,
    recipients,
    recipientList: parseRecipientEmailsSafe(recipients),
    whatsapp_phone: whatsappPhone,
    whatsappPhone,
    daily_enabled: dailyEnabled,
    dailyEnabled,
    daily_time: dailyTime,
    dailyTime,
    weekly_enabled: weeklyEnabled,
    weeklyEnabled,
    weekly_day: weeklyDay,
    weeklyDay,
    weekly_time: weeklyTime,
    weeklyTime,
    last_daily_sent_date: lastDailySentDate,
    lastDailySentDate,
    last_weekly_sent_key: lastWeeklySentKey,
    lastWeeklySentKey,
    last_sent_at: lastSentAt,
    lastSentAt,
    last_error: lastError,
    lastError,
    updated_by: updatedBy,
    updatedBy,
    updated_at: updatedAt,
    updatedAt,
    smtpConfigured: isSmtpConfigured(),
    smtpUser: config.smtp.user || null,
    smtpFrom: config.smtp.from,
    timeZone: config.appTimezone || 'America/Caracas',
  };
}

/**
 * Fetches singleton delivery settings row + runtime SMTP configuration status.
 */
async function getDeliverySettings(db = pool) {
  try {
    const result = await db.query(
      'SELECT * FROM report_delivery_settings WHERE settings_id = 1 LIMIT 1'
    );
    if (result.rows.length > 0) {
      return mapDeliverySettingsRow(result.rows[0]);
    }
    const inserted = await db.query(
      `INSERT INTO report_delivery_settings (settings_id)
       VALUES (1)
       ON CONFLICT (settings_id) DO UPDATE SET settings_id = EXCLUDED.settings_id
       RETURNING *`
    );
    return mapDeliverySettingsRow(inserted.rows[0] || {});
  } catch (err) {
    // Graceful fallback if migration 031 has not been executed yet
    if (err && err.code === '42P01') {
      return mapDeliverySettingsRow({});
    }
    throw err;
  }
}

/**
 * Validates and persists executive report delivery settings in singleton row 1.
 */
async function updateDeliverySettings(payload = {}, userId = null, db = pool) {
  const current = await getDeliverySettings(db);

  const rawRecipients = payload.recipients !== undefined ? payload.recipients : current.recipients;
  const recipientList = parseRecipientEmails(rawRecipients);
  const recipientsNormalized = recipientList.join(', ');

  const rawPhone = payload.whatsappPhone !== undefined
    ? payload.whatsappPhone
    : (payload.whatsapp_phone !== undefined ? payload.whatsapp_phone : current.whatsappPhone);
  const whatsappPhone = sanitizeWhatsappPhone(rawPhone);

  const dailyEnabled = payload.dailyEnabled !== undefined
    ? Boolean(payload.dailyEnabled)
    : (payload.daily_enabled !== undefined ? Boolean(payload.daily_enabled) : current.dailyEnabled);

  const rawDailyTime = payload.dailyTime !== undefined
    ? payload.dailyTime
    : (payload.daily_time !== undefined ? payload.daily_time : current.dailyTime);
  const dailyTime = validateTimeHHMM(rawDailyTime, 'dailyTime');

  const weeklyEnabled = payload.weeklyEnabled !== undefined
    ? Boolean(payload.weeklyEnabled)
    : (payload.weekly_enabled !== undefined ? Boolean(payload.weekly_enabled) : current.weeklyEnabled);

  const rawWeeklyDay = payload.weeklyDay !== undefined
    ? payload.weeklyDay
    : (payload.weekly_day !== undefined ? payload.weekly_day : current.weeklyDay);
  const weeklyDay = validateWeeklyDay(rawWeeklyDay);

  const rawWeeklyTime = payload.weeklyTime !== undefined
    ? payload.weeklyTime
    : (payload.weekly_time !== undefined ? payload.weekly_time : current.weeklyTime);
  const weeklyTime = validateTimeHHMM(rawWeeklyTime, 'weeklyTime');

  if ((dailyEnabled || weeklyEnabled) && recipientList.length === 0) {
    throw createHttpError(
      400,
      'Debe registrar al menos un correo destinatario válido para activar el envío automático'
    );
  }

  const parsedUserId = Number.isSafeInteger(Number(userId)) && Number(userId) > 0
    ? Number(userId)
    : null;

  const result = await db.query(
    `INSERT INTO report_delivery_settings (
       settings_id,
       recipients,
       whatsapp_phone,
       daily_enabled,
       daily_time,
       weekly_enabled,
       weekly_day,
       weekly_time,
       last_error,
       updated_by,
       updated_at
     )
     VALUES (1, $1, $2, $3, $4, $5, $6, $7, NULL, $8, now())
     ON CONFLICT (settings_id) DO UPDATE SET
       recipients = EXCLUDED.recipients,
       whatsapp_phone = EXCLUDED.whatsapp_phone,
       daily_enabled = EXCLUDED.daily_enabled,
       daily_time = EXCLUDED.daily_time,
       weekly_enabled = EXCLUDED.weekly_enabled,
       weekly_day = EXCLUDED.weekly_day,
       weekly_time = EXCLUDED.weekly_time,
       last_error = NULL,
       updated_by = EXCLUDED.updated_by,
       updated_at = now()
     RETURNING *`,
    [
      recipientsNormalized,
      whatsappPhone,
      dailyEnabled,
      dailyTime,
      weeklyEnabled,
      weeklyDay,
      weeklyTime,
      parsedUserId,
    ]
  );

  return mapDeliverySettingsRow(result.rows[0] || {});
}

/**
 * Builds crisp Spanish WhatsApp summary text capped at <= 3400 chars for wa.me URL safety.
 */
function buildWhatsappSummaryText(summary = {}) {
  const meta = summary?.meta || {};
  const kpis = summary?.kpis || {};
  const completedList = summary?.detailedRequests?.completed || [];
  const activeList = summary?.detailedRequests?.active || [];

  const periodTypeLabel = meta.periodTypeLabel || 'DIARIO';
  const periodLabel = meta.periodLabel || '—';
  const scopeLabel = formatScopeLabel(meta.appliedFilters);

  const headerLines = [
    '*REPORTE DE GESTIÓN — DEPARTAMENTO DE SISTEMAS*',
    `*Período (${periodTypeLabel}):* ${periodLabel}`,
    `*Alcance:* ${scopeLabel}`,
    '',
    '*Resumen Ejecutivo:*',
    `• Recibidas: *${kpis.received ?? 0}*`,
    `• Atendidas: *${kpis.completed ?? 0}*`,
    `• Pendientes: *${kpis.pending ?? 0}*`,
    `• Rechazadas: *${kpis.rejected ?? 0}*`,
    `• Tasa de resolución: *${kpis.resolutionRate ?? 0}%*`,
  ];

  const completedRows = completedList.map((item) => {
    const code = item.ticketCode || `#${item.requestId}`;
    const sysArea = formatItemSystemArea(item);
    const attendant = item.assignedToName || 'Sin asignar';
    const detail = cleanSingleLine(item.description, 68) || 'Sin descripción';
    const solution = cleanSingleLine(item.resolutionNote, 68);
    const solutionPart = solution ? ` | Solución: ${solution}` : '';
    return `• *${code}* [${sysArea}] — Atendió: ${attendant} | ${detail}${solutionPart}`;
  });

  const activeRows = activeList.map((item) => {
    const code = item.ticketCode || `#${item.requestId}`;
    const statusLabel = getStatusLabel(item.status);
    const areaPart = item.areaName || item.systemName || 'Sin área';
    const ownerPart = item.assignedToName || 'Sin asignar';
    const detail = cleanSingleLine(item.description, 75) || 'Sin descripción';
    return `• *${code}* [${statusLabel}] — ${areaPart} / ${ownerPart}: ${detail}`;
  });

  const section1Header = '\n\n*1. Solicitudes Atendidas:*';
  const section2Header = '\n\n*2. En Gestión / Pendientes:*';
  const emptyCompletedLine = '\n_Sin solicitudes finalizadas en este corte_';
  const emptyActiveLine = '\n_Sin solicitudes pendientes o en gestión en este corte_';

  const baseText = headerLines.join('\n');
  const fixedOverhead = baseText.length + section1Header.length + section2Header.length + 140;
  const availableChars = Math.max(400, MAX_WHATSAPP_CHARS - fixedOverhead);

  // Split budget proportionally while ensuring both sections show entries when both are populated
  const halfBudget = Math.floor(availableChars / 2);
  const rawActiveLen = activeRows.reduce((sum, line) => sum + line.length + 1, 0);
  const completedBudget = rawActiveLen < halfBudget
    ? availableChars - rawActiveLen
    : halfBudget + Math.floor(halfBudget * 0.15);

  const selectedCompleted = [];
  let usedCompletedChars = 0;
  for (let i = 0; i < completedRows.length; i += 1) {
    const line = completedRows[i];
    if (usedCompletedChars + line.length + 1 > completedBudget && selectedCompleted.length > 0) {
      break;
    }
    if (usedCompletedChars + line.length + 1 > availableChars) {
      break;
    }
    selectedCompleted.push(line);
    usedCompletedChars += line.length + 1;
  }

  const remainingForActive = Math.max(120, availableChars - usedCompletedChars);
  const selectedActive = [];
  let usedActiveChars = 0;
  for (let i = 0; i < activeRows.length; i += 1) {
    const line = activeRows[i];
    if (usedActiveChars + line.length + 1 > remainingForActive && selectedActive.length > 0) {
      break;
    }
    if (usedCompletedChars + usedActiveChars + line.length + 1 > availableChars) {
      break;
    }
    selectedActive.push(line);
    usedActiveChars += line.length + 1;
  }

  let section1Body = emptyCompletedLine;
  if (completedRows.length > 0) {
    const omittedCompleted = completedRows.length - selectedCompleted.length;
    const lines = [...selectedCompleted];
    if (omittedCompleted > 0) {
      lines.push(`_… y ${omittedCompleted} solicitud(es) atendida(s) adicional(es) en el PDF_`);
    }
    section1Body = `\n${lines.join('\n')}`;
  }

  let section2Body = emptyActiveLine;
  if (activeRows.length > 0) {
    const omittedActive = activeRows.length - selectedActive.length;
    const lines = [...selectedActive];
    if (omittedActive > 0) {
      lines.push(`_… y ${omittedActive} solicitud(es) en gestión adicional(es) en el PDF_`);
    }
    section2Body = `\n${lines.join('\n')}`;
  }

  let fullText = `${baseText}${section1Header}${section1Body}${section2Header}${section2Body}`;
  if (fullText.length > MAX_WHATSAPP_CHARS) {
    fullText = `${fullText.slice(0, MAX_WHATSAPP_CHARS - 1).trimEnd()}…`;
  }
  return fullText;
}

/**
 * Generates institutional table-based HTML email with inline CSS (Gmail/Outlook safe).
 * Escapes all dynamic strings via escapeHtml.
 */
function buildExecutiveEmailHtml(summary = {}) {
  const meta = summary?.meta || {};
  const kpis = summary?.kpis || {};
  const pendingByStatus = summary?.pendingByStatus || {};
  const completedList = summary?.detailedRequests?.completed || [];
  const activeList = summary?.detailedRequests?.active || [];
  const timeZone = meta.timeZone || config.appTimezone || 'America/Caracas';

  const periodTypeLabel = escapeHtml(meta.periodTypeLabel || 'DIARIO');
  const periodLabel = escapeHtml(meta.periodLabel || '—');
  const scopeLabel = escapeHtml(formatScopeLabel(meta.appliedFilters));
  const emittedLabel = escapeHtml(formatDateTimeInTimeZone(new Date(), timeZone));

  const completedRowsHtml = completedList.length === 0
    ? `<tr>
         <td colspan="6" style="padding:14px 12px;text-align:center;color:#64748B;font-style:italic;border-bottom:1px solid #E2E8F0;">
           No se finalizaron solicitudes en este período.
         </td>
       </tr>`
    : completedList.map((item, idx) => {
      const bg = idx % 2 === 1 ? '#F8FAFC' : '#FFFFFF';
      const code = escapeHtml(item.ticketCode || `#${item.requestId}`);
      const sysArea = escapeHtml(formatItemSystemArea(item));
      const owner = escapeHtml(item.assignedToName || 'Sin asignar');
      const desc = escapeHtml(cleanSingleLine(item.description, 160) || 'Sin descripción');
      const sol = escapeHtml(cleanSingleLine(item.resolutionNote, 160) || 'Finalizada');
      const closedTime = escapeHtml(
        item.completedAt ? (formatDateTimeInTimeZone(item.completedAt, timeZone) || '—') : '—'
      );
      return `<tr style="background-color:${bg};">
        <td style="padding:9px 10px;border-bottom:1px solid #E2E8F0;font-weight:700;color:#1E293B;white-space:nowrap;font-size:12px;">${code}</td>
        <td style="padding:9px 10px;border-bottom:1px solid #E2E8F0;color:#334155;font-size:12px;">${sysArea}</td>
        <td style="padding:9px 10px;border-bottom:1px solid #E2E8F0;color:#1E293B;font-size:12px;">${owner}</td>
        <td style="padding:9px 10px;border-bottom:1px solid #E2E8F0;color:#334155;font-size:12px;">${desc}</td>
        <td style="padding:9px 10px;border-bottom:1px solid #E2E8F0;color:#365B20;font-size:12px;background-color:#F6FBF0;">${sol}</td>
        <td style="padding:9px 10px;border-bottom:1px solid #E2E8F0;color:#475569;font-size:11px;white-space:nowrap;text-align:center;">${closedTime}</td>
      </tr>`;
    }).join('');

  const activeRowsHtml = activeList.length === 0
    ? `<tr>
         <td colspan="5" style="padding:14px 12px;text-align:center;color:#64748B;font-style:italic;border-bottom:1px solid #E2E8F0;">
           No hay solicitudes pendientes o en curso en este período.
         </td>
       </tr>`
    : activeList.map((item, idx) => {
      const bg = idx % 2 === 1 ? '#F8FAFC' : '#FFFFFF';
      const code = escapeHtml(item.ticketCode || `#${item.requestId}`);
      const sysArea = escapeHtml(formatItemSystemArea(item));
      const owner = escapeHtml(item.assignedToName || 'Sin asignar');
      const statusLabel = escapeHtml(getStatusLabel(item.status));
      const desc = escapeHtml(cleanSingleLine(item.description, 180) || 'Sin descripción');
      return `<tr style="background-color:${bg};">
        <td style="padding:9px 10px;border-bottom:1px solid #E2E8F0;font-weight:700;color:#1E293B;white-space:nowrap;font-size:12px;">${code}</td>
        <td style="padding:9px 10px;border-bottom:1px solid #E2E8F0;color:#334155;font-size:12px;">${sysArea}</td>
        <td style="padding:9px 10px;border-bottom:1px solid #E2E8F0;color:#1E293B;font-size:12px;">${owner}</td>
        <td style="padding:9px 10px;border-bottom:1px solid #E2E8F0;font-size:11px;font-weight:700;color:#92400E;white-space:nowrap;">${statusLabel}</td>
        <td style="padding:9px 10px;border-bottom:1px solid #E2E8F0;color:#334155;font-size:12px;">${desc}</td>
      </tr>`;
    }).join('');

  return `<!DOCTYPE html>
<html lang="es">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Reporte Ejecutivo ${periodTypeLabel}</title>
</head>
<body style="margin:0;padding:0;background-color:#F1F5F9;font-family:Arial,Helvetica,sans-serif;color:#0F172A;">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background-color:#F1F5F9;padding:20px 10px;">
    <tr>
      <td align="center">
        <table role="presentation" width="760" cellpadding="0" cellspacing="0" style="max-width:760px;width:100%;background-color:#FFFFFF;border:1px solid #CBD5E1;border-radius:8px;overflow:hidden;">
          <tr>
            <td style="background-color:#4E7E32;padding:20px 24px;color:#FFFFFF;">
              <div style="font-size:11px;font-weight:700;letter-spacing:0.8px;text-transform:uppercase;color:#EBF6DC;">
                Gobernación — Departamento de Sistemas
              </div>
              <div style="font-size:20px;font-weight:700;margin-top:4px;color:#FFFFFF;">
                Reporte Ejecutivo ${periodTypeLabel}
              </div>
              <div style="font-size:13px;margin-top:6px;color:#F1F8E9;">
                Período: <strong>${periodLabel}</strong> &nbsp;|&nbsp; Emitido: ${emittedLabel}
              </div>
            </td>
          </tr>
          <tr>
            <td style="background-color:#EBF6DC;padding:10px 24px;border-bottom:1px solid #C5E1A5;font-size:12px;color:#2E4F1B;">
              <strong>Alcance / Filtros:</strong> ${scopeLabel}
            </td>
          </tr>
          <tr>
            <td style="padding:20px 24px 10px 24px;">
              <table role="presentation" width="100%" cellpadding="0" cellspacing="0">
                <tr>
                  <td width="25%" style="padding:4px;">
                    <div style="border:1px solid #CBD5E1;border-top:3px solid #1D4ED8;border-radius:6px;padding:12px 8px;text-align:center;">
                      <div style="font-size:22px;font-weight:700;color:#1D4ED8;">${Number(kpis.received) || 0}</div>
                      <div style="font-size:11px;font-weight:700;color:#475569;margin-top:4px;">Recibidas</div>
                    </div>
                  </td>
                  <td width="25%" style="padding:4px;">
                    <div style="border:1px solid #CBD5E1;border-top:3px solid #4E7E32;border-radius:6px;padding:12px 8px;text-align:center;background-color:#FAFCF7;">
                      <div style="font-size:22px;font-weight:700;color:#4E7E32;">${Number(kpis.completed) || 0}</div>
                      <div style="font-size:11px;font-weight:700;color:#475569;margin-top:4px;">Atendidas</div>
                    </div>
                  </td>
                  <td width="25%" style="padding:4px;">
                    <div style="border:1px solid #CBD5E1;border-top:3px solid #B45309;border-radius:6px;padding:12px 8px;text-align:center;">
                      <div style="font-size:22px;font-weight:700;color:#B45309;">${Number(kpis.pending) || 0}</div>
                      <div style="font-size:11px;font-weight:700;color:#475569;margin-top:4px;">Pendientes por finalizar</div>
                    </div>
                  </td>
                  <td width="25%" style="padding:4px;">
                    <div style="border:1px solid #CBD5E1;border-top:3px solid #B91C1C;border-radius:6px;padding:12px 8px;text-align:center;">
                      <div style="font-size:22px;font-weight:700;color:#B91C1C;">${Number(kpis.rejected) || 0}</div>
                      <div style="font-size:11px;font-weight:700;color:#475569;margin-top:4px;">Rechazadas</div>
                    </div>
                  </td>
                </tr>
              </table>
              <div style="margin-top:8px;padding:8px 12px;background-color:#F8FAFC;border:1px solid #E2E8F0;border-radius:4px;font-size:12px;color:#475569;">
                <strong>Desglose de pendientes:</strong>
                Pendiente: ${Number(pendingByStatus.PENDIENTE) || 0} &nbsp;|&nbsp;
                Asignada: ${Number(pendingByStatus.ASIGNADA) || 0} &nbsp;|&nbsp;
                En Proceso: ${Number(pendingByStatus.EN_PROCESO) || 0} &nbsp;|&nbsp;
                En Pruebas: ${Number(pendingByStatus.EN_PRUEBAS) || 0}
                <span style="float:right;font-weight:700;color:#4E7E32;">Tasa de resolución: ${Number(kpis.resolutionRate) || 0}%</span>
              </div>
            </td>
          </tr>
          <tr>
            <td style="padding:14px 24px 8px 24px;">
              <div style="font-size:14px;font-weight:700;color:#2E4F1B;border-left:4px solid #4E7E32;padding-left:10px;margin-bottom:10px;">
                1. Solicitudes Atendidas en el Período (${completedList.length})
              </div>
              <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border:1px solid #CBD5E1;border-collapse:collapse;">
                <thead>
                  <tr style="background-color:#4E7E32;color:#FFFFFF;">
                    <th align="left" style="padding:8px 10px;font-size:11px;">Código</th>
                    <th align="left" style="padding:8px 10px;font-size:11px;">Sistema / Área</th>
                    <th align="left" style="padding:8px 10px;font-size:11px;">Responsable</th>
                    <th align="left" style="padding:8px 10px;font-size:11px;">Solicitud</th>
                    <th align="left" style="padding:8px 10px;font-size:11px;">Solución / Cierre</th>
                    <th align="center" style="padding:8px 10px;font-size:11px;">Hora</th>
                  </tr>
                </thead>
                <tbody>
                  ${completedRowsHtml}
                </tbody>
              </table>
            </td>
          </tr>
          <tr>
            <td style="padding:16px 24px 20px 24px;">
              <div style="font-size:14px;font-weight:700;color:#1E3A5F;border-left:4px solid #1E3A5F;padding-left:10px;margin-bottom:10px;">
                2. Solicitudes Recibidas / En Gestión (${activeList.length})
              </div>
              <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border:1px solid #CBD5E1;border-collapse:collapse;">
                <thead>
                  <tr style="background-color:#1E3A5F;color:#FFFFFF;">
                    <th align="left" style="padding:8px 10px;font-size:11px;">Código</th>
                    <th align="left" style="padding:8px 10px;font-size:11px;">Sistema / Área</th>
                    <th align="left" style="padding:8px 10px;font-size:11px;">Responsable</th>
                    <th align="left" style="padding:8px 10px;font-size:11px;">Estado</th>
                    <th align="left" style="padding:8px 10px;font-size:11px;">Descripción</th>
                  </tr>
                </thead>
                <tbody>
                  ${activeRowsHtml}
                </tbody>
              </table>
            </td>
          </tr>
          <tr>
            <td style="background-color:#EBF6DC;padding:14px 24px;border-top:1px solid #C5E1A5;font-size:12px;color:#2E4F1B;">
              <strong>Documento oficial adjunto:</strong> Se adjunta a este correo el <strong>Reporte Ejecutivo en formato PDF</strong> con el consolidado completo por sistema, área, rendimiento por colaborador y bloque de firmas institucionales.
            </td>
          </tr>
          <tr>
            <td style="background-color:#F8FAFC;padding:12px 24px;border-top:1px solid #E2E8F0;font-size:11px;color:#64748B;text-align:center;">
              Sistema de Gestión de Solicitudes — Departamento de Sistemas
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;
}

function pruneExpiredPreviews(nowMs = Date.now()) {
  for (const [id, entry] of previewStore.entries()) {
    const createdMs = Date.parse(entry.createdAt);
    if (Number.isNaN(createdMs) || nowMs - createdMs > PREVIEW_TTL_MS) {
      previewStore.delete(id);
    }
  }
}

function saveEmailPreview({ subject, recipients, html, pdfBuffer, filename }) {
  pruneExpiredPreviews();
  while (previewStore.size >= MAX_PREVIEWS) {
    const oldestKey = previewStore.keys().next().value;
    if (!oldestKey) break;
    previewStore.delete(oldestKey);
  }
  const previewId = crypto.randomUUID();
  const entry = {
    previewId,
    subject,
    recipients: [...recipients],
    html,
    pdfBuffer,
    filename,
    createdAt: new Date().toISOString(),
  };
  previewStore.set(previewId, entry);
  return entry;
}

function getStoredEmailPreview(previewId) {
  if (!previewId || typeof previewId !== 'string') return null;
  pruneExpiredPreviews();
  const entry = previewStore.get(previewId);
  if (!entry) return null;
  return {
    previewId: entry.previewId,
    subject: entry.subject,
    recipients: [...entry.recipients],
    html: entry.html,
    pdfBuffer: entry.pdfBuffer,
    filename: entry.filename,
    createdAt: entry.createdAt,
  };
}

function clearEmailPreviewStore() {
  previewStore.clear();
}

function buildSmtpTransportOptions() {
  const user = (config.smtp.user || '').trim();
  const host = (config.smtp.host || '').trim();
  const isGmail = user.toLowerCase().endsWith('@gmail.com') || host.toLowerCase() === 'smtp.gmail.com';
  const pass = isGmail
    ? (config.smtp.pass || '').replace(/\s+/g, '')
    : (config.smtp.pass || '');

  if (!host && user.toLowerCase().endsWith('@gmail.com')) {
    return {
      host: 'smtp.gmail.com',
      port: 465,
      secure: true,
      auth: { user, pass },
    };
  }

  if (!host) {
    throw createHttpError(
      400,
      'Falta configurar SMTP_HOST en las variables de entorno para el servidor de correo'
    );
  }

  return {
    host,
    port: config.smtp.port || 587,
    secure: Boolean(config.smtp.secure),
    auth: { user, pass },
  };
}

async function trySendEtherealWithTimeout(mailOptions, timeoutMs = DEFAULT_ETHEREAL_TIMEOUT_MS) {
  let timer = null;
  const timeoutPromise = new Promise((_, reject) => {
    timer = setTimeout(() => {
      reject(new Error('ETHEREAL_TIMEOUT'));
    }, timeoutMs);
    if (timer && typeof timer.unref === 'function') {
      timer.unref();
    }
  });

  const sendPromise = (async () => {
    const testAccount = await nodemailer.createTestAccount();
    const transporter = nodemailer.createTransport({
      host: testAccount.smtp.host,
      port: testAccount.smtp.port,
      secure: testAccount.smtp.secure,
      auth: {
        user: testAccount.user,
        pass: testAccount.pass,
      },
    });
    const info = await transporter.sendMail({
      ...mailOptions,
      from: config.smtp.from || `Departamento de Sistemas <${testAccount.user}>`,
    });
    const externalPreviewUrl = nodemailer.getTestMessageUrl(info) || null;
    return { info, externalPreviewUrl };
  })();

  try {
    return await Promise.race([sendPromise, timeoutPromise]);
  } finally {
    if (timer) {
      clearTimeout(timer);
    }
  }
}

/**
 * Generates Executive Report summary + PDF, stores a bounded local preview copy,
 * and sends via real SMTP (when configured) or resilient Ethereal / local preview fallback.
 */
async function sendExecutiveReportEmail(
  user,
  { period, date, areaId, moduleId, systemId, recipients } = {},
  deps = {}
) {
  const db = deps.db || pool;

  let recipientList = parseRecipientEmails(recipients);
  if (recipientList.length === 0) {
    const savedSettings = await getDeliverySettings(db);
    recipientList = parseRecipientEmails(savedSettings.recipients);
  }
  if (recipientList.length === 0) {
    throw createHttpError(400, 'Debe indicar al menos un correo destinatario válido');
  }

  const [summary, issuer] = await Promise.all([
    reportService.getExecutiveSummary(
      user,
      { period, date, areaId, moduleId, systemId },
      db
    ),
    reportService.getIssuerProfile(user, db),
  ]);

  const pdfBuffer = await reportPdfService.generateExecutiveReportPdf(summary, issuer);
  const filename = `reporte-ejecutivo-${summary.meta.fileSlug}.pdf`;
  const subject = `Reporte Ejecutivo ${summary.meta.periodTypeLabel} — Departamento de Sistemas (${summary.meta.periodLabel})`;
  const html = buildExecutiveEmailHtml(summary);
  const text = buildWhatsappSummaryText(summary);

  const previewEntry = saveEmailPreview({
    subject,
    recipients: recipientList,
    html,
    pdfBuffer,
    filename,
  });

  const mailOptions = {
    from: config.smtp.from,
    to: recipientList.join(', '),
    subject,
    text,
    html,
    attachments: [
      {
        filename,
        content: pdfBuffer,
        contentType: 'application/pdf',
      },
    ],
  };

  const smtpReady = deps.smtpConfiguredOverride !== undefined
    ? Boolean(deps.smtpConfiguredOverride)
    : isSmtpConfigured();

  if (smtpReady) {
    const transportOptions = deps.transportFactory
      ? { host: config.smtp.host || 'smtp.gmail.com', port: config.smtp.port || 465, secure: true }
      : buildSmtpTransportOptions();
    const createTransportFn = deps.transportFactory || nodemailer.createTransport;
    const transporter = createTransportFn(transportOptions);
    const info = await transporter.sendMail(mailOptions);

    return {
      sent: true,
      mode: 'smtp',
      recipients: recipientList,
      subject,
      filename,
      messageId: info?.messageId || null,
      previewId: previewEntry.previewId,
      externalPreviewUrl: null,
    };
  }

  // SMTP not configured: try 5s-bounded Ethereal preview, falling back seamlessly to local_preview
  if (!deps.skipEthereal) {
    try {
      const etherealTimeoutMs = deps.etherealTimeoutMs || DEFAULT_ETHEREAL_TIMEOUT_MS;
      const { info, externalPreviewUrl } = await trySendEtherealWithTimeout(mailOptions, etherealTimeoutMs);
      if (externalPreviewUrl) {
        return {
          sent: true,
          mode: 'ethereal_preview',
          recipients: recipientList,
          subject,
          filename,
          messageId: info?.messageId || null,
          previewId: previewEntry.previewId,
          externalPreviewUrl,
        };
      }
    } catch (err) {
      // Offline / firewall / timeout: fall through seamlessly to local_preview
    }
  }

  return {
    sent: true,
    mode: 'local_preview',
    recipients: recipientList,
    subject,
    filename,
    messageId: null,
    previewId: previewEntry.previewId,
    externalPreviewUrl: null,
  };
}

/**
 * Generates the WhatsApp text summary + stored destination phone for any reporting role.
 */
async function getWhatsappSummary(user, { period, date, areaId, moduleId, systemId } = {}, db = pool) {
  const [summary, settings] = await Promise.all([
    reportService.getExecutiveSummary(user, { period, date, areaId, moduleId, systemId }, db),
    getDeliverySettings(db),
  ]);

  return {
    text: buildWhatsappSummaryText(summary),
    whatsappPhone: settings.whatsappPhone || '',
    periodLabel: summary.meta.periodLabel,
  };
}

module.exports = {
  MAX_WHATSAPP_CHARS,
  MAX_PREVIEWS,
  PREVIEW_TTL_MS,
  escapeHtml,
  parseRecipientEmails,
  validateTimeHHMM,
  validateWeeklyDay,
  sanitizeWhatsappPhone,
  isSmtpConfigured,
  getDeliverySettings,
  updateDeliverySettings,
  buildWhatsappSummaryText,
  buildExecutiveEmailHtml,
  sendExecutiveReportEmail,
  getStoredEmailPreview,
  clearEmailPreviewStore,
  getWhatsappSummary,
};
