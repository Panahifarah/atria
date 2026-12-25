/**
 * Settings → Backup shows the details for a bug report before they are copied, without anyone's
 * data in them, and debug mode logs to the console only when it is turned on.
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
const logged: string[] = [];
const NOTE = 'a private note for the test';

const watch = (tab: Page) => {
  tab.on('pageerror', (error) => errors.push(String(error)));
  tab.on('console', (message) => logged.push(message.text()));
};

const everything = () => page.evaluate(() => chrome.storage.local.get(null));

before(async () => {
  profile = await mkdtemp(join(tmpdir(), 'atria-bug-details-'));
  context = await launchWithExtension(profile, resolve('dist/e2e'), {
    viewport: { width: 1200, height: 900 },
    colorScheme: 'light',
  });
  page = await context.newPage();
  watch(page);
  await page.goto('chrome://newtab/');
  await page.waitForSelector('.background');
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  await page.getByRole('tab', { name: 'Plugins', exact: true }).click();
  await page.getByRole('button', { name: 'Add Quick Notes' }).click();
  await page.getByRole('button', { name: 'Add plugin' }).click();
  await page.getByRole('switch', { name: 'Turn on Quick Notes' }).waitFor();
  await page.evaluate(
    (note) => chrome.storage.local.set({ 'plugin-data:quick-notes': { note } }),
    NOTE,
  );
});

after(async () => {
  await context?.close();
  await rm(profile, { recursive: true, force: true });
  assert.deepEqual(errors, []);
});

test('the details are shown, then copied, and hold no one’s data', async () => {
  await page.getByRole('tab', { name: 'Backup', exact: true }).click();
  const stored = await everything();
  await page.getByRole('button', { name: 'Show details' }).click();
  const details = page.getByRole('textbox', { name: 'Details for a bug report' });
  // Shown, and with the focus, since the button that showed them is gone.
  await page.locator('textarea.details:focus').waitFor();
  const text = await details.inputValue();
  const version = await page.evaluate(() => chrome.runtime.getManifest().version);
  assert.ok(text.startsWith(`Atria ${version} (Chromium)`), text);
  assert.match(text, /^- quick-notes \S+, bundled, running, /m);
  assert.match(text, /^Language: auto, showing en ltr/m);
  assert.ok(!text.includes(NOTE), text);

  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.getByRole('button', { name: 'Copy details' }).click();
  await page.getByRole('status').filter({ hasText: 'Copied.' }).waitFor();
  assert.equal(await page.evaluate(() => navigator.clipboard.readText()), text);
  // Showing and copying them stored nothing.
  assert.deepEqual(await everything(), stored);
});

test('debug mode logs nothing until it is turned on', async () => {
  assert.deepEqual(
    logged.filter((line) => line.startsWith('[atria]')),
    [],
  );
  const address = await page.evaluate(() => chrome.runtime.getURL('newtab.html'));
  const debugging = await context.newPage();
  watch(debugging);
  await debugging.goto(`${address}?debug`);
  await debugging.locator('.widget.is-visible').waitFor();
  await debugging.evaluate(() => chrome.storage.local.set({ 'plugin-data:quick-notes': {} }));
  for (const line of [
    /^\[atria\] start quick-notes /,
    /^\[atria\] started quick-notes \d+ ms$/,
    /^\[atria\] storage plugin-data:quick-notes$/,
  ]) {
    await assert.doesNotReject(async () => {
      for (let tries = 0; !logged.some((text) => line.test(text)); tries += 1) {
        if (tries > 40) throw new Error(`not logged: ${line}\n${logged.join('\n')}`);
        await debugging.waitForTimeout(50);
      }
    });
  }
  const lines = logged.filter((text) => text.startsWith('[atria]'));
  assert.deepEqual(
    lines.filter((text) => text.endsWith(' ')),
    [],
    'no line ends in a space',
  );
  // Only the key: the note itself never reaches the console.
  assert.ok(!logged.some((text) => text.includes(NOTE)));
  await debugging.close();
});
