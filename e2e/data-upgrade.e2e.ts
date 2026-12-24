/**
 * An update must keep everything a person set up. Each file in fixtures/upgrade is what a release
 * stored, recorded with upgrade-fixture.ts. This build starts on top of it and has to show all of it.
 */
import assert from 'node:assert/strict';
import { mkdtemp, readdir, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { test } from 'node:test';
import type { BrowserContext, Page } from 'playwright-core';
import { launchWithExtension } from './chromium.ts';

const EXTENSION = resolve('dist/e2e');
const FIXTURES = resolve('e2e/fixtures/upgrade');

interface Fixture {
  version: string;
  storage: Record<string, unknown>;
  images: Record<string, string>;
  localStorage: Record<string, string>;
}
interface StoredPlugin {
  id: string;
  enabled: boolean;
  placement?: string | null;
  position?: { x: number; y: number } | null;
  granted: unknown;
}

const stored = (page: Page, key: string) =>
  page.evaluate(async (k) => (await chrome.storage.local.get(k))[k], key);

/** Puts back what the release stored, as if it had just been updated. */
async function restore(page: Page, fixture: Fixture) {
  await page.evaluate(async ({ storage, images, localStorage: cached }) => {
    await chrome.storage.local.clear();
    await chrome.storage.local.set(storage);
    for (const [key, value] of Object.entries(cached)) localStorage.setItem(key, value);
    const db = await new Promise<IDBDatabase>((done, fail) => {
      const request = indexedDB.open('atria', 1);
      request.onupgradeneeded = () => request.result.createObjectStore('images');
      request.onsuccess = () => done(request.result);
      request.onerror = () => fail(request.error);
    });
    for (const [key, uri] of Object.entries(images)) {
      // Not fetch(): the page's own policy does not allow data: addresses.
      const [head = '', base64 = ''] = uri.split(',');
      const bytes = Uint8Array.from(atob(base64), (char) => char.charCodeAt(0));
      const blob = new Blob([bytes], { type: head.slice(5, head.indexOf(';')) });
      await new Promise<void>((done, fail) => {
        const transaction = db.transaction('images', 'readwrite');
        transaction.objectStore('images').put(blob, key);
        transaction.oncomplete = () => done();
        transaction.onerror = () => fail(transaction.error);
      });
    }
    db.close();
  }, fixture);
}

const versions = (await readdir(FIXTURES)).filter((file) => file.endsWith('.json')).sort();
assert.ok(versions.length > 0, 'there is at least one recorded release');

for (const file of versions) {
  test(`an update from ${file.replace('.json', '')} keeps settings, notes and plugins`, async () => {
    const fixture = JSON.parse(await readFile(join(FIXTURES, file), 'utf8')) as Fixture;
    const before = fixture.storage as {
      settings: { theme: string; language: string; background: Record<string, unknown> };
      plugins: StoredPlugin[];
      'plugin-data:quick-notes': { note: string };
      'plugin-data:saver': { count: number };
    };
    const profile = await mkdtemp(join(tmpdir(), 'atria-upgrade-'));
    let context: BrowserContext | undefined;
    const errors: string[] = [];
    try {
      context = await launchWithExtension(profile, EXTENSION, {
        viewport: { width: 1440, height: 900 },
        colorScheme: 'light',
        locale: 'en-US',
      });
      const page = await context.newPage();
      page.on('pageerror', (error) => errors.push(String(error)));
      page.on('console', (message) => {
        const fromPage = /newtab\.html|newtab\.js|boot\.js/.test(message.location().url);
        if (message.type() === 'error' && fromPage) errors.push(message.text().slice(0, 300));
      });
      
      // Restore from a page that ignores storage changes, so no plugin starts early.
      const setup = await context.newPage();
      await setup.addInitScript(() => {
        chrome.storage.onChanged.addListener = () => {};
      });
      await setup.goto('chrome://newtab/');
      await setup.waitForSelector('.background');
      await restore(setup, fixture);
      await setup.close();

      await page.goto('chrome://newtab/');
      await page.waitForSelector('.background');

      // The look: theme, language and the background image.
      const root = page.locator('html');
      assert.equal(await root.getAttribute('data-scheme'), before.settings.theme);
      assert.equal(await root.getAttribute('lang'), before.settings.language);
      assert.equal(await root.getAttribute('dir'), 'rtl');
      assert.equal(await root.getAttribute('data-background'), 'image');
      await page.locator('.background-image').waitFor();

      // Every plugin runs where it was, or stays off.
      const frame = (slot: string, id: string) =>
        page.locator(`[data-slot=${slot}] iframe[data-plugin=${id}].is-visible`);
      await frame('free', 'clock').waitFor();
      await frame('top-left', 'quick-notes').waitFor();
      assert.equal(await page.locator('iframe[data-plugin=bookmarks]').count(), 0);
      const saver = page.frameLocator('iframe[data-plugin=saver]');
      const starts = before['plugin-data:saver'].count + 1;
      await saver.getByText(`Started ${starts} times`).waitFor();

      // The note comes back as it was written.
      const note = page.frameLocator('iframe[data-plugin=quick-notes]').getByRole('textbox');
      assert.equal(await note.inputValue(), before['plugin-data:quick-notes'].note);

      // Nothing was dropped or changed in storage, only added to.
      const settings = (await stored(page, 'settings')) as typeof before.settings;
      assert.equal(settings.theme, before.settings.theme);
      assert.equal(settings.language, before.settings.language);
      for (const [key, value] of Object.entries(before.settings.background)) {
        assert.deepEqual(settings.background[key], value, `background.${key}`);
      }
      const plugins = (await stored(page, 'plugins')) as StoredPlugin[];
      assert.deepEqual(
        plugins.map(({ id, enabled, placement, position, granted }) => ({
          id,
          enabled,
          placement: placement ?? null,
          position: position ?? null,
          granted,
        })),
        before.plugins.map(({ id, enabled, placement, position, granted }) => ({
          id,
          enabled,
          placement: placement ?? null,
          position: position ?? null,
          granted,
        })),
      );
      for (const key of Object.keys(fixture.storage)) {
        if (key.startsWith('plugin-') && key !== 'plugin-data:saver') {
          assert.deepEqual(await stored(page, key), fixture.storage[key], key);
        }
      }
      // Nothing asks to be approved again, and nothing failed.
      await page.getByRole('button', { name: 'تنظیمات', exact: true }).click();
      await page.locator('#settings-tab-plugins').click();
      await page.locator('.plugin').first().waitFor();
      // Only the installed list, which comes first. The included plugins use the same class.
      assert.equal(
        await page.locator('.plugin-list').first().locator('.plugin').count(),
        before.plugins.length,
      );
      assert.equal(await page.locator('.plugin .error, .plugin .notice').count(), 0);
      assert.deepEqual(errors, []);
    } finally {
      await context?.close();
      await rm(profile, { recursive: true, force: true });
    }
  });
}
