/**
 * The tone of panels and widgets: offered on a color or an image, applied to the page and passed on
 * to plugins at once, there from the first paint after a reload, and never on the open sky.
 */
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { after, before, test } from 'node:test';
import type { BrowserContext, Page } from 'playwright-core';
import { GROUND_COLORS, PANEL_COLORS } from '../src/core/paint.ts';
import { tinted, TONE_HUES, type Tint } from '../src/core/tone.ts';
import { launchWithExtension } from './chromium.ts';

let context: BrowserContext;
let profile: string;
let page: Page;
const errors: string[] = [];

before(async () => {
  profile = await mkdtemp(join(tmpdir(), 'atria-tone-'));
  context = await launchWithExtension(profile, resolve('dist/e2e'), {
    viewport: { width: 1200, height: 900 },
    colorScheme: 'light',
  });
  page = await context.newPage();
  page.on('pageerror', (error) => errors.push(String(error)));
  await page.goto('chrome://newtab/');
  await page.getByRole('button', { name: 'Add Clock', exact: true }).click();
  await page.locator('.widget.is-visible[data-widget=clock]').waitFor();
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
});

after(async () => {
  await context?.close();
  await rm(profile, { recursive: true, force: true });
  assert.deepEqual(errors, []);
});

const tones = () => page.getByRole('group', { name: 'Tone' });
const slider = () => page.getByRole('slider', { name: 'Custom color' });
const background = (name: string) => page.getByRole('radio', { name, exact: true }).check();

async function waitFor(read: () => Promise<string>, expected: string, what: string) {
  const end = Date.now() + 5000;
  let value = await read();
  while (value !== expected && Date.now() < end) {
    await page.waitForTimeout(50);
    value = await read();
  }
  assert.equal(value, expected, what);
}

/** The panels in the light theme, and the clock on the dark blue background color. */
async function has(tint: Tint, what: string) {
  await waitFor(
    () =>
      page.evaluate(() =>
        getComputedStyle(document.documentElement).getPropertyValue('--surface-sunk').trim(),
      ),
    tinted(PANEL_COLORS.light['--surface-sunk'], tint),
    `${what}: the page`,
  );
  await waitFor(
    () =>
      page
        .frameLocator('iframe[data-plugin=clock]')
        .locator(':root')
        .evaluate((root) => getComputedStyle(root).getPropertyValue('--atria-ink').trim()),
    tinted(GROUND_COLORS.dark.ink, tint),
    `${what}: the plugin`,
  );
}

test('the open sky has no tone, and a color starts in violet', async () => {
  assert.equal(await tones().count(), 0);
  await background('Color');
  const names = await tones()
    .getByRole('button')
    .evaluateAll((buttons) => buttons.map((button) => button.getAttribute('aria-label')));
  assert.deepEqual(names, ['Violet', 'Blue', 'Green', 'Warm', 'Gray', 'Custom']);
  assert.equal(
    await tones().getByRole('button', { name: 'Violet' }).getAttribute('aria-pressed'),
    'true',
  );
  await has(null, 'violet');
});

test('each tone changes the page and the plugins at once', async () => {
  for (const [name, tint] of [
    ['Blue', TONE_HUES.blue],
    ['Green', TONE_HUES.green],
    ['Warm', TONE_HUES.warm],
    ['Gray', 'gray'],
  ] as const) {
    await tones().getByRole('button', { name }).click();
    await has(tint, name);
    assert.equal(await slider().count(), 0);
  }
});

test('the custom tone follows its slider, by keyboard too', async () => {
  await tones().getByRole('button', { name: 'Custom' }).click();
  await slider().fill('120');
  await has(120, 'the slider');
  await slider().press('ArrowRight');
  await has(121, 'the arrow key');
});

test('the tone is there before the page has read its settings', async () => {
  await waitFor(
    () =>
      page.evaluate(async () => {
        const { settings } = await chrome.storage.local.get('settings');
        return String((settings as { background: { toneHue: number } }).background.toneHue);
      }),
    '121',
    'the hue is stored',
  );
  assert.equal(
    await page.evaluate(() => JSON.parse(localStorage.getItem('atria:paint') ?? '{}').tint),
    121,
  );
  await page.reload();
  await page.locator('.widget.is-visible[data-widget=clock]').waitFor();
  await has(121, 'after a reload');
});

test('back on the open sky everything is violet, and the tone returns with the color', async () => {
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  await background('Open sky');
  await waitFor(
    () => page.evaluate(() => document.documentElement.style.getPropertyValue('--surface-sunk')),
    '',
    'nothing is left of the tone',
  );
  assert.equal(await tones().count(), 0);
  await background('Color');
  await has(121, 'the color again');
});
