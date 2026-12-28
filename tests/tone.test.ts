import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import {
  contrastOf,
  GROUND_COLORS,
  groundColorsFor,
  IMAGE_SURFACE,
  PANEL_COLORS,
  paintFrom,
  paletteOf,
  resolveGround,
} from '../src/core/paint.ts';
import { normalizeSettings } from '../src/core/settings.ts';
import { tinted, TONES, type Tint } from '../src/core/tone.ts';

const tokens = readFileSync('src/ui/tokens.css', 'utf8');
const SCHEMES = ['light', 'dark'] as const;
const TINTS: Exclude<Tint, null>[] = ['gray', ...Array(360).keys()];
/** The value of a token in the first rule for this theme that has it. */
const token = (scheme: 'light' | 'dark', name: string) => {
  const selector = scheme === 'light' ? ':root {' : ":root[data-scheme='dark'] {";
  for (let at = tokens.indexOf(selector); at >= 0; at = tokens.indexOf(selector, at + 1)) {
    const rule = tokens.slice(at, tokens.indexOf('}', at));
    const found = new RegExp(`\\s${name}: (#[0-9a-f]{6});`).exec(rule);
    if (found) return found[1]!;
  }
  throw new Error(`${name} is not in tokens.css for ${scheme}`);
};
const paint = (background: object) => paintFrom(normalizeSettings({ background }));

test('the panel colors match tokens.css', () => {
  for (const scheme of SCHEMES)
    for (const [name, value] of Object.entries(PANEL_COLORS[scheme]))
      assert.equal(value, token(scheme, name), `${scheme} ${name}`);
});

test('violet is the default, changes nothing, and is what the open sky keeps', () => {
  assert.equal(tinted('#231f3a', null), '#231f3a');
  assert.equal(normalizeSettings({}).background.tone, 'violet');
  assert.ok(!('tint' in paint({ kind: 'color' })));
  for (const tone of TONES) assert.ok(!('tint' in paint({ kind: 'default', tone })), tone);
  const plain = paint({ kind: 'color' });
  for (const scheme of SCHEMES) assert.equal(paletteOf(plain, scheme), GROUND_COLORS[scheme]);
});

test('an image and a color take the tone, and the custom one its hue', () => {
  assert.equal(paint({ kind: 'image', imageId: 'x', tone: 'blue' }).tint, 242);
  assert.equal(paint({ kind: 'color', tone: 'gray' }).tint, 'gray');
  assert.equal(paint({ kind: 'color', tone: 'custom', toneHue: 0 }).tint, 0);
  const damaged = normalizeSettings({ background: { tone: 'plaid', toneHue: 999 } }).background;
  assert.equal(damaged.tone, 'violet');
  assert.ok(damaged.toneHue >= 0 && damaged.toneHue < 360);
});

test('on the panels, text, accents and errors read in every hue', () => {
  const accents = ['indigo', 'teal', 'green', 'amber', 'violet'];
  for (const scheme of SCHEMES)
    for (const tint of TINTS) {
      const color = (name: keyof typeof PANEL_COLORS.light) =>
        tinted(PANEL_COLORS[scheme][name], tint);
      const at = `${scheme} ${tint}`;
      for (const surface of ['--surface', '--surface-sunk'] as const) {
        assert.ok(contrastOf(color('--ink'), color(surface)) >= 4.5, `${at}: ink on ${surface}`);
        assert.ok(contrastOf(color('--ink-soft'), color(surface)) >= 4.5, `${at}: soft ${surface}`);
      }
      assert.ok(contrastOf(token(scheme, '--danger'), color('--surface')) >= 4.5, `${at}: danger`);
      for (const name of accents) {
        const accent = token(scheme, `--accent-${name}`);
        assert.ok(contrastOf(accent, color('--surface')) >= 3, `${at}: ${name}`);
        assert.ok(contrastOf(color('--on-accent'), accent) >= 4.5, `${at}: text on ${name}`);
      }
    }
});

test('widget text reads over any part of a photo in every hue', () => {
  const image = paint({ kind: 'image', imageId: 'x' });
  for (const ground of SCHEMES)
    for (const tint of TINTS) {
      const { ink, inkSoft, surface } = paletteOf({ ...image, tint }, ground);
      // The worst place is where the photo is the opposite of the surface.
      const worst = ground === 'light' ? 0 : 255;
      const under = `#${[1, 3, 5]
        .map((at) => parseInt(surface.slice(at, at + 2), 16))
        .map((value) => Math.round(value * IMAGE_SURFACE + worst * (1 - IMAGE_SURFACE)))
        .map((value) => value.toString(16).padStart(2, '0'))
        .join('')}`;
      assert.ok(contrastOf(ink, under) >= 4.5, `${ground} ${tint}: ink`);
      assert.ok(contrastOf(inkSoft, under) >= 4.5, `${ground} ${tint}: soft ink`);
    }
});

test('text straight on a solid color reads in every tone', () => {
  for (const color of ['#000000', '#2e4a66', '#777777', '#808080', '#c08040', '#ffffff'])
    for (let hue = 0; hue < 360; hue += 5) {
      const solid = paint({ kind: 'color', color, tone: 'custom', toneHue: hue });
      const ground = resolveGround(solid, 'light');
      const palette = paletteOf(solid, ground);
      const fitted = groundColorsFor(solid, ground);
      assert.ok(contrastOf(fitted['--ground-ink'] ?? palette.ink, color) >= 4.5, `${color} ${hue}`);
      assert.ok(
        contrastOf(fitted['--ground-ink-soft'] ?? palette.inkSoft, color) >= 4.5,
        `${color} ${hue}: soft ink`,
      );
    }
});
