/** Transparent background images must be measured over the background color, not as black. */
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { test } from 'node:test';
import type { BrowserContext, Page } from 'playwright-core';
import { launchWithExtension } from './chromium.ts';

const EXTENSION = resolve('dist/e2e');

const stored = (page: Page, key: string) =>
  page.evaluate(async (k) => (await chrome.storage.local.get(k))[k], key);
/**
 * Waits until something in storage is true. Not `page.waitForFunction`, which takes the promise of
 * an async function for a yes and does not wait at all.
 */
async function waitForStored(page: Page, key: string, check: (value: any) => boolean) {
  for (const end = Date.now() + 10_000; !check(await stored(page, key));) {
    assert.ok(Date.now() < end, `${key} did not change in time`);
    await page.waitForTimeout(20);
  }
}

test('a transparent image takes its ground ink from the background color', async () => {
  const profile = await mkdtemp(join(tmpdir(), 'atria-image-luminance-'));
  let context: BrowserContext | undefined;
  try {
    context = await launchWithExtension(profile, EXTENSION, {
      viewport: { width: 1200, height: 800 },
      colorScheme: 'light',
    });
    const page = await context.newPage();
    await page.goto('chrome://newtab/');
    await page.waitForSelector('.background');
    await page.getByRole('button', { name: 'Settings', exact: true }).click();
    await page.getByRole('tab', { name: 'Appearance', exact: true }).click();
    await page.getByRole('radio', { name: 'Color', exact: true }).check();
    await page.locator('.swatch[aria-label="#e8e4ee"]').click();
    await waitForStored(
      page,
      'settings',
      (settings) =>
        settings?.background?.kind === 'color' && settings.background.color === '#e8e4ee',
    );

    await page.getByRole('radio', { name: 'Image', exact: true }).check();
    const clear = await page.evaluate(async () => {
      const canvas = new OffscreenCanvas(64, 64);
      const context = canvas.getContext('2d')!;
      context.putImageData(context.createImageData(64, 64), 0, 0);
      const blob = await canvas.convertToBlob({ type: 'image/png' });
      return [...new Uint8Array(await blob.arrayBuffer())];
    });
    await page
      .locator('input[type=file]')
      .setInputFiles({ name: 'clear.png', mimeType: 'image/png', buffer: Buffer.from(clear) });
    await waitForStored(
      page,
      'settings',
      (settings) => settings?.background?.kind === 'image' && !!settings.background.imageId,
    );
    await page.locator('html[data-background="image"]').waitFor();
    assert.equal(
      await page.locator('html').getAttribute('data-ground'),
      'light',
      'a transparent image over the light #e8e4ee color should keep dark ink',
    );

    // The color can still be changed under the image, and the ink has to follow it.
    await page.getByRole('radio', { name: 'Fit', exact: true }).check();
    await page.locator('input[type=color]').fill('#101010');
    await waitForStored(page, 'settings', (settings) => settings?.background?.color === '#101010');
    await page.locator('html[data-ground="dark"]').waitFor();
  } finally {
    await context?.close();
    await rm(profile, { recursive: true, force: true });
  }
});
