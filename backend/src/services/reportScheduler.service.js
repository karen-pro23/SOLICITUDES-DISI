const pool = require('../db/pool');
const config = require('../config/env');
const {
  getDeliverySettings,
  parseRecipientEmails,
  isSmtpConfigured,
  sendExecutiveReportEmail,
} = require('./reportDelivery.service');

const SCHEDULER_INTERVAL_MS = 60 * 1000;

const SCHEDULER_SYSTEM_USER = {
  userId: null,
  role: 'director',
  fullName: 'Despacho Automático — Departamento de Sistemas',
  position: 'Reporte Ejecutivo Programado',
};

const SMTP_MISSING_WARNING =
  'Envío automático pendiente: configure las credenciales SMTP (SMTP_USER y SMTP_PASS) en el servidor.';

let schedulerTimer = null;
let initialKickTimer = null;
let isTickRunning = false;

function pad2(num) {
  return String(num).padStart(2, '0');
}

/**
 * Computes wall-clock { ymd, hhmm, isoWeekday (1=Mon..7=Sun), weekKey (Monday YYYY-MM-DD) }
 * in the configured IANA timezone.
 */
function getNowLocalParts(now = new Date(), timeZone = config.appTimezone || 'America/Caracas') {
  const formatter = new Intl.DateTimeFormat('en-US', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  });

  const map = {};
  for (const part of formatter.formatToParts(now)) {
    if (part.type !== 'literal') {
      map[part.type] = Number(part.value);
    }
  }

  const year = map.year;
  const month = map.month;
  const day = map.day;
  const hour = map.hour === 24 ? 0 : map.hour;
  const minute = map.minute;

  const ymd = `${year}-${pad2(month)}-${pad2(day)}`;
  const hhmm = `${pad2(hour)}:${pad2(minute)}`;

  const utcDow = new Date(Date.UTC(year, month - 1, day)).getUTCDay();
  const isoWeekday = utcDow === 0 ? 7 : utcDow;

  const mondayUtc = new Date(Date.UTC(year, month - 1, day - (isoWeekday - 1)));
  const weekKey = `${mondayUtc.getUTCFullYear()}-${pad2(mondayUtc.getUTCMonth() + 1)}-${pad2(mondayUtc.getUTCDate())}`;

  return {
    ymd,
    hhmm,
    isoWeekday,
    weekKey,
  };
}

function resolveRecipientsList(settings = {}) {
  if (Array.isArray(settings.recipientList) && settings.recipientList.length > 0) {
    return settings.recipientList;
  }
  try {
    return parseRecipientEmails(settings.recipients || '');
  } catch (err) {
    return [];
  }
}

/**
 * Pure schedule evaluation helper.
 * @param {object} settings - row from report_delivery_settings
 * @param {object} nowLocalParts - { ymd, hhmm, isoWeekday, weekKey }
 */
function evaluateDueSchedules(settings = {}, nowLocalParts = {}) {
  const recipients = resolveRecipientsList(settings);
  const hasRecipients = recipients.length > 0;

  const dailyEnabled = Boolean(settings.daily_enabled ?? settings.dailyEnabled);
  const dailyTime = String(settings.daily_time ?? settings.dailyTime ?? '17:00').trim();
  const lastDailySentDate = settings.last_daily_sent_date ?? settings.lastDailySentDate ?? null;

  const weeklyEnabled = Boolean(settings.weekly_enabled ?? settings.weeklyEnabled);
  const weeklyDay = Number(settings.weekly_day ?? settings.weeklyDay ?? 5);
  const weeklyTime = String(settings.weekly_time ?? settings.weeklyTime ?? '17:00').trim();
  const lastWeeklySentKey = settings.last_weekly_sent_key ?? settings.lastWeeklySentKey ?? null;

  const dailyDue = Boolean(
    dailyEnabled
      && hasRecipients
      && nowLocalParts.hhmm >= dailyTime
      && lastDailySentDate !== nowLocalParts.ymd
  );

  const weeklyDue = Boolean(
    weeklyEnabled
      && hasRecipients
      && Number(nowLocalParts.isoWeekday) === weeklyDay
      && nowLocalParts.hhmm >= weeklyTime
      && lastWeeklySentKey !== nowLocalParts.weekKey
  );

  return {
    dailyDue,
    weeklyDue,
    recipients,
  };
}

/**
 * Single scheduler tick: checks due daily/weekly schedules, atomically claims in DB,
 * and dispatches via real SMTP when configured.
 */
async function tick(deps = {}) {
  if (isTickRunning) {
    return { skipped: 'already_running' };
  }

  const db = deps.db || pool;
  const now = deps.now || new Date();
  const smtpReady = deps.smtpConfiguredOverride !== undefined
    ? Boolean(deps.smtpConfiguredOverride)
    : isSmtpConfigured();
  const sendFn = deps.sendFn || sendExecutiveReportEmail;

  isTickRunning = true;
  try {
    const checkTable = await db.query(
      'SELECT * FROM report_delivery_settings WHERE settings_id = 1 LIMIT 1'
    );
    if (checkTable.rows.length === 0) {
      return { skipped: 'no_settings_row' };
    }

    const settings = await getDeliverySettings(db);
    const nowParts = getNowLocalParts(now, config.appTimezone || 'America/Caracas');
    const { dailyDue, weeklyDue, recipients } = evaluateDueSchedules(settings, nowParts);

    if (!dailyDue && !weeklyDue) {
      return { dailySent: false, weeklySent: false };
    }

    if (!smtpReady) {
      if (settings.last_error !== SMTP_MISSING_WARNING) {
        await db.query(
          'UPDATE report_delivery_settings SET last_error = $1 WHERE settings_id = 1',
          [SMTP_MISSING_WARNING]
        );
      }
      return { skipped: 'smtp_not_configured', dailyDue, weeklyDue };
    }

    let dailySent = false;
    let weeklySent = false;

    if (dailyDue) {
      const claim = await db.query(
        `UPDATE report_delivery_settings
         SET last_daily_sent_date = $1
         WHERE settings_id = 1
           AND daily_enabled = TRUE
           AND (last_daily_sent_date IS DISTINCT FROM $1)
         RETURNING settings_id`,
        [nowParts.ymd]
      );

      if (claim.rowCount === 1) {
        try {
          await sendFn(
            SCHEDULER_SYSTEM_USER,
            { period: 'day', date: nowParts.ymd, recipients },
            { db, smtpConfiguredOverride: smtpReady, transportFactory: deps.transportFactory }
          );
          dailySent = true;
          await db.query(
            'UPDATE report_delivery_settings SET last_sent_at = now(), last_error = NULL WHERE settings_id = 1'
          );
        } catch (err) {
          const errMsg = `Error en envío diario (${nowParts.ymd}): ${err.message || 'Error desconocido'}`;
          await db.query(
            'UPDATE report_delivery_settings SET last_error = $1 WHERE settings_id = 1',
            [errMsg]
          );
        }
      }
    }

    if (weeklyDue) {
      const claim = await db.query(
        `UPDATE report_delivery_settings
         SET last_weekly_sent_key = $1
         WHERE settings_id = 1
           AND weekly_enabled = TRUE
           AND (last_weekly_sent_key IS DISTINCT FROM $1)
         RETURNING settings_id`,
        [nowParts.weekKey]
      );

      if (claim.rowCount === 1) {
        try {
          await sendFn(
            SCHEDULER_SYSTEM_USER,
            { period: 'week', date: nowParts.ymd, recipients },
            { db, smtpConfiguredOverride: smtpReady, transportFactory: deps.transportFactory }
          );
          weeklySent = true;
          await db.query(
            'UPDATE report_delivery_settings SET last_sent_at = now(), last_error = NULL WHERE settings_id = 1'
          );
        } catch (err) {
          const errMsg = `Error en envío semanal (${nowParts.weekKey}): ${err.message || 'Error desconocido'}`;
          await db.query(
            'UPDATE report_delivery_settings SET last_error = $1 WHERE settings_id = 1',
            [errMsg]
          );
        }
      }
    }

    return { dailySent, weeklySent };
  } catch (err) {
    // Table not migrated yet (42P01) or transient DB boot race: log only non-42P01 errors
    if (!err || err.code !== '42P01') {
      console.error('[ReportScheduler] Error en verificación programada:', err.message || err);
    }
    return { error: err?.message || 'scheduler_error' };
  } finally {
    isTickRunning = false;
  }
}

function startReportScheduler({ intervalMs = SCHEDULER_INTERVAL_MS } = {}) {
  if (schedulerTimer) {
    return schedulerTimer;
  }

  initialKickTimer = setTimeout(() => {
    tick().catch((err) => {
      console.error('[ReportScheduler] Error inicial:', err.message || err);
    });
  }, 5000);
  if (initialKickTimer && typeof initialKickTimer.unref === 'function') {
    initialKickTimer.unref();
  }

  schedulerTimer = setInterval(() => {
    tick().catch((err) => {
      console.error('[ReportScheduler] Error periódico:', err.message || err);
    });
  }, intervalMs);

  if (schedulerTimer && typeof schedulerTimer.unref === 'function') {
    schedulerTimer.unref();
  }

  return schedulerTimer;
}

function stopReportScheduler() {
  if (initialKickTimer) {
    clearTimeout(initialKickTimer);
    initialKickTimer = null;
  }
  if (schedulerTimer) {
    clearInterval(schedulerTimer);
    schedulerTimer = null;
  }
}

module.exports = {
  SCHEDULER_INTERVAL_MS,
  SMTP_MISSING_WARNING,
  getNowLocalParts,
  evaluateDueSchedules,
  tick,
  startReportScheduler,
  stopReportScheduler,
};
