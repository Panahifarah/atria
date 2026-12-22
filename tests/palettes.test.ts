import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  createPaletteFile,
  MAX_CUSTOM_PALETTES,
  normalizeCustomPalettes,
  PALETTE_FORMAT,
  PALETTE_VERSION,
  parsePaletteFile,
  type CustomPalette,
} from '../src/core/palettes.ts';
import { cachedPaint, cachePaint, paintFrom } from '../src/core/paint.ts';
import { normalizeSettings } from '../src/core/settings.ts';

const sampleColors = (dark: boolean) => ({
  ink: dark ? '#f4ebe4' : '#2f2018',
  inkSoft: dark ? '#c4aea0' : '#654f43',
  surface: dark ? '#261a14' : '#fcf8f5',
  surfaceSunk: dark ? '#35241c' : '#f2e8e0',
  line: dark ? '#543c30' : '#dcc9bc',
  onAccent: dark ? '#20140e' : '#ffffff',
  groundInk: dark ? '#faf3ed' : '#2f2018',
  groundInkSoft: dark ? '#e2cfc2' : '#4e382d',
  groundOnAccent: dark ? '#20140e' : '#ffffff',
  walls: {
    top: dark ? '#1f1510' : '#e4cfc0',
    right: dark ? '#2b1d16' : '#ecdbcf',
    bottom: dark ? '#36251c' : '#f4e7dd',
    left: dark ? '#241812' : '#dcc4b3',
  },
  sky: {
    day: [dark ? '#5a3822' : '#e6bc98', dark ? '#6e472d' : '#f8e3ce'] as [string, string],
    dawn: [dark ? '#583726' : '#e7c1a5', dark ? '#754a34' : '#fae4d4'] as [string, string],
    dusk: [dark ? '#543220' : '#e2b492', dark ? '#72442a' : '#f5d5bb'] as [string, string],
    night: [dark ? '#311d13' : '#d6b69d', dark ? '#4f301f' : '#ead4c1'] as [string, string],
  },
});

const autumn: CustomPalette = {
  id: 'autumn-leaf',
  name: 'Autumn leaf',
  light: sampleColors(false),
  dark: sampleColors(true),
};

test('a palette exports to JSON and imports back identically', async () => {
  const file = createPaletteFile(autumn);
  const parsed = parsePaletteFile(await file.text());
  assert.deepEqual(parsed, autumn);
});

test('untrusted or damaged palette files are refused', () => {
  const valid = { format: PALETTE_FORMAT, version: PALETTE_VERSION, ...autumn };
  assert.throws(() => parsePaletteFile('{'), /not an Atria palette/);
  assert.throws(
    () => parsePaletteFile(JSON.stringify({ ...valid, format: 'other' })),
    /not an Atria palette/,
  );
  assert.throws(() => parsePaletteFile(JSON.stringify({ ...valid, version: 99 })), /newer version/);
  for (const reserved of ['default', 'winter', 'spring', 'summer']) {
    assert.throws(
      () => parsePaletteFile(JSON.stringify({ ...valid, id: reserved })),
      /built-in palette/,
    );
  }
  for (const bad of [
    { ...valid, id: 'Bad ID!' },
    { ...valid, name: '   ' },
    { ...valid, light: { ...autumn.light, ink: 'red; }' } },
    { ...valid, dark: { ...autumn.dark, sky: { ...autumn.dark.sky, day: ['#111111'] } } },
    { ...valid, light: undefined },
  ]) {
    assert.throws(() => parsePaletteFile(JSON.stringify(bad)), /missing required colors|invalid/);
  }
});

test('custom palettes are normalized, deduplicated and capped in settings', () => {
  const settings = normalizeSettings({
    palette: 'autumn-leaf',
    customPalettes: [autumn, autumn, { id: 'broken' }, { ...autumn, id: 'winter' }],
  });
  assert.equal(settings.palette, 'autumn-leaf');
  assert.equal(settings.customPalettes.length, 1);

  // Removing the custom palette causes the active palette to fall back to default.
  assert.equal(
    normalizeSettings({ palette: 'autumn-leaf', customPalettes: [] }).palette,
    'default',
  );

  const many = Array.from({ length: MAX_CUSTOM_PALETTES + 5 }, (_, i) => ({
    ...autumn,
    id: `custom-${i}`,
    name: `Custom ${i}`,
  }));
  assert.equal(normalizeCustomPalettes(many).length, MAX_CUSTOM_PALETTES);
});

test('custom palettes survive the paint cache and reject damaged entries', () => {
  const items = new Map<string, string>();
  Object.assign(globalThis, {
    localStorage: {
      getItem: (key: string) => items.get(key) ?? null,
      setItem: (key: string, value: string) => items.set(key, value),
    },
  });

  const paint = paintFrom(normalizeSettings({ palette: 'autumn-leaf', customPalettes: [autumn] }));
  assert.deepEqual(paint.customPalette, autumn);
  cachePaint(paint);
  assert.deepEqual(cachedPaint(), paint);

  // Mismatched id or missing customPalette is refused.
  items.set('atria:paint', JSON.stringify({ ...paint, customPalette: undefined }));
  assert.equal(cachedPaint(), null);
  items.set(
    'atria:paint',
    JSON.stringify({ ...paint, customPalette: { ...autumn, id: 'other-id' } }),
  );
  assert.equal(cachedPaint(), null);
});
