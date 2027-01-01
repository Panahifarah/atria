/**
 * On a solid background color that the colors of tokens.css cannot read on, the page and the
 * plugins get colors moved just far enough toward black or white; on one they can, nothing changes.
 */
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { after, before, test } from 'node:test';
import type { BrowserContext, Page } from 'playwright-core';
import { contrastOf } from '../src/core/paint.ts';
import { launchWithExtension } from './chromium.ts';

const SCREENSHOTS = process.env.SCREENSHOTS;
let context: BrowserContext;
let profile: string;
let page: Page;
const errors: string[] = [];

before(async () => {
  profile = await mkdtemp(join(tmpdir(), 'atria-ground-'));
  context = await launchWithExtension(profile, resolve('dist/e2e'), {
    viewport: { width: 1200, height: 800 },
    colorScheme: 'light',
  });
  page = await context.newPage();
  page.on('pageerror', (error) => errors.push(String(error)));
  await page.goto('chrome://newtab/');
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  await page.getByRole('tab', { name: 'Plugins', exact: true }).click();
  await page.getByRole('button', { name: 'Add Clock', exact: true }).click();
  await page.getByRole('button', { name: 'Add plugin', exact: true }).click();
  await page.getByRole('switch', { name: 'Turn on Clock' }).waitFor();
  await page.keyboard.press('Escape');
});

after(async () => {
  await context?.close();
  await rm(profile, { recursive: true, force: true });
  assert.deepEqual(errors, []);
});

async function useColor(color: string) {
  // In turn with the page, which may be saving its own settings and would write over the color.
  await page.evaluate(
    (color) =>
      navigator.locks.request('atria:settings', async () => {
        const { settings } = (await chrome.storage.local.get('settings')) as {
          settings?: Record<string, unknown>;
        };
        const background = { ...((settings?.background as object) ?? {}), kind: 'color', color };
        await chrome.storage.local.set({ settings: { ...settings, background } });
      }),
    color,
  );
  for (const end = Date.now() + 10_000; (await pageColor('--background-color')) !== color;) {
    assert.ok(Date.now() < end, `the page did not take ${color}`);
    await page.waitForTimeout(50);
  }
}

const pageColor = (name: string) =>
  page
    .locator('html')
    .evaluate((root, name) => getComputedStyle(root).getPropertyValue(name).trim(), name);
const pluginColor = (name: string) =>
  page
    .frameLocator('iframe[data-plugin=clock]')
    .locator(':root')
    .evaluate((root, name) => getComputedStyle(root).getPropertyValue(name).trim(), name);

async function settledPluginColor(name: string, expected: string) {
  const end = Date.now() + 5000;
  let value = await pluginColor(name);
  while (value !== expected && Date.now() < end) {
    await page.waitForTimeout(50);
    value = await pluginColor(name);
  }
  return value;
}

test('on mid-gray, the page and the plugins read at 4.5:1 and the accent at 3:1', async () => {
  await useColor('#808080');
  const ink = await pageColor('--ground-ink');
  const soft = await pageColor('--ground-ink-soft');
  const accent = await pageColor('--ground-accent');
  assert.ok(contrastOf(ink, '#808080') >= 4.5, `ink ${ink}`);
  assert.ok(contrastOf(soft, '#808080') >= 4.5, `soft ink ${soft}`);
  assert.ok(contrastOf(accent, '#808080') >= 3, `accent ${accent}`);
  // The clock sits straight on the background and gets the same colors as --atria-*.
  assert.equal(await settledPluginColor('--atria-ink', ink), ink);
  assert.equal(await settledPluginColor('--atria-ink-soft', soft), soft);
  assert.equal(await settledPluginColor('--atria-accent', accent), accent);
  if (SCREENSHOTS) await page.screenshot({ path: join(SCREENSHOTS, 'ground-mid-gray.png') });
});

test('on a color the tokens already read on, the colors of tokens.css stay', async () => {
  await useColor('#ffffff');
  assert.equal(
    await page.locator('html').evaluate((root) => root.style.getPropertyValue('--ground-ink')),
    '',
  );
  assert.equal(await pageColor('--ground-ink'), '#25213b');
  assert.equal(await settledPluginColor('--atria-ink', '#25213b'), '#25213b');
});

test('on a mid-gray photo, the overlay grows to what text needs and widget surfaces are solid enough', async () => {
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  await page.getByRole('tab', { name: 'Appearance', exact: true }).click();
  await page.getByRole('radio', { name: 'Image', exact: true }).check();
  const photo = await page.evaluate(async () => {
    const canvas = new OffscreenCanvas(64, 64);
    const context = canvas.getContext('2d')!;
    context.fillStyle = 'rgb(128 128 128)';
    context.fillRect(0, 0, 64, 64);
    const blob = await canvas.convertToBlob({ type: 'image/png' });
    return [...new Uint8Array(await blob.arrayBuffer())];
  });
  await page
    .locator('input[type=file]')
    .setInputFiles({ name: 'gray.png', mimeType: 'image/png', buffer: Buffer.from(photo) });
  await page.waitForSelector('.background-image');
  // No overlay chosen, so whatever is shown comes from what the image needs.
  await page.getByRole('slider').fill('0');
  await page.keyboard.press('Escape');
  // Until the page shows the image with its surfaces, or what it shows instead.
  const shown = () =>
    page.locator('html').evaluate((root) => ({
      background: root.dataset.background,
      surface: getComputedStyle(root).getPropertyValue('--ground-surface').trim(),
    }));
  let state = await shown();
  for (const end = Date.now() + 10_000; !state.surface.endsWith('/ 0.68)'); state = await shown()) {
    assert.ok(Date.now() < end, `the image surface did not come: ${JSON.stringify(state)}`);
    await page.waitForTimeout(50);
  }
  const veil = Number(
    await page.locator('.background-veil').evaluate((element) => getComputedStyle(element).opacity),
  );
  assert.ok(veil > 0 && veil < 0.5, `some overlay, not a lot: ${veil}`);
  const surface = await pageColor('--ground-surface');
  assert.match(surface, /\/ 0\.68\)$/);
  assert.equal(await settledPluginColor('--atria-surface', surface), surface);
  if (SCREENSHOTS) {
    await page.evaluate(() =>
      Promise.all(
        document
          .getAnimations()
          .filter((a) => a.effect?.getComputedTiming().iterations !== Infinity)
          .map(({ finished }) => finished),
      ),
    );
    await page.screenshot({ path: join(SCREENSHOTS, 'ground-gray-photo.png') });
  }
});
