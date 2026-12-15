const config = require('../config/env');

const VALID_PERIODS = new Set(['day', 'week', 'month']);

const SPANISH_MONTHS = [
  'Enero',
  'Febrero',
  'Marzo',
  'Abril',
  'Mayo',
  'Junio',
  'Julio',
  'Agosto',
  'Septiembre',
  'Octubre',
  'Noviembre',
  'Diciembre',
];

function createBadRequestError(message) {
  const err = new Error(message);
  err.status = 400;
  return err;
}

function pad2(num) {
  return String(num).padStart(2, '0');
}

function formatYmd({ year, month, day }) {
  return `${year}-${pad2(month)}-${pad2(day)}`;
}

function formatDmy({ year, month, day }) {
  return `${pad2(day)}/${pad2(month)}/${year}`;
}

function addCalendarDays({ year, month, day }, deltaDays) {
  const dt = new Date(Date.UTC(year, month - 1, day + deltaDays));
  return {
    year: dt.getUTCFullYear(),
    month: dt.getUTCMonth() + 1,
    day: dt.getUTCDate(),
  };
}

function validateTimeZone(timeZone) {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone }).format(new Date());
  } catch (err) {
    throw createBadRequestError(`Zona horaria inválida: ${timeZone}`);
  }
}

function parseDateParts(dateStr) {
  if (typeof dateStr !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(dateStr.trim())) {
    throw createBadRequestError('El parámetro date debe tener el formato válido YYYY-MM-DD');
  }

  const trimmed = dateStr.trim();
  const [yearStr, monthStr, dayStr] = trimmed.split('-');
  const year = Number(yearStr);
  const month = Number(monthStr);
  const day = Number(dayStr);

  if (month < 1 || month > 12 || day < 1 || day > 31) {
    throw createBadRequestError('La fecha indicada no es una fecha calendario válida');
  }

  const probe = new Date(Date.UTC(year, month - 1, day));
  if (
    probe.getUTCFullYear() !== year
    || probe.getUTCMonth() + 1 !== month
    || probe.getUTCDate() !== day
  ) {
    throw createBadRequestError('La fecha indicada no es una fecha calendario válida');
  }

  return { year, month, day };
}

function getZonedDateTimeParts(utcDate, timeZone) {
  const formatter = new Intl.DateTimeFormat('en-US', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  });

  const parts = formatter.formatToParts(utcDate);
  const map = {};
  for (const part of parts) {
    if (part.type !== 'literal') {
      map[part.type] = Number(part.value);
    }
  }

  return {
    year: map.year,
    month: map.month,
    day: map.day,
    hour: map.hour === 24 ? 0 : map.hour,
    minute: map.minute,
    second: map.second,
  };
}

function getTimeZoneOffsetMs(utcDate, timeZone) {
  const parts = getZonedDateTimeParts(utcDate, timeZone);
  const asUtcMs = Date.UTC(
    parts.year,
    parts.month - 1,
    parts.day,
    parts.hour,
    parts.minute,
    parts.second
  );
  const utcSecondsMs = Math.floor(utcDate.getTime() / 1000) * 1000;
  return asUtcMs - utcSecondsMs;
}

/**
 * Converts a local wall-clock midnight (YYYY-MM-DD 00:00:00) in the given IANA timezone
 * into its exact UTC Date instant.
 */
function localMidnightToUtc({ year, month, day }, timeZone) {
  const wallUtcMs = Date.UTC(year, month - 1, day, 0, 0, 0);
  const firstOffset = getTimeZoneOffsetMs(new Date(wallUtcMs), timeZone);
  let candidateMs = wallUtcMs - firstOffset;

  const secondOffset = getTimeZoneOffsetMs(new Date(candidateMs), timeZone);
  if (secondOffset !== firstOffset) {
    candidateMs = wallUtcMs - secondOffset;
  }

  return new Date(candidateMs);
}

function getTodayInTimeZone(timeZone = config.appTimezone || 'America/Caracas', now = new Date()) {
  validateTimeZone(timeZone);
  const parts = getZonedDateTimeParts(now, timeZone);
  return formatYmd({ year: parts.year, month: parts.month, day: parts.day });
}

function formatDateTimeInTimeZone(value, timeZone = config.appTimezone || 'America/Caracas') {
  if (!value) return '';
  const dt = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(dt.getTime())) return '';
  const parts = getZonedDateTimeParts(dt, timeZone);
  return `${formatDmy(parts)} ${pad2(parts.hour)}:${pad2(parts.minute)}`;
}

/**
 * Computes exact UTC bounds [start, end) and institutional Spanish labels
 * for a report period ('day' | 'week' | 'month') in the target timezone.
 */
function calculateReportDateRange({
  period,
  date,
  timeZone = config.appTimezone || 'America/Caracas',
  now = new Date(),
} = {}) {
  validateTimeZone(timeZone);

  const normalizedPeriod = period === undefined || period === null || period === ''
    ? 'day'
    : String(period).trim().toLowerCase();

  if (!VALID_PERIODS.has(normalizedPeriod)) {
    throw createBadRequestError('El parámetro period debe ser day, week o month');
  }

  const referenceDate = date === undefined || date === null || date === ''
    ? getTodayInTimeZone(timeZone, now)
    : String(date).trim();

  const refParts = parseDateParts(referenceDate);

  let startParts;
  let endParts;
  let periodTypeLabel;
  let periodLabel;
  let fileSlug;

  if (normalizedPeriod === 'day') {
    startParts = refParts;
    endParts = addCalendarDays(refParts, 1);
    periodTypeLabel = 'DIARIO';
    periodLabel = formatDmy(refParts);
    fileSlug = `diario-${formatYmd(refParts)}`;
  } else if (normalizedPeriod === 'week') {
    const dow = new Date(Date.UTC(refParts.year, refParts.month - 1, refParts.day)).getUTCDay();
    const daysFromMonday = (dow + 6) % 7;
    const monday = addCalendarDays(refParts, -daysFromMonday);
    const sunday = addCalendarDays(monday, 6);
    startParts = monday;
    endParts = addCalendarDays(monday, 7);
    periodTypeLabel = 'SEMANAL';
    periodLabel = `Semana del ${formatDmy(monday)} al ${formatDmy(sunday)}`;
    fileSlug = `semanal-${formatYmd(monday)}`;
  } else {
    startParts = { year: refParts.year, month: refParts.month, day: 1 };
    endParts = refParts.month === 12
      ? { year: refParts.year + 1, month: 1, day: 1 }
      : { year: refParts.year, month: refParts.month + 1, day: 1 };
    periodTypeLabel = 'MENSUAL';
    periodLabel = `${SPANISH_MONTHS[refParts.month - 1]} ${refParts.year}`;
    fileSlug = `mensual-${refParts.year}-${pad2(refParts.month)}`;
  }

  const start = localMidnightToUtc(startParts, timeZone);
  const end = localMidnightToUtc(endParts, timeZone);

  return {
    period: normalizedPeriod,
    periodTypeLabel,
    periodLabel,
    referenceDate: formatYmd(refParts),
    fileSlug,
    start,
    end,
    startIso: start.toISOString(),
    endIso: end.toISOString(),
    timeZone,
  };
}

module.exports = {
  VALID_PERIODS,
  SPANISH_MONTHS,
  parseDateParts,
  localMidnightToUtc,
  getTodayInTimeZone,
  formatDateTimeInTimeZone,
  calculateReportDateRange,
};
