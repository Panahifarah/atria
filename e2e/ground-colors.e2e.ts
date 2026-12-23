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
  await page.evaluate(async (color) => {
    const { settings } = (await chrome.storage.local.get('settings')) as {
      settings?: Record<string, unknown>;
    };
    const background = { ...((settings?.background as object) ?? {}), kind: 'color', color };
    await chrome.storage.local.set({ settings: { ...settings, background } });
  }, color);
  await page.locator('html').evaluate(
    (root, color) =>
      new Promise<void>((done) => {
        const check = () =>
          getComputedStyle(root).getPropertyValue('--background-color').trim() === color
            ? done()
            : requestAnimationFrame(check);
        check();
      }),
    color,
  );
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
