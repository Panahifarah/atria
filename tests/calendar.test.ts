import assert from 'node:assert/strict';
import { test } from 'node:test';

// A time zone with daylight saving time, so that a day of 23 or 25 hours is covered too.
process.env.TZ = 'America/New_York';
const { monthOf } = await import('../plugins/calendar/main.js');

const day = (date: Date) =>
  `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
const month = (date: Date, calendar: string) => {
  const { first, next } = monthOf(date, calendar);
  return [day(first), day(next)];
};

test('months of the Persian calendar, leap years included', () => {
  // 1403 is a leap year, so its Esfand has 30 days. 1404 is not.
  assert.deepEqual(month(new Date(2025, 2, 20), 'persian'), ['2025-02-19', '2025-03-21']);
  assert.deepEqual(month(new Date(2026, 2, 1), 'persian'), ['2026-02-20', '2026-03-21']);
  // The new year starts on 1 Farvardin, also across the switch to summer time in March.
  assert.deepEqual(month(new Date(2026, 2, 21), 'persian'), ['2026-03-21', '2026-04-21']);
  assert.deepEqual(month(new Date(2026, 11, 20), 'persian'), ['2026-11-22', '2026-12-22']);
});

test('months of the Gregorian calendar', () => {
  assert.deepEqual(month(new Date(2024, 1, 10), 'gregory'), ['2024-02-01', '2024-03-01']);
  assert.deepEqual(month(new Date(2025, 1, 28), 'gregory'), ['2025-02-01', '2025-03-01']);
  assert.deepEqual(month(new Date(2026, 10, 1), 'gregory'), ['2026-11-01', '2026-12-01']);
  assert.deepEqual(month(new Date(2026, 11, 31), 'gregory'), ['2026-12-01', '2027-01-01']);
});
