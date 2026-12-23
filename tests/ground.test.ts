import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import {
  contrastOf,
  GROUND_COLORS,
  GROUND_INK,
  groundColorsFor,
  hexLuminance,
  paintFrom,
  readableOn,
  relativeLuminance,
  resolveGround,
} from '../src/core/paint.ts';
import { ACCENTS, normalizeSettings } from '../src/core/settings.ts';

const tokens = readFileSync('src/ui/tokens.css', 'utf8');
const rules = [...tokens.matchAll(/([^{}]+)\{([^}]*)\}/g)].map(([, selector, body]) => ({
  selector: selector!.replace(/\/\*[\s\S]*?\*\//g, '').trim(),
  values: Object.fromEntries(
    [...body!.matchAll(/--([\w-]+):\s*(#[0-9a-f]{6})/gi)].map(([, name, value]) => [
      name!,
      value!.toLowerCase(),
    ]),
  ),
}));
const token = (selector: string, name: string) =>
  rules.find((rule) => rule.selector === selector && name in rule.values)?.values[name];
const lightInk = token(':root', 'ground-ink')!;
const darkInk = token(":root[data-ground='dark']", 'ground-ink')!;

const linear = (channel: number) =>
  channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
const relative = (hex: string) => {
  const channel = (start: number) => linear(parseInt(hex.slice(start, start + 2), 16) / 255);
  return 0.2126 * channel(1) + 0.7152 * channel(3) + 0.0722 * channel(5);
};
const contrast = (a: number, b: number) => (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);

test('the ink luminance constants match the ground inks in tokens.css', () => {
  assert.ok(lightInk && darkInk);
  assert.ok(Math.abs(relativeLuminance(lightInk) - relative(lightInk)) < 1e-12);
  assert.ok(Math.abs(relativeLuminance(darkInk) - relative(darkInk)) < 1e-12);
  assert.ok(Math.abs(GROUND_INK.light - relative(lightInk)) < 1e-12);
  assert.ok(Math.abs(GROUND_INK.dark - relative(darkInk)) < 1e-12);
});

test('relative luminance follows the WCAG formula', () => {
  assert.equal(relativeLuminance('#000000'), 0);
  assert.equal(relativeLuminance('#ffffff'), 1);
  assert.ok(Math.abs(relativeLuminance('#808080') - 0.21586050011389926) < 1e-12);
});

/** A grid through the whole color cube, and colors that sit on the edges. */
const COLORS = (() => {
  const colors = new Set([
    '#008cff',
    '#008cfa',
    '#808080',
    '#767676',
    '#777777',
    '#e8e4ee',
    '#2e4a66',
  ]);
  for (const extra of ['#101010', '#000000', '#ffffff', '#7f7f7f', '#787878', '#ff0000', '#00ff00'])
    colors.add(extra);
  for (let r = 0; r <= 255; r += 17)
    for (let g = 0; g <= 255; g += 17)
      for (let b = 0; b <= 255; b += 17)
        colors.add(`#${[r, g, b].map((value) => value.toString(16).padStart(2, '0')).join('')}`);
  return [...colors];
})();

/** The colors that something on the page or in a plugin uses directly on a solid background. */
function groundOn(color: string, accent: (typeof ACCENTS)[number]) {
  const paint = paintFrom(normalizeSettings({ accent, background: { kind: 'color', color } }));
  const ground = resolveGround(paint, 'light');
  const palette = GROUND_COLORS[ground];
  const derived = groundColorsFor(paint, ground);
  return {
    ground,
    derived,
    ink: derived['--ground-ink'] ?? palette.ink,
    inkSoft: derived['--ground-ink-soft'] ?? palette.inkSoft,
    accent: derived['--ground-accent'] ?? palette.accents[accent],
    onAccent: derived['--ground-on-accent'] ?? palette.onAccent,
  };
}

test('on any solid color, text reaches 4.5:1 and the accent 3:1, with every accent', () => {
  const short = [];
  for (const color of COLORS)
    for (const accent of ACCENTS) {
      const { ink, inkSoft, accent: mark, onAccent } = groundOn(color, accent);
      for (const [name, value, against, needed] of [
        ['ink', ink, color, 4.5],
        ['soft ink', inkSoft, color, 4.5],
        ['accent', mark, color, 3],
        ['text on the accent', onAccent, mark, 4.5],
      ] as const) {
        const measured = contrastOf(value, against);
        if (measured < needed)
          short.push(`${color} ${accent} ${name} ${value}: ${measured.toFixed(2)}`);
      }
    }
  assert.deepEqual(short.slice(0, 10), [], `${short.length} short`);
});

test('a color where everything already passed keeps the colors of tokens.css', () => {
  let passing = 0;
  for (const color of COLORS)
    for (const accent of ACCENTS) {
      // The ground the old cutoff chose, with the colors of tokens.css unchanged.
      const before = hexLuminance(color) > 0.5 ? 'light' : 'dark';
      const palette = GROUND_COLORS[before];
      const passed =
        contrastOf(palette.ink, color) >= 4.5 &&
        contrastOf(palette.inkSoft, color) >= 4.5 &&
        contrastOf(palette.accents[accent], color) >= 3 &&
        contrastOf(palette.onAccent, palette.accents[accent]) >= 4.5;
      if (!passed) continue;
      passing++;
      const { ground, derived } = groundOn(color, accent);
      assert.equal(ground, before, `${color} ${accent}: the ground changed`);
      assert.deepEqual(derived, {}, `${color} ${accent}: a passing color changed`);
    }
  assert.ok(passing > 1000, `the sample covered ${passing} passing combinations`);
});

test('only what falls short moves, and only as far as it must', () => {
  // On mid-gray neither ink of tokens.css passes; the light ground's ink darkens to just past 4.5:1.
  const gray = groundOn('#808080', 'indigo');
  assert.equal(gray.ground, 'light');
  assert.ok(gray.derived['--ground-ink'], 'the ink moves');
  const measured = contrastOf(gray.ink, '#808080');
  assert.ok(measured >= 4.5 && measured < 4.7, `just past 4.5:1, not all the way: ${measured}`);
  assert.match(gray.derived['--ground-line']!, /^rgb\(\d+ \d+ \d+ \/ 0\.22\)$/);
  // Nothing for the open sky or an image, which have their own checks.
  const sky = paintFrom(normalizeSettings({}));
  assert.deepEqual(groundColorsFor(sky, resolveGround(sky, 'light')), {});
  assert.equal(readableOn('#25213b', '#ffffff', 4.5, '#000000'), '#25213b');
});

test('the ground colors match tokens.css', () => {
  for (const ground of ['light', 'dark'] as const) {
    const selector = ground === 'light' ? ':root' : ":root[data-ground='dark']";
    const palette = GROUND_COLORS[ground];
    assert.equal(token(selector, 'ground-ink'), palette.ink);
    assert.equal(token(selector, 'ground-ink-soft'), palette.inkSoft);
    assert.equal(token(selector, 'ground-on-accent'), palette.onAccent);
    for (const accent of ACCENTS)
      assert.equal(token(selector, `ground-accent-${accent}`), palette.accents[accent], accent);
  }
});

test('a color where the old cutoff picked the failing ink now passes', () => {
  const color = '#008cff';
  assert.ok(hexLuminance(color) <= 0.5, 'the old cutoff chose the dark ground');
  const paint = paintFrom(normalizeSettings({ background: { kind: 'color', color } }));
  const ground = resolveGround(paint, 'light');
  assert.equal(ground, 'light');
  const ink = ground === 'light' ? relative(lightInk) : relative(darkInk);
  assert.ok(contrast(relative(color), ink) >= 4.5);
});
