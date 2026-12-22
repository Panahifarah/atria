import assert from 'node:assert/strict';
import { test } from 'node:test';
import { canonicalJson, sameJson } from '../src/core/json.ts';
import { fontStack, paintFrom, phaseAt, resolveGround, resolveScheme } from '../src/core/paint.ts';
import { DEFAULT_SETTINGS, normalizeSettings } from '../src/core/settings.ts';

test('missing or unusable settings become the defaults', () => {
  for (const stored of [undefined, null, 'x', [], {}]) {
    assert.deepEqual(normalizeSettings(stored), DEFAULT_SETTINGS);
  }
});

test('one damaged field does not affect the others', () => {
  const settings = normalizeSettings({
    theme: 'dark',
    search: { engine: 'altavista', newTab: true },
    background: { kind: 'color', color: 'red; }', veil: 500, position: { x: 0 } },
  });
  assert.equal(settings.theme, 'dark');
  assert.equal(settings.search.engine, 'browser');
  assert.equal(settings.search.newTab, true);
  assert.equal(settings.background.kind, 'color');
  assert.equal(settings.background.color, DEFAULT_SETTINGS.background.color);
  assert.equal(settings.background.veil, 90);
  assert.deepEqual(settings.background.position, { x: 0, y: 50 });
});

test('choices that depend on missing data fall back', () => {
  assert.equal(normalizeSettings({ background: { kind: 'image' } }).background.kind, 'default');
  assert.equal(normalizeSettings({ search: { engine: 'custom' } }).search.engine, 'browser');
});

test('ink follows the background, not the theme', () => {
  const paint = (background: object) => paintFrom(normalizeSettings({ background }));
  const black = paint({ kind: 'color', color: '#000000' });
  assert.equal(resolveGround(black, 'light'), 'dark');
  assert.equal(resolveGround(paint({ kind: 'color', color: '#ffffff' }), 'dark'), 'light');
  assert.equal(resolveGround(paint({ kind: 'default' }), 'dark'), 'dark');
  const image = { kind: 'image', imageId: 'a', imageLuminance: 0.3 };
  assert.equal(resolveGround(paint({ ...image, veil: 0 }), 'light'), 'dark');
  assert.equal(resolveGround(paint({ ...image, veil: 80 }), 'light'), 'light');
});

test('scheme and phase', () => {
  assert.equal(resolveScheme('system', true), 'dark');
  assert.equal(resolveScheme('light', true), 'light');
  assert.deepEqual([0, 5, 8, 17, 21].map(phaseAt), ['night', 'dawn', 'day', 'dusk', 'night']);
});

test('JSON comparison ignores key order but not list order', () => {
  assert.ok(sameJson({ a: 1, b: { c: 2, d: 3 } }, { b: { d: 3, c: 2 }, a: 1 }));
  assert.ok(!sameJson([1, 2], [2, 1]));
  assert.equal(canonicalJson(undefined), '');
});

test('the accent is one of those tested, and is part of the look', () => {
  assert.equal(DEFAULT_SETTINGS.accent, 'indigo');
  assert.equal(normalizeSettings({ accent: 'violet' }).accent, 'violet');
  for (const accent of ['red', '#ff0000', 3, null])
    assert.equal(normalizeSettings({ accent }).accent, 'indigo', String(accent));
  assert.equal(paintFrom(normalizeSettings({ accent: 'amber' })).accent, 'amber');
});

test('the palette is one of those tested, and is part of the look', () => {
  assert.equal(DEFAULT_SETTINGS.palette, 'default');
  for (const palette of ['winter', 'spring', 'summer'] as const) {
    assert.equal(normalizeSettings({ palette }).palette, palette);
    assert.equal(paintFrom(normalizeSettings({ palette })).palette, palette);
  }
  for (const palette of ['autumn', 'blue', 3, null])
    assert.equal(normalizeSettings({ palette }).palette, 'default', String(palette));
});

test('font choices are validated and turn into a safe CSS font stack', () => {
  assert.deepEqual(DEFAULT_SETTINGS.font, { mode: 'default', family: '' });
  assert.equal(fontStack(DEFAULT_SETTINGS.font), null);
  assert.equal(fontStack({ mode: 'system', family: '' }), 'system-ui, sans-serif');
  assert.equal(
    fontStack({ mode: 'local', family: 'IRANSans' }),
    `"IRANSans", 'Jost', 'Vazirmatn', system-ui, sans-serif`,
  );

  // Local mode without a valid font name falls back to default.
  assert.equal(normalizeSettings({ font: { mode: 'local', family: '' } }).font.mode, 'default');
  assert.equal(
    normalizeSettings({ font: { mode: 'local', family: 'Arial; color: red' } }).font.mode,
    'default',
  );
  assert.deepEqual(normalizeSettings({ font: { mode: 'local', family: '  Vazir  ' } }).font, {
    mode: 'local',
    family: 'Vazir',
  });
});
