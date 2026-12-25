import assert from 'node:assert/strict';
import { test } from 'node:test';

// A time zone with daylight saving time, so that a day of 23 or 25 hours is covered too.
process.env.TZ = 'America/New_York';
const { fromPersian, HIJRI_YEARS, hijriOf, HOLIDAYS, holidaysOf, monthOf, persianOf } =
  await import('../plugins/calendar/main.js');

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

/** Every day of a Persian year, at noon. */
function* daysOf(year: number) {
  for (let date = fromPersian(year, 1, 1); persianOf(date).year === year;) {
    yield date;
    date = new Date(date.getFullYear(), date.getMonth(), date.getDate() + 1, 12);
  }
}

test('Persian dates convert both ways, in leap years too', () => {
  assert.equal(day(fromPersian(1405, 1, 1)), '2026-03-21');
  assert.equal(day(fromPersian(1403, 12, 30)), '2025-03-20');
  assert.equal(day(fromPersian(1404, 7, 1)), '2025-09-23');
  assert.equal(day(fromPersian(1405, 12, 29)), '2027-03-20');
  assert.throws(() => fromPersian(1404, 12, 30), /No Persian date/);
  for (const date of daysOf(1403)) {
    const { year, month, day: d } = persianOf(date);
    assert.equal(day(fromPersian(year, month, d)), day(date));
  }
});

test('1405 has the official holidays: 10 solar and 19 lunar, on 26 days', () => {
  const found = [...daysOf(1405)].flatMap((date) => {
    const names = holidaysOf(date);
    const { month, day: d } = persianOf(date);
    return names.length ? [`${month}/${d} ${names.join('+')}`] : [];
  });
  // «تعطیلات رسمی سال ۱۴۰۵», the Calendar Center of the University of Tehran.
  assert.deepEqual(found, [
    '1/1 nowruz+fitr',
    '1/2 nowruz+fitr',
    '1/3 nowruz',
    '1/4 nowruz',
    '1/12 republic',
    '1/13 sizdah',
    '1/25 sadiq',
    '3/6 adha',
    '3/14 khomeini+ghadir',
    '3/15 khordad',
    '4/3 tasua',
    '4/4 ashura',
    '5/13 arbaeen',
    '5/21 prophet',
    '5/22 reza',
    '5/30 askari',
    '6/8 mawlid',
    '8/22 fatima',
    '10/2 ali',
    '10/16 mabath',
    '11/4 shaban',
    '11/22 revolution',
    '12/9 aliMartyrdom',
    '12/19 fitr',
    '12/20 fitr',
    '12/29 oil',
  ]);
  for (const name of found.flatMap((line) => line.split(' ')[1]!.split('+'))) {
    assert.ok((HOLIDAYS as readonly string[]).includes(name), name);
  }
});

test('the Hijri date follows the official month starts, and is known only in years with them', () => {
  // 1 Dey 1405 is the 12th day of Rajab, which began on 20 Azar.
  assert.deepEqual(hijriOf(fromPersian(1405, 10, 1)), {
    year: 1448,
    month: 7,
    day: 12,
    length: 30,
  });
  assert.deepEqual(hijriOf(fromPersian(1405, 1, 1)), { year: 1447, month: 10, day: 1, length: 29 });
  // The last month of the data has no known end yet.
  assert.equal(hijriOf(fromPersian(1405, 12, 29))?.length, null);
  assert.equal(hijriOf(fromPersian(1404, 12, 29)), null);
  assert.equal(hijriOf(fromPersian(1406, 1, 1)), null);
  // Every month of the data is 29 or 30 days long, and every day of the year has a Hijri date.
  for (const [year, { starts }] of Object.entries(HIJRI_YEARS)) {
    for (const date of daysOf(Number(year))) {
      const hijri = hijriOf(date);
      assert.ok(hijri, day(date));
      if (hijri.length !== null) assert.ok([29, 30].includes(hijri.length), day(date));
    }
    assert.ok(starts.every(([, month], i) => i === 0 || month === (starts[i - 1]![1] % 12) + 1));
  }
});

test('years without official data have their solar holidays only', () => {
  const found = [...daysOf(1406)].flatMap((date) => holidaysOf(date));
  assert.deepEqual(found, [
    'nowruz',
    'nowruz',
    'nowruz',
    'nowruz',
    'republic',
    'sizdah',
    'khomeini',
    'khordad',
    'revolution',
    'oil',
  ]);
});
