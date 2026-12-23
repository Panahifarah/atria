import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import {
  GROUND_INK,
  hexLuminance,
  paintFrom,
  relativeLuminance,
  resolveGround,
} from '../src/core/paint.ts';
import { normalizeSettings } from '../src/core/settings.ts';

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

test('the higher contrast ground ink is chosen, and passing choices do not change', () => {
  const ink = { light: relative(lightInk), dark: relative(darkInk) };
  const colors = new Set(['#008cff', '#008cfa', '#808080', '#e8e4ee', '#2e4a66', '#101010']);
  for (let r = 0; r <= 255; r += 17)
    for (let g = 0; g <= 255; g += 17)
      for (let b = 0; b <= 255; b += 17)
        colors.add(`#${[r, g, b].map((value) => value.toString(16).padStart(2, '0')).join('')}`);
  let passing = 0;
  for (const color of colors) {
    const paint = paintFrom(normalizeSettings({ background: { kind: 'color', color } }));
    const ground = resolveGround(paint, 'light');
    const other = ground === 'light' ? 'dark' : 'light';
    const background = relative(color);
    const chosen = contrast(background, ink[ground]);
    const alternative = contrast(background, ink[other]);
    assert.ok(
      chosen >= alternative - 1e-9,
      `${color}: chose ${ground} (${chosen.toFixed(2)}:1) over ${other} (${alternative.toFixed(2)}:1)`,
    );
    assert.ok(
      chosen >= 4.5 || Math.max(chosen, alternative) < 4.5,
      `${color}: an ink reaches 4.5:1, but ${ground} is ${chosen.toFixed(2)}:1`,
    );
    // The old cutoff picked the ground from the raw luminance. Any case it already made pass stays.
    const before = hexLuminance(color) > 0.5 ? 'light' : 'dark';
    if (contrast(background, ink[before]) >= 4.5) {
      passing++;
      assert.equal(ground, before, `${color}: previously passing ground ${before} changed`);
    }
  }
  assert.ok(passing > 100, `sample covered ${passing} passing colors`);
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
