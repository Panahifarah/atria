/** Checks in a real Chromium that the plugins built into the store edition run. */
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { test } from 'node:test';
import { chromium } from 'playwright-core';

const EXTENSION = resolve('dist/chromium-store');
const { CHROMIUM_PATH = '/usr/bin/chromium' } = process.env;

test('the store edition runs its own plugins', async () => {
  const profile = await mkdtemp(join(tmpdir(), 'atria-store-'));
  const context = await chromium.launchPersistentContext(profile, {
    executablePath: CHROMIUM_PATH,
    headless: false,
    args: [
      '--headless=new',
      `--disable-extensions-except=${EXTENSION}`,
      `--load-extension=${EXTENSION}`,
    ],
  });
  try {
    const page = await context.newPage();
    const errors: string[] = [];
    page.on('pageerror', (error) => errors.push(String(error)));
    page.on('console', (message) => {
      if (message.type() === 'error') errors.push(message.text());
    });
    await page.goto('chrome://newtab/');
    const click = (name: string) => page.getByRole('button', { name, exact: true }).click();
    await click('Settings');
    await page.getByRole('tab', { name: 'Plugins', exact: true }).click();
    assert.equal(await page.getByText('Add your own').count(), 0);
    for (const name of ['Clock', 'Quick Notes']) {
      await click(`Add ${name}`);
      await click('Add plugin');
    }
    await page.keyboard.press('Escape');

    const plugin = (id: string) => page.frameLocator(`iframe[data-plugin="${id}"]`);
    await plugin('clock')
      .getByText(/\d:\d\d/)
      .waitFor({ timeout: 5000 });
    await plugin('quick-notes').locator('textarea').waitFor({ timeout: 5000 });
    assert.deepEqual(errors, []);
  } finally {
    await context.close();
    await rm(profile, { recursive: true, force: true });
  }
});
