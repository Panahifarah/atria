import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { chosenPlaces, dayOffset, PLACES } from '../plugins/clock/main.js';

const manifest = JSON.parse(readFileSync('plugins/clock/plugin.json', 'utf8'));

test('the names the widget shows are the ones its options show, in every language', () => {
  const settings = manifest.settings.filter(({ key }: { key: string }) => key.startsWith('place'));
  assert.equal(settings.length, 3);
  const named = (texts: Record<string, string>) =>
    Object.fromEntries(
      Object.entries(texts)
        .filter(([key]) => key.startsWith('place.'))
        .map(([key, name]) => [key.slice('place.'.length), name]),
    );
  for (const { key, options, default: initial } of settings) {
    assert.equal(initial, '', 'no place unless one is chosen');
    const en = Object.fromEntries(
      options.filter(({ value }: { value: string }) => value).map((o: any) => [o.value, o.label]),
    );
    assert.deepEqual(Object.keys(en), PLACES);
    assert.deepEqual(named(manifest.texts), en);
    for (const [language, translation] of Object.entries<any>(manifest.locales)) {
      const shown = { ...translation.settings[key].options };
      delete shown[''];
      assert.deepEqual(named(translation.texts), shown, language);
    }
  }
  for (const zone of PLACES) new Intl.DateTimeFormat('en', { timeZone: zone });
});

test('places are known ones, each once, in the order chosen', () => {
  assert.deepEqual(chosenPlaces({}), []);
  assert.deepEqual(chosenPlaces({ place1: 'Asia/Tokyo', place2: '', place3: 'Europe/London' }), [
    'Asia/Tokyo',
    'Europe/London',
  ]);
  assert.deepEqual(
    chosenPlaces({ place1: 'Mars/Olympus', place2: 'Asia/Tokyo', place3: 'Asia/Tokyo' }),
    ['Asia/Tokyo'],
  );
});

test('the day there is today, tomorrow or yesterday, also across a clock change', () => {
  // 22:30 in Tehran on 22 December is 04:00 the next day in Tokyo and 14:00 the same day in New York.
  const evening = new Date('2026-12-22T19:00:00Z');
  assert.equal(dayOffset(evening, 'Asia/Tokyo', 'Asia/Tehran'), 1);
  assert.equal(dayOffset(evening, 'America/New_York', 'Asia/Tehran'), 0);
  assert.equal(dayOffset(evening, 'Asia/Tehran', 'Asia/Tehran'), 0);
  // 01:00 in Berlin is still the evening before in Los Angeles.
  assert.equal(
    dayOffset(new Date('2026-12-22T00:00:00Z'), 'America/Los_Angeles', 'Europe/Berlin'),
    -1,
  );
  // Across the year's end.
  assert.equal(dayOffset(new Date('2026-12-31T20:00:00Z'), 'Pacific/Auckland', 'Europe/London'), 1);
  // Sydney is 10 hours ahead of UTC until 4 October 2026, then 11. Before the change, 13:30 UTC
  // is 23:30 the same day there, and 14:30 UTC is 00:30 the next day.
  assert.equal(dayOffset(new Date('2026-10-03T13:30:00Z'), 'Australia/Sydney', 'UTC'), 0);
  assert.equal(dayOffset(new Date('2026-10-03T14:30:00Z'), 'Australia/Sydney', 'UTC'), 1);
  // After the change, 13:30 UTC is already 00:30 the next day.
  assert.equal(dayOffset(new Date('2026-10-10T13:30:00Z'), 'Australia/Sydney', 'UTC'), 1);
});
