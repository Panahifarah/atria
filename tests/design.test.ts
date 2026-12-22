/** The rules of docs/design.md that a machine can check, for the page and the included plugins. */
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import { ACCENTS, PALETTES } from '../src/core/settings.ts';

const css = ['src/sandbox/sandbox.css']
  .concat(
    readdirSync('src/ui').flatMap((file) => (file.endsWith('.css') ? [`src/ui/${file}`] : [])),
  )
  // The two files that define the values.
  .filter((path) => !path.endsWith('/tokens.css') && !path.endsWith('/scale.css'));
const plugins = readdirSync('plugins', { withFileTypes: true }).flatMap((entry) =>
  entry.isDirectory() ? [`plugins/${entry.name}/main.js`] : [],
);
const files = css.concat(plugins);

/** Where docs/design.md allows a written color, and why. */
const CONTENT_COLORS: Record<string, RegExp> = {
  // Each tile has a color of its own, generated with one lightness, and white letters on it.
  'plugins/bookmarks/main.js': /^(white)$/,
};

const lines = function* () {
  for (const path of files) {
    const text = readFileSync(path, 'utf8');
    for (const [index, line] of text.split('\n').entries())
      yield { path, line, at: `${path}:${index + 1}` };
  }
};

test('corners come from the tokens', () => {
  const wrong = [];
  for (const { line, at } of lines()) {
    for (const [, value] of line.matchAll(/border-radius:\s*([^;`]+)/g)) {
      if (!/^(var\(--[\w-]+\)|0|1px|50%)$/.test(value!.trim())) wrong.push(`${at}: ${value}`);
    }
  }
  assert.deepEqual(
    wrong,
    [],
    'use --radius, --radius-inner or --radius-small (or --atria-radius…)',
  );
});

test('colors come from the tokens', () => {
  const wrong = [];
  for (const { path, line, at } of lines()) {
    for (const [hex] of line.matchAll(/#[0-9a-fA-F]{3,8}\b/g)) wrong.push(`${at}: ${hex}`);
    for (const [, name] of line.matchAll(/(?:color|background|fill|stroke):\s*(white|black)\b/g)) {
      if (!CONTENT_COLORS[path]?.test(name!)) wrong.push(`${at}: ${name}`);
    }
  }
  assert.deepEqual(wrong, [], 'use a color from src/ui/tokens.css or an --atria-* variable');
});

test('every plugin color that the page passes on is defined for both grounds', () => {
  const tokens = readFileSync('src/ui/tokens.css', 'utf8');
  const sandbox = readFileSync('src/sandbox/sandbox.ts', 'utf8');
  const hooks = readFileSync('src/ui/hooks.ts', 'utf8');
  const values = (name: string) =>
    [...tokens.matchAll(new RegExp(`${name}:\\s*([^;]+);`, 'g'))].map(([, value]) => value!);
  // Defined once for each ground (or once per palette for each ground), or chosen from colors that are.
  const definedForBoth = (name: string): boolean => {
    const found = values(name);
    const chosen = found.flatMap((value) => value.match(/^var\((--[\w-]+)\)$/)?.[1] ?? []);
    return chosen.length === found.length
      ? chosen.every(definedForBoth)
      : chosen.length === 0 && (found.length === 2 || found.length === 2 * PALETTES.length);
  };
  for (const [, name] of hooks.matchAll(/color\('(--ground-[\w-]+)'\)/g)) {
    assert.ok(definedForBoth(name!), `${name} in the light and the dark ground`);
  }
  for (const [, key] of hooks.matchAll(/(\w+): color\('--ground-/g)) {
    assert.match(sandbox, new RegExp(`colors\\.${key}\\)`), `${key} reaches the plugin's CSS`);
  }
});

/** WCAG contrast between two #rrggbb colors. */
function contrast(a: string, b: string): number {
  const luminance = (hex: string) => {
    const [r, g, bl] = [1, 3, 5].map((start) => {
      const c = parseInt(hex.slice(start, start + 2), 16) / 255;
      return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * r! + 0.7152 * g! + 0.0722 * bl!;
  };
  const [high, low] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (high! + 0.05) / (low! + 0.05);
}

test('ground ink, soft ink and every accent are readable on every color of the default sky, and every accent on the panels', () => {
  const tokens = readFileSync('src/ui/tokens.css', 'utf8');
  // Each rule of tokens.css, by its selector.
  const rules = [...tokens.matchAll(/([^{}]+)\{([^}]*)\}/g)].map(([, selector, body]) => ({
    selector: selector!.replace(/\/\*[\s\S]*?\*\//g, '').trim(),
    values: Object.fromEntries(
      [...body!.matchAll(/--([\w-]+):\s*(#[0-9a-f]{6})/gi)].map(([, name, value]) => [
        name!,
        value!.toLowerCase(),
      ]),
    ),
  }));
  const valuesOf = (selector: string): Record<string, string> =>
    Object.assign(
      {},
      ...rules.filter((rule) => rule.selector === selector).map((rule) => rule.values),
    );
  const SKY = /^--(wall|sky)-/;

  // In the settings panel and the search bar: the accent marks selection and focus, and fills the
  // main button. 4.5 so that it can be used for text as well.
  for (const palette of PALETTES) {
    const prefix = palette === 'default' ? '' : `[data-palette='${palette}']`;
    for (const scheme of ['light', 'dark'] as const) {
      const panel = {
        ...valuesOf(':root'),
        ...(prefix ? valuesOf(`:root${prefix}`) : {}),
        ...(scheme === 'dark' ? valuesOf(":root[data-scheme='dark']") : {}),
        ...(scheme === 'dark' && prefix ? valuesOf(`:root${prefix}[data-scheme='dark']`) : {}),
      };
      for (const accent of ACCENTS) {
        const color = panel[`accent-${accent}`]!;
        for (const [other, name] of [
          [panel.surface!, 'surface'],
          [panel['surface-sunk']!, 'surface-sunk'],
          [panel['on-accent']!, 'on-accent'],
        ] as const) {
          const measured = contrast(color, other);
          assert.ok(
            measured >= 4.5,
            `${palette} ${scheme} ${accent} ${color} with ${name}: ${measured.toFixed(2)}`,
          );
        }
      }
      for (const ink of ['ink', 'ink-soft'] as const) {
        for (const surface of ['surface', 'surface-sunk'] as const) {
          const measured = contrast(panel[ink]!, panel[surface]!);
          assert.ok(
            measured >= 4.5,
            `${palette} ${scheme} ${ink} on ${surface}: ${measured.toFixed(2)}`,
          );
        }
      }
    }
  }
  let checked = 0;
  for (const palette of PALETTES) {
    const prefix = palette === 'default' ? '' : `[data-palette='${palette}']`;
    for (const scheme of ['light', 'dark'] as const) {
      // The default background has no luminance of its own, so the ground follows the theme.
      const ground = {
        ...valuesOf(':root'),
        ...(prefix ? valuesOf(`:root${prefix}`) : {}),
        ...(scheme === 'dark' ? valuesOf(":root[data-ground='dark']") : {}),
        ...(scheme === 'dark' && prefix ? valuesOf(`:root${prefix}[data-ground='dark']`) : {}),
      };
      const accents = Object.keys(ground).filter((name) => name.startsWith('ground-accent-'));
      assert.equal(
        accents.length,
        ACCENTS.length,
        `a ground accent for each accent, ${palette} ${scheme}`,
      );
      const skies = rules.filter((rule) => {
        const inPalette = prefix
          ? rule.selector.includes(prefix)
          : !rule.selector.includes('data-palette=');
        const inScheme =
          scheme === 'light'
            ? !rule.selector.includes('dark')
            : rule.selector.includes("data-scheme='dark'");
        return inPalette && inScheme;
      });
      for (const { selector, values } of skies)
        for (const [name, color] of Object.entries(values)) {
          if (!SKY.test(`--${name}`)) continue;
          const at = `${selector} --${name} ${color}`;
          for (const [token, needed] of [
            ['ground-ink', 4.5],
            ['ground-ink-soft', 4.5],
            ...accents.map((accent) => [accent, 3] as const),
          ] as const) {
            const measured = contrast(ground[token]!, color);
            assert.ok(
              measured >= needed,
              `${palette} ${token} on ${at}: ${measured.toFixed(2)} < ${needed}`,
            );
          }
          checked++;
        }
    }
  }
  // Four walls and two sky colors in each theme, and two more for each other time of day, per palette.
  assert.equal(checked, 24 * PALETTES.length);
});
