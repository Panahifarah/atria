/**
 * Regression test for Quick Notes durability when the tab closes right after typing.
 * Uses its own temporary Chromium profile and does not open a local server.
 */
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { test } from 'node:test';
import type { BrowserContext, Page } from 'playwright-core';
import { launchWithExtension } from './chromium.ts';

const EXTENSION = resolve('dist/e2e');

async function openTab(context: BrowserContext): Promise<Page> {
  const page = await context.newPage();
  await page.goto('chrome://newtab/');
  await page.waitForSelector('.background');
  return page;
}

test('a typed note survives closing the tab immediately', async () => {
  const profile = await mkdtemp(join(tmpdir(), 'atria-quick-notes-e2e-'));
  let context: BrowserContext | undefined;
  try {
    context = await launchWithExtension(profile, EXTENSION, {
      viewport: { width: 1000, height: 800 },
      colorScheme: 'light',
    });

    const page = await openTab(context);
    await page.getByRole('button', { name: 'Settings', exact: true }).click();
    await page.getByRole('tab', { name: 'Plugins', exact: true }).click();
    await page.getByRole('button', { name: 'Add Quick Notes' }).click();
    await page.getByRole('button', { name: 'Add plugin' }).click();
    await page.getByRole('switch', { name: 'Turn on Quick Notes' }).waitFor();
    await page.keyboard.press('Escape');

    const note = page.frameLocator('iframe[data-plugin=quick-notes]').getByRole('textbox');
    await note.waitFor();
    await note.click();
    const sentence = 'Remember to water the plants before leaving.';
    await page.keyboard.type(sentence, { delay: 15 });
    await page.close({ runBeforeUnload: false });

    const fresh = await openTab(context);
    try {
      const freshNote = fresh.frameLocator('iframe[data-plugin=quick-notes]').getByRole('textbox');
      await freshNote.waitFor();
      assert.equal(await freshNote.inputValue(), sentence);
      const stored = await fresh.evaluate(async () => {
        const result = await chrome.storage.local.get('plugin-data:quick-notes');
        return result['plugin-data:quick-notes'] as { note?: unknown } | undefined;
      });
      assert.equal(stored?.note, sentence);
    } finally {
      await fresh.close();
    }
  } finally {
    await context?.close();
    await rm(profile, { recursive: true, force: true });
  }
});
