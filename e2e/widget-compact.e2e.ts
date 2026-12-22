/**
 * Compact view for plugins that opt in via `widget.compact: true`: toggled from the widget menu or
 * plugin options without a restart, shrinks the widget height, persists across reloads, and stays
 * hidden for plugins that do not declare it.
 */
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { after, before, test } from 'node:test';
import type { BrowserContext, Page } from 'playwright-core';
import { launchWithExtension } from './chromium.ts';

let context: BrowserContext;
let profile: string;
let page: Page;
const errors: string[] = [];

before(async () => {
  profile = await mkdtemp(join(tmpdir(), 'atria-compact-'));
  context = await launchWithExtension(profile, resolve('dist/e2e'), {
    viewport: { width: 1200, height: 800 },
    colorScheme: 'light',
  });
  page = await context.newPage();
  page.on('pageerror', (error) => errors.push(String(error)));
  await page.goto('chrome://newtab/');
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  await page.getByRole('tab', { name: 'Plugins', exact: true }).click();
  for (const name of ['Clock', 'Calendar', 'Focus']) {
    await page.getByRole('button', { name: `Add ${name}`, exact: true }).click();
    await page.getByRole('button', { name: 'Add plugin', exact: true }).click();
    await page.getByRole('switch', { name: `Turn on ${name}` }).waitFor();
  }
  await page.keyboard.press('Escape');
  await page.locator('dialog.panel').waitFor({ state: 'detached' });
  for (const id of ['clock', 'calendar', 'focus-timer']) {
    await page.locator(`.widget.is-visible[data-widget=${id}]`).waitFor();
  }
});

after(async () => {
  await context?.close();
  await rm(profile, { recursive: true, force: true });
  assert.deepEqual(errors, []);
});

const frameHeight = (id: string) =>
  page.locator(`iframe[data-plugin=${id}]`).evaluate((el) => (el as HTMLElement).offsetHeight);
const compactAttr = (id: string) =>
  page.frameLocator(`iframe[data-plugin=${id}]`).locator(':root').getAttribute('data-compact');

async function waitFor<T>(read: () => Promise<T>, check: (v: T) => boolean, what: string) {
  const end = Date.now() + 5000;
  let value = await read();
  while (!check(value) && Date.now() < end) {
    await page.waitForTimeout(50);
    value = await read();
  }
  assert.ok(check(value), `${what}: got ${String(value)}`);
}

test('plugins without widget.compact do not show a compact option', async () => {
  await page.getByRole('button', { name: 'Manage Clock', exact: true }).click();
  assert.equal(await page.getByRole('button', { name: 'Compact', exact: true }).count(), 0);
  await page.keyboard.press('Escape');
});

test('calendar toggles compact view from its menu without restarting, shrinks, and survives reload', async () => {
  const fullHeight = await frameHeight('calendar');
  assert.ok(fullHeight > 200, `calendar full height ${fullHeight}`);
  assert.equal(await compactAttr('calendar'), 'false');

  // Mark the iframe instance to verify it is not restarted when toggled.
  await page.locator('iframe[data-plugin=calendar]').evaluate((frame) => {
    (frame as unknown as { same?: boolean }).same = true;
  });

  await page.getByRole('button', { name: 'Manage Calendar', exact: true }).click();
  await page.getByRole('button', { name: 'Compact', exact: true }).click();
  await waitFor(
    () => compactAttr('calendar'),
    (v) => v === 'true',
    'calendar becomes compact',
  );
  await waitFor(
    () => frameHeight('calendar'),
    (h) => h > 0 && h < fullHeight / 2,
    'calendar shrinks significantly in compact mode',
  );
  assert.equal(
    await page
      .locator('iframe[data-plugin=calendar]')
      .evaluate((frame) => (frame as unknown as { same?: boolean }).same),
    true,
    'calendar iframe was not restarted',
  );
  await page.keyboard.press('Escape');

  await page.reload();
  await page.locator('.widget.is-visible[data-widget=calendar]').waitFor();
  await waitFor(
    () => compactAttr('calendar'),
    (v) => v === 'true',
    'calendar stays compact',
  );

  // Toggle back to full view from Settings -> Plugins options.
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  await page.getByRole('tab', { name: 'Plugins', exact: true }).click();
  await page.getByLabel('Options for Calendar').click();
  const toggle = page.getByRole('switch', { name: 'Compact view' });
  assert.equal(await toggle.isChecked(), true);
  await toggle.click();
  await waitFor(
    () => compactAttr('calendar'),
    (v) => v === 'false',
    'calendar expands again',
  );
  await waitFor(
    () => frameHeight('calendar'),
    (h) => h > 200,
    'calendar returns to full height',
  );
});

test('focus timer shrinks to a single compact bar when toggled', async () => {
  await page.keyboard.press('Escape');
  await page.locator('dialog.panel').waitFor({ state: 'detached' });
  const fullHeight = await frameHeight('focus-timer');
  await page.getByRole('button', { name: 'Manage Focus', exact: true }).click();
  await page.getByRole('button', { name: 'Compact', exact: true }).click();
  await waitFor(
    () => compactAttr('focus-timer'),
    (v) => v === 'true',
    'focus becomes compact',
  );
  await waitFor(
    () => frameHeight('focus-timer'),
    (h) => h > 0 && h < fullHeight / 2,
    'focus timer shrinks in compact mode',
  );
});
