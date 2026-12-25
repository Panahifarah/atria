/** Checks in a real Chromium, Chrome or Edge that the plugins built into the store edition run. */
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { test } from 'node:test';
import { launchWithExtension } from './chromium.ts';

const EXTENSION = resolve('dist/chromium-store');

test('the store edition runs its own plugins', async () => {
  const profile = await mkdtemp(join(tmpdir(), 'atria-store-'));
  const context = await launchWithExtension(profile, EXTENSION);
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

test('the store edition offers Weather, and lets it reach only its own service', async () => {
  const profile = await mkdtemp(join(tmpdir(), 'atria-store-weather-'));
  const context = await launchWithExtension(profile, EXTENSION);
  try {
    const page = await context.newPage();
    await page.goto('chrome://newtab/');
    await page.getByRole('button', { name: 'Settings', exact: true }).click();
    await page.getByRole('tab', { name: 'Plugins', exact: true }).click();
    await page.getByRole('button', { name: 'Add Weather', exact: true }).click();
    // The review says which sites, before the browser asks for them.
    await page
      .getByText('Send and receive data with api.open-meteo.com and geocoding-api.open-meteo.com')
      .waitFor();
    const manifest = await page.evaluate(() => chrome.runtime.getManifest());
    assert.deepEqual(manifest.host_permissions ?? [], []);
    assert.deepEqual(manifest.optional_host_permissions, [
      'https://api.open-meteo.com/*',
      'https://geocoding-api.open-meteo.com/*',
    ]);
    // Any other site is refused by the page's own policy, before the network is reached.
    const refused = await page.evaluate(() =>
      fetch('https://example.com/').then(
        () => false,
        () => true,
      ),
    );
    assert.equal(refused, true);
  } finally {
    await context.close();
    await rm(profile, { recursive: true, force: true });
  }
});
