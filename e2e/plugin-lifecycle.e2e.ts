/** Checks that a plugin cannot bring its storage back while it is removed. */
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { after, before, test } from 'node:test';
import type { BrowserContext, Page } from 'playwright-core';
import { launchWithExtension } from './chromium.ts';

const EXTENSION = resolve('dist/e2e');
const FIXTURE = resolve('e2e/fixtures/late-save');

let context: BrowserContext;
let profile: string;

before(async () => {
  profile = await mkdtemp(join(tmpdir(), 'atria-plugin-lifecycle-'));
  context = await launchWithExtension(profile, EXTENSION, {
    viewport: { width: 1200, height: 800 },
    colorScheme: 'light',
  });
});

after(async () => {
  await context?.close();
  await rm(profile, { recursive: true, force: true });
});

async function openTab(): Promise<Page> {
  const page = await context.newPage();
  await page.goto('chrome://newtab/');
  await page.waitForSelector('.background');
  return page;
}

async function addFixture(page: Page): Promise<void> {
  await page.locator('input[webkitdirectory]').setInputFiles(FIXTURE);
  await page.getByRole('button', { name: 'Add plugin' }).click();
}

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

test('removing a plugin cannot be undone by a late deactivate save', async () => {
  const page = await openTab();
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(String(error)));
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  await page.getByRole('tab', { name: 'Plugins', exact: true }).click();
  await addFixture(page);
  await page.frameLocator('iframe[data-plugin=late-save]').getByText('Fresh 1').waitFor();
  await page.getByLabel('Options for Late Save').click();
  await page.getByLabel('Title').fill('changed');
  await page.getByLabel('Title').press('Tab');
  await waitForStored(page, 'plugin-config:late-save', (config) => config?.title === 'changed');
  await waitForStored(page, 'plugin-data:late-save', (data) => data?.starts === 1);
  await page.getByRole('button', { name: 'Remove Late Save' }).click();
  await page.getByRole('button', { name: 'Remove and delete its data' }).click();
  await page.locator('iframe[data-plugin=late-save]').waitFor({ state: 'detached' });
  // The fixture waits 100 ms in deactivate(), then tries to save.
  await page.waitForTimeout(1200);
  const keys = await page.evaluate(async () => Object.keys(await chrome.storage.local.get(null)));
  assert.deepEqual(
    keys.filter((key) => /^plugin-(?:code|config|data):late-save$/.test(key)),
    [],
    `keys left behind: ${keys.join(', ')}`,
  );
  await addFixture(page);
  await page.frameLocator('iframe[data-plugin=late-save]').getByText('Fresh 1').waitFor();
  assert.deepEqual(errors, []);
  await page.close();
});
