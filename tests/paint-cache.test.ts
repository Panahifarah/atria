import assert from 'node:assert/strict';
import { test } from 'node:test';
import { cachedPaint, cachePaint, paintFrom } from '../src/core/paint.ts';
import { normalizeSettings } from '../src/core/settings.ts';

const items = new Map<string, string>();
Object.assign(globalThis, {
  localStorage: {
    getItem: (key: string) => items.get(key) ?? null,
    setItem: (key: string, value: string) => items.set(key, value),
  },
});
const cache = (value: string) => items.set('atria:paint', value);

test('the look of the last visit comes back as it was', () => {
  const paint = paintFrom(
    normalizeSettings({ theme: 'dark', background: { kind: 'color', color: '#101010' } }),
  );
  cachePaint(paint);
  assert.deepEqual(cachedPaint(), paint);
});

test('a missing or damaged look is not used', () => {
  items.clear();
  assert.equal(cachedPaint(), null);
  const valid = { theme: 'dark', kind: 'color', color: '#101010', luminance: 0.1, veil: 0 };
  for (const damaged of [
    '{',
    'null',
    '"dark"',
    '[]',
    JSON.stringify({ ...valid, theme: 'neon' }),
    JSON.stringify({ ...valid, kind: 'video' }),
    JSON.stringify({ ...valid, palette: 'autumn' }),
    JSON.stringify({ ...valid, accent: 'red; }' }),
    JSON.stringify({ ...valid, font: { mode: 'local', family: '' } }),
    JSON.stringify({ ...valid, font: { mode: 'local', family: 'Arial; }' } }),
    JSON.stringify({ ...valid, font: { mode: 'web', family: 'Inter' } }),
    JSON.stringify({ ...valid, color: 'red; }' }),
    JSON.stringify({ ...valid, luminance: 2 }),
    JSON.stringify({ ...valid, veil: '20' }),
    JSON.stringify({ theme: 'dark' }),
  ]) {
    cache(damaged);
    assert.equal(cachedPaint(), null, damaged);
  }
  cache(JSON.stringify({ ...valid, kind: 'default', luminance: null }));
  assert.notEqual(cachedPaint(), null, 'a background that follows the theme has no brightness');
});

test('a look cached before accents could be chosen is still used, with the first accent', () => {
  const older = { theme: 'dark', kind: 'color', color: '#101010', luminance: 0.1, veil: 0 };
  cache(JSON.stringify(older));
  assert.deepEqual(cachedPaint(), older);
  cache(JSON.stringify({ ...older, accent: 'teal' }));
  assert.equal(cachedPaint()?.accent, 'teal');
  for (const palette of ['winter', 'spring', 'summer']) {
    cache(JSON.stringify({ ...older, palette }));
    assert.equal(cachedPaint()?.palette, palette);
  }
  cache(JSON.stringify({ ...older, font: { mode: 'local', family: 'Inter' } }));
  assert.deepEqual(cachedPaint()?.font, { mode: 'local', family: 'Inter' });
});
