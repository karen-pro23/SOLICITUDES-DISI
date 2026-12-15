const test = require('node:test');
const assert = require('node:assert/strict');
const {
  calculateReportDateRange,
  getTodayInTimeZone,
} = require('../src/utils/reportDateRange.util');

test('day period computes exact UTC boundaries for America/Caracas (UTC-4)', () => {
  const range = calculateReportDateRange({
    period: 'day',
    date: '2026-12-11',
    timeZone: 'America/Caracas',
  });

  assert.equal(range.period, 'day');
  assert.equal(range.periodTypeLabel, 'DIARIO');
  assert.equal(range.periodLabel, '11/12/2026');
  assert.equal(range.referenceDate, '2026-12-11');
  assert.equal(range.fileSlug, 'diario-2026-12-11');
  assert.equal(range.startIso, '2026-12-11T04:00:00.000Z');
  assert.equal(range.endIso, '2026-12-12T04:00:00.000Z');
  assert.equal(range.end.getTime() - range.start.getTime(), 24 * 60 * 60 * 1000);
});

test('defaults period to day and date to current local date in configured timezone', () => {
  // 2026-12-12T02:30:00Z is still 2026-12-11 22:30 in America/Caracas (UTC-4)
  const now = new Date('2026-12-12T02:30:00.000Z');
  assert.equal(getTodayInTimeZone('America/Caracas', now), '2026-12-11');

  const range = calculateReportDateRange({
    timeZone: 'America/Caracas',
    now,
  });

  assert.equal(range.period, 'day');
  assert.equal(range.referenceDate, '2026-12-11');
  assert.equal(range.startIso, '2026-12-11T04:00:00.000Z');
  assert.equal(range.endIso, '2026-12-12T04:00:00.000Z');
});

test('week period calculates Monday-Sunday ISO week including Sunday and year rollover boundaries', () => {
  // Friday 2026-12-11 -> Monday 2026-12-07 to Sunday 2026-12-13
  const midWeek = calculateReportDateRange({
    period: 'week',
    date: '2026-12-11',
    timeZone: 'America/Caracas',
  });
  assert.equal(midWeek.periodTypeLabel, 'SEMANAL');
  assert.equal(midWeek.periodLabel, 'Semana del 07/12/2026 al 13/12/2026');
  assert.equal(midWeek.fileSlug, 'semanal-2026-12-07');
  assert.equal(midWeek.startIso, '2026-12-07T04:00:00.000Z');
  assert.equal(midWeek.endIso, '2026-12-14T04:00:00.000Z');

  // Sunday 2026-12-13 belongs to the SAME week (Monday 2026-12-07)
  const sunday = calculateReportDateRange({
    period: 'week',
    date: '2026-12-13',
    timeZone: 'America/Caracas',
  });
  assert.equal(sunday.startIso, midWeek.startIso);
  assert.equal(sunday.endIso, midWeek.endIso);
  assert.equal(sunday.fileSlug, 'semanal-2026-12-07');

  // Monday 2026-12-07 is the start of the same week
  const monday = calculateReportDateRange({
    period: 'week',
    date: '2026-12-07',
    timeZone: 'America/Caracas',
  });
  assert.equal(monday.startIso, midWeek.startIso);
  assert.equal(monday.endIso, midWeek.endIso);

  // Year rollover: Wednesday 2025-12-31 -> Monday 2025-12-29 to Sunday 2026-01-04
  const rollover = calculateReportDateRange({
    period: 'week',
    date: '2025-12-31',
    timeZone: 'America/Caracas',
  });
  assert.equal(rollover.periodLabel, 'Semana del 29/12/2025 al 04/01/2026');
  assert.equal(rollover.fileSlug, 'semanal-2025-12-29');
  assert.equal(rollover.startIso, '2025-12-29T04:00:00.000Z');
  assert.equal(rollover.endIso, '2026-01-05T04:00:00.000Z');
});

test('month period handles December year rollover and leap vs non-leap February', () => {
  const dec = calculateReportDateRange({
    period: 'month',
    date: '2026-12-11',
    timeZone: 'America/Caracas',
  });
  assert.equal(dec.periodTypeLabel, 'MENSUAL');
  assert.equal(dec.periodLabel, 'Diciembre 2026');
  assert.equal(dec.fileSlug, 'mensual-2026-12');
  assert.equal(dec.startIso, '2026-12-01T04:00:00.000Z');
  assert.equal(dec.endIso, '2027-01-01T04:00:00.000Z');

  // Leap year February 2024 (29 days)
  const leapFeb = calculateReportDateRange({
    period: 'month',
    date: '2024-02-29',
    timeZone: 'America/Caracas',
  });
  assert.equal(leapFeb.periodLabel, 'Febrero 2024');
  assert.equal(leapFeb.fileSlug, 'mensual-2024-02');
  assert.equal(leapFeb.startIso, '2024-02-01T04:00:00.000Z');
  assert.equal(leapFeb.endIso, '2024-03-01T04:00:00.000Z');
  assert.equal(leapFeb.end.getTime() - leapFeb.start.getTime(), 29 * 24 * 60 * 60 * 1000);

  // Non-leap February 2026 (28 days)
  const normalFeb = calculateReportDateRange({
    period: 'month',
    date: '2026-02-15',
    timeZone: 'America/Caracas',
  });
  assert.equal(normalFeb.end.getTime() - normalFeb.start.getTime(), 28 * 24 * 60 * 60 * 1000);
});

test('handles DST timezone offsets accurately', () => {
  // America/New_York springs forward on 2026-03-08 (23-hour day)
  const dstDay = calculateReportDateRange({
    period: 'day',
    date: '2026-03-08',
    timeZone: 'America/New_York',
  });
  assert.equal(dstDay.startIso, '2026-03-08T05:00:00.000Z');
  assert.equal(dstDay.endIso, '2026-03-09T04:00:00.000Z');
  assert.equal(dstDay.end.getTime() - dstDay.start.getTime(), 23 * 60 * 60 * 1000);
});

test('rejects invalid period, malformed date, impossible calendar date, and invalid timezone with status 400', () => {
  assert.throws(
    () => calculateReportDateRange({ period: 'quarter', date: '2026-12-11' }),
    (err) => err.status === 400
  );

  assert.throws(
    () => calculateReportDateRange({ period: 'day', date: '11/12/2026' }),
    (err) => err.status === 400
  );

  assert.throws(
    () => calculateReportDateRange({ period: 'day', date: '2026-02-29' }),
    (err) => err.status === 400
  );

  assert.throws(
    () => calculateReportDateRange({ period: 'day', date: '2026-13-01' }),
    (err) => err.status === 400
  );

  assert.throws(
    () => calculateReportDateRange({ period: 'day', date: '2026-12-11', timeZone: 'Invalid/Zone' }),
    (err) => err.status === 400
  );
});
