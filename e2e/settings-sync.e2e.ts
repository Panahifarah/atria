/**
 * Settings live sync, upload safety, close focus and built-in palette contrast, driven in Chromium.
 * Set CHROMIUM_PATH if Chromium is not /usr/bin/chromium. This file is self-contained and uses a
 * temporary profile; it never binds port 4399.
 */
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { after, afterEach, before, test } from 'node:test';
import type { BrowserContext, Page } from 'playwright-core';
import { launchWithExtension } from './chromium.ts';

const EXTENSION = resolve('dist/e2e');

let context: BrowserContext;
let profile: string;
const pages: Page[] = [];
const pageErrors: string[] = [];

before(async () => {
  profile = await mkdtemp(join(tmpdir(), 'atria-settings-e2e-'));
  context = await launchWithExtension(profile, EXTENSION, {
    viewport: { width: 1440, height: 900 },
    colorScheme: 'light',
  });
});

afterEach(async () => {
  for (const page of pages.splice(0)) await page.close().catch(() => {});
});

after(async () => {
  await context?.close();
  await rm(profile, { recursive: true, force: true });
});

async function openTab(): Promise<Page> {
  const page = await context.newPage();
  pages.push(page);
  page.on('pageerror', (error) => pageErrors.push(String(error)));
  await page.goto('chrome://newtab/');
  await page.waitForSelector('.background');
  return page;
}

async function reset(): Promise<void> {
  const page = await openTab();
  await page.evaluate(async () => {
    await chrome.storage.local.clear();
    localStorage.clear();
    await new Promise<void>((resolve) => {
      const request = indexedDB.deleteDatabase('atria');
      request.onsuccess = () => resolve();
      request.onerror = () => resolve();
      request.onblocked = () => resolve();
    });
  });
}

const openSettings = async (page: Page, tab: string) => {
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  await page.getByRole('tab', { name: tab, exact: true }).click();
};

const stored = <T = unknown>(page: Page, key: string): Promise<T> =>
  page.evaluate(async (k) => (await chrome.storage.local.get(k))[k], key) as Promise<T>;

type StoredSettings = {
  theme?: string;
  background?: { kind?: string; color?: string; imageId?: string | null; veil?: number };
  search?: { engine?: string; customUrl?: string; newTab?: boolean };
};
const storedSettings = (page: Page) => stored<StoredSettings | undefined>(page, 'settings');

function imageKeys(page: Page): Promise<string[]> {
  return page.evaluate(
    () =>
      new Promise<string[]>((resolve, reject) => {
        const request = indexedDB.open('atria', 1);
        request.onupgradeneeded = () => {
          request.result.createObjectStore('images');
        };
        request.onerror = () => reject(request.error);
        request.onsuccess = () => {
          const db = request.result;
          if (!db.objectStoreNames.contains('images')) {
            db.close();
            resolve([]);
            return;
          }
          const transaction = db.transaction('images', 'readonly');
          const keys = transaction.objectStore('images').getAllKeys();
          transaction.oncomplete = () => {
            db.close();
            resolve(keys.result.map(String));
          };
          transaction.onerror = () => {
            db.close();
            reject(transaction.error);
          };
        };
      }),
  );
}

async function waitUntil(check: () => Promise<boolean>, timeoutMs = 4000): Promise<boolean> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (await check()) return true;
    await new Promise((done) => setTimeout(done, 50));
  }
  return check();
}

async function holdSettingsLock(page: Page): Promise<void> {
  await page.evaluate(() => {
    const state = window as unknown as { locked?: boolean; release?: () => void };
    state.locked = false;
    void navigator.locks.request('atria:settings', () => {
      state.locked = true;
      return new Promise<void>((resolve) => {
        state.release = () => resolve();
      });
    });
  });
  await page.waitForFunction(() => (window as unknown as { locked?: boolean }).locked === true);
}

async function releaseSettingsLock(page: Page): Promise<void> {
  await page.evaluate(() => {
    (window as unknown as { release?: () => void }).release?.();
  });
}

function parseColor(value: string): [number, number, number] {
  const text = value.trim();
  const hex = /^#([0-9a-f]{6})$/i.exec(text);
  if (hex) {
    const n = parseInt(hex[1]!, 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  }
  const channels = (text.match(/[\d.]+/g) ?? []).map(Number);
  assert.ok(channels.length >= 3, `Expected a color, got ${value}`);
  return [channels[0]!, channels[1]!, channels[2]!];
}

function luminance([r, g, b]: [number, number, number]): number {
  const linear = (channel: number) => {
    const value = channel / 255;
    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * linear(r) + 0.7152 * linear(g) + 0.0722 * linear(b);
}

function contrast(a: [number, number, number], b: [number, number, number]): number {
  const first = luminance(a);
  const second = luminance(b);
  return (Math.max(first, second) + 0.05) / (Math.min(first, second) + 0.05);
}

test('every built-in background color keeps ground ink, soft ink and accent readable', async () => {
  await reset();
  const page = await openTab();
  await openSettings(page, 'Appearance');
  await page.getByRole('radio', { name: 'Color', exact: true }).check();
  const swatches = page.locator('.swatches .swatch');
  assert.equal(await swatches.count(), 7, 'seven built-in colors');
  assert.ok(
    await waitUntil(
      async () => (await page.locator('.swatches .swatch[aria-pressed="true"]').count()) === 1,
    ),
    'the default Color choice is one of the built-in swatches',
  );
  const labels: string[] = [];
  for (let index = 0; index < 7; index++) {
    const swatch = swatches.nth(index);
    const label = (await swatch.getAttribute('aria-label'))!;
    labels.push(label);
    await swatch.click();
    assert.ok(
      await waitUntil(
        async () =>
          await page.evaluate((expected) => {
            const root = getComputedStyle(document.documentElement);
            const pressed = document
              .querySelector('.swatch[aria-pressed="true"]')
              ?.getAttribute('aria-label');
            const background = root.getPropertyValue('--background-color').trim();
            return pressed === expected && background.toLowerCase() === expected.toLowerCase();
          }, label),
      ),
      `${label} was applied`,
    );
    const colors = await page.evaluate(() => {
      const root = getComputedStyle(document.documentElement);
      const swatch = document.querySelector<HTMLElement>('.swatch[aria-pressed="true"]')!;
      return {
        ground: document.documentElement.dataset.ground,
        background: getComputedStyle(swatch).backgroundColor,
        ink: root.getPropertyValue('--ground-ink').trim(),
        soft: root.getPropertyValue('--ground-ink-soft').trim(),
        accent: root.getPropertyValue('--ground-accent').trim(),
      };
    });
    const background = parseColor(colors.background);
    const ink = contrast(parseColor(colors.ink), background);
    const soft = contrast(parseColor(colors.soft), background);
    const accent = contrast(parseColor(colors.accent), background);
    const details = `${label} (${colors.ground} ground): ink ${colors.ink} ${ink.toFixed(2)}, soft ${colors.soft} ${soft.toFixed(2)}, accent ${colors.accent} ${accent.toFixed(2)}`;
    assert.ok(ink >= 4.5, `ink contrast >= 4.5: ${details}`);
    assert.ok(soft >= 4.5, `soft ink contrast >= 4.5: ${details}`);
    assert.ok(accent >= 3, `accent contrast >= 3: ${details}`);
  }
  assert.equal(new Set(labels).size, 7, 'seven distinct built-in colors');
});

test('closing settings returns focus to the search bar so typing works immediately', async () => {
  await reset();
  const page = await openTab();
  const input = page.locator('.search-input');
  const panel = page.locator('dialog.panel');
  const focusedIsInput = () =>
    page.evaluate(() => document.activeElement?.classList.contains('search-input') === true);

  await openSettings(page, 'Appearance');
  await page.keyboard.press('Escape');
  await panel.waitFor({ state: 'detached' });
  assert.equal(await focusedIsInput(), true, 'Escape returns focus to the search input');
  await page.keyboard.type('escape');
  assert.equal(await input.inputValue(), 'escape');

  await input.press('Escape');
  assert.ok(await waitUntil(async () => (await input.inputValue()) === ''), 'search text cleared');
  await openSettings(page, 'Search');
  await page.getByRole('button', { name: 'Close settings', exact: true }).click();
  await panel.waitFor({ state: 'detached' });
  assert.equal(await focusedIsInput(), true, 'the close button returns focus to the search input');
  await page.keyboard.type('button');
  assert.equal(await input.inputValue(), 'button');

  await input.press('Escape');
  assert.ok(await waitUntil(async () => (await input.inputValue()) === ''), 'search text cleared');
  await openSettings(page, 'Appearance');
  await page.mouse.click(100, 100);
  await panel.waitFor({ state: 'detached' });
  assert.equal(await focusedIsInput(), true, 'the backdrop returns focus to the search input');
  await page.keyboard.type('backdrop');
  assert.equal(await input.inputValue(), 'backdrop');
});

test('open Appearance controls follow another tab and keep an unsaved draft', async () => {
  await reset();
  const [a, b] = [await openTab(), await openTab()];
  await a.bringToFront();
  await openSettings(a, 'Appearance');
  await b.bringToFront();
  await openSettings(b, 'Appearance');

  // Choosing Image without an image yet is a local draft, not a stored choice.
  await a.bringToFront();
  await a.getByRole('radio', { name: 'Image', exact: true }).check();
  await a.getByText('Choose an image').waitFor();

  // An unrelated external setting does not wipe that draft.
  await b.bringToFront();
  await b.getByRole('radio', { name: 'Light', exact: true }).check();
  assert.ok(
    await waitUntil(async () => (await storedSettings(b))?.theme === 'light'),
    'B saved the light theme',
  );
  assert.equal(await a.getByRole('radio', { name: 'Image', exact: true }).isChecked(), true);
  assert.equal(await a.getByText('Choose an image').isVisible(), true);

  // A stored background change in the other tab reaches the open controls.
  await b.getByRole('radio', { name: 'Color', exact: true }).check();
  assert.ok(
    await waitUntil(async () => (await storedSettings(b))?.background?.kind === 'color'),
    'B saved the color background',
  );
  assert.ok(
    await waitUntil(
      async () =>
        (await a.getByRole('radio', { name: 'Color', exact: true }).isChecked()) &&
        (await a.locator('.swatches').count()) === 1,
      2000,
    ),
    `A controls follow stored background kind, got ${await a.evaluate(() => [...document.querySelectorAll('.panel input[type=radio]:checked')].map((input) => input.closest('label')?.textContent?.trim()).join())}`,
  );
  assert.equal(await a.getByRole('radio', { name: 'Image', exact: true }).isChecked(), false);
  assert.equal(await a.locator('.swatches').count(), 1);
});

test('open Search controls follow another tab and keep an unsaved draft', async () => {
  await reset();
  const [a, b] = [await openTab(), await openTab()];
  await a.bringToFront();
  await openSettings(a, 'Search');

  // A picks Custom and types an invalid address: both are unsaved local drafts.
  await a.getByLabel('Search engine').selectOption('custom');
  await a.getByLabel('Search address').fill('https://example.com/search');

  // B changes a different search setting.
  await b.bringToFront();
  await openSettings(b, 'Search');
  await b.getByRole('switch', { name: /Open in a new tab/ }).click();
  assert.ok(
    await waitUntil(async () => (await storedSettings(b))?.search?.newTab === true),
    'B saved newTab',
  );
  assert.equal(await a.getByLabel('Search engine').inputValue(), 'custom');
  assert.equal(await a.getByLabel('Search address').inputValue(), 'https://example.com/search');

  // An external engine choice updates A and drops the custom draft.
  await b.getByLabel('Search engine').selectOption('google');
  assert.ok(
    await waitUntil(async () => (await storedSettings(b))?.search?.engine === 'google'),
    'B saved Google',
  );
  assert.ok(
    await waitUntil(
      async () => (await a.getByLabel('Search engine').inputValue()) === 'google',
      2000,
    ),
    `A engine follows stored, got ${await a.getByLabel('Search engine').inputValue()}`,
  );
  assert.equal(await a.getByLabel('Search address').count(), 0);

  // A working custom engine and address in B appear in A as well.
  await b.getByLabel('Search engine').selectOption('custom');
  await b.getByLabel('Search address').fill('https://search.example/?q=%s');
  assert.ok(
    await waitUntil(async () => {
      const settings = await storedSettings(b);
      return (
        settings?.search?.engine === 'custom' &&
        settings?.search?.customUrl === 'https://search.example/?q=%s'
      );
    }),
    'B saved the custom search address',
  );
  assert.ok(
    await waitUntil(
      async () => (await a.getByLabel('Search engine').inputValue()) === 'custom',
      2000,
    ),
    `A custom engine follows stored, got ${await a.getByLabel('Search engine').inputValue()}`,
  );
  assert.equal(await a.getByLabel('Search address').inputValue(), 'https://search.example/?q=%s');
});

test('open plugin options follow another tab', async () => {
  await reset();
  const a = await openTab();
  await openSettings(a, 'Plugins');
  await a.getByRole('button', { name: 'Add Clock' }).click();
  await a.getByRole('button', { name: 'Add plugin' }).click();
  await a.getByRole('switch', { name: 'Turn on Clock' }).waitFor();
  await a.getByLabel('Options for Clock').click();
  const hoursA = a.getByLabel('Hours');
  await hoursA.waitFor();
  assert.equal(await hoursA.inputValue(), 'auto');

  const b = await openTab();
  await openSettings(b, 'Plugins');
  await b.getByLabel('Options for Clock').click();
  await b.getByLabel('Hours').selectOption('h23');
  assert.ok(
    await waitUntil(
      async () => ((await stored(b, 'plugin-config:clock')) as { hours?: string })?.hours === 'h23',
    ),
    'B saved the clock option',
  );
  assert.ok(
    await waitUntil(async () => (await hoursA.inputValue()) === 'h23', 2000),
    `A plugin option follows stored, got ${await hoursA.inputValue()}`,
  );
});

test('settings changed in another tab while writes are locked still reach this tab', async () => {
  await reset();
  const [a, b, blocker] = [await openTab(), await openTab(), await openTab()];
  await a.bringToFront();
  await openSettings(a, 'Appearance');
  await b.bringToFront();
  await openSettings(b, 'Appearance');

  await holdSettingsLock(blocker);

  // B switches to Dark first; its write waits for the lock.
  await b.bringToFront();
  await b.getByRole('radio', { name: 'Dark', exact: true }).check();
  // A then changes the background while it has not seen B's stored theme yet.
  await a.bringToFront();
  await a.getByRole('radio', { name: 'Color', exact: true }).check();
  // Local controls update right away, without waiting for blocked storage writes.
  assert.equal(await a.getByRole('radio', { name: 'Color', exact: true }).isChecked(), true);
  assert.equal(await a.locator('html').getAttribute('data-background'), 'color');

  await releaseSettingsLock(blocker);
  assert.ok(
    await waitUntil(async () => {
      const settings = await storedSettings(a);
      return settings?.theme === 'dark' && settings.background?.kind === 'color';
    }),
    'both changes reached storage',
  );
  assert.ok(
    await waitUntil(
      async () => (await a.locator('html').getAttribute('data-scheme')) === 'dark',
      2000,
    ),
    `A scheme follows the stored theme, got ${await a.locator('html').getAttribute('data-scheme')}`,
  );
  assert.equal(await a.getByRole('radio', { name: 'Dark', exact: true }).isChecked(), true);
  assert.equal(await a.getByRole('radio', { name: 'Color', exact: true }).isChecked(), true);
});

test('a rejected settings write is handled and returns the page to the stored settings', async () => {
  await reset();
  const page = await openTab();
  await openSettings(page, 'Appearance');
  await page.evaluate(() => {
    const state = window as unknown as {
      unhandled?: string[];
      rejected?: number;
      left?: string[];
    };
    state.unhandled = [];
    state.rejected = 0;
    state.left = [];
    window.addEventListener('unhandledrejection', (event) =>
      state.unhandled!.push(String(event.reason)),
    );
    // Every scheme the page leaves, also one that it shows only for a moment.
    new MutationObserver((records) => {
      for (const { oldValue } of records) state.left!.push(oldValue ?? '');
    }).observe(document.documentElement, {
      attributeFilter: ['data-scheme'],
      attributeOldValue: true,
    });
    const local = chrome.storage.local;
    const original = (local.set as (...args: unknown[]) => Promise<void>).bind(local);
    const patched = local as unknown as {
      set: (...args: unknown[]) => Promise<void>;
    };
    patched.set = (items, ...rest) => {
      if (typeof items === 'object' && items !== null && 'settings' in items) {
        state.rejected! += 1;
        return Promise.reject(new Error('Simulated settings write failure'));
      }
      return original(items, ...rest);
    };
  });
  const seen = () =>
    page.evaluate(() => {
      const { rejected, left } = window as unknown as { rejected: number; left: string[] };
      return { rejected, left };
    });

  // Not check(): the page goes back to System when the write fails, sometimes before check() has
  // looked at the radio, and check() then fails.
  await page.getByRole('radio', { name: 'Dark', exact: true }).click();
  assert.ok(
    await waitUntil(
      async () =>
        (await seen()).rejected > 0 &&
        (await page.getByRole('radio', { name: 'System', exact: true }).isChecked()) &&
        (await page.locator('html').getAttribute('data-scheme')) === 'light',
      2000,
    ),
    `the optimistic theme reverted to stored; scheme is ${await page.locator('html').getAttribute('data-scheme')}`,
  );
  assert.ok((await seen()).left.includes('dark'), 'the page was dark before it went back');
  assert.notEqual((await storedSettings(page))?.theme, 'dark');
  const unhandled = await page.evaluate(
    () => (window as unknown as { unhandled?: string[] }).unhandled ?? [],
  );
  assert.deepEqual(unhandled, []);
});

test('an image upload finishing after choosing Open sky is ignored and its blob is removed', async () => {
  await reset();
  const page = await openTab();
  await openSettings(page, 'Appearance');
  await page.evaluate(() => {
    const state = window as unknown as { imageOps?: { put: number; delete: number } };
    state.imageOps = { put: 0, delete: 0 };
    const proto = IDBObjectStore.prototype as unknown as {
      put: (this: IDBObjectStore, ...args: unknown[]) => IDBRequest;
      delete: (this: IDBObjectStore, ...args: unknown[]) => IDBRequest;
    };
    const put = proto.put;
    const remove = proto.delete;
    proto.put = function (this: IDBObjectStore, ...args: unknown[]) {
      state.imageOps!.put += 1;
      return put.apply(this, args);
    };
    proto.delete = function (this: IDBObjectStore, ...args: unknown[]) {
      state.imageOps!.delete += 1;
      return remove.apply(this, args);
    };
  });
  await page.getByRole('radio', { name: 'Image', exact: true }).check();
  const photo = await page.evaluate(async () => {
    const canvas = new OffscreenCanvas(6000, 4000);
    const context = canvas.getContext('2d')!;
    const gradient = context.createLinearGradient(0, 0, 6000, 4000);
    gradient.addColorStop(0, '#f6d365');
    gradient.addColorStop(1, '#2b5876');
    context.fillStyle = gradient;
    context.fillRect(0, 0, 6000, 4000);
    for (let index = 0; index < 200; index++) {
      context.fillStyle = `hsl(${index * 13} 60% 50%)`;
      context.fillRect((index * 137) % 6000, (index * 251) % 4000, 400, 300);
    }
    const blob = await canvas.convertToBlob({ type: 'image/jpeg', quality: 0.9 });
    return [...new Uint8Array(await blob.arrayBuffer())];
  });
  await page
    .locator('input[type=file]')
    .setInputFiles({ name: 'large.jpg', mimeType: 'image/jpeg', buffer: Buffer.from(photo) });
  // Switch away immediately, while the large photo is still being processed.
  await page.getByRole('radio', { name: 'Open sky', exact: true }).check();

  const finished = await waitUntil(async () => {
    const ops = await page.evaluate(
      () => (window as unknown as { imageOps?: { put: number; delete: number } }).imageOps!,
    );
    if (ops.put === 0) return false;
    if (ops.delete > 0) return true;
    // On the broken build the late upload commits an image background instead.
    return (await storedSettings(page))?.background?.kind === 'image';
  }, 10000);
  assert.ok(finished, 'the upload finished processing');

  assert.equal((await storedSettings(page))?.background?.kind, 'default');
  assert.equal(await page.locator('.background-image').count(), 0);
  assert.equal(await page.locator('.open-sky').count(), 1);
  assert.ok(
    await waitUntil(async () => (await imageKeys(page)).length === 0, 2000),
    `the cancelled image blob was removed, found ${JSON.stringify(await imageKeys(page))}`,
  );
});

test('a failed settings write keeps the previous background image intact', async () => {
  await reset();
  const page = await openTab();
  await openSettings(page, 'Appearance');
  await page.getByRole('radio', { name: 'Image', exact: true }).check();
  const makePhoto = (fill: string) =>
    page.evaluate(async (color) => {
      const canvas = new OffscreenCanvas(64, 64);
      const context = canvas.getContext('2d')!;
      context.fillStyle = color;
      context.fillRect(0, 0, 64, 64);
      const blob = await canvas.convertToBlob({ type: 'image/png' });
      return [...new Uint8Array(await blob.arrayBuffer())];
    }, fill);
  await page.locator('input[type=file]').setInputFiles({
    name: 'old.png',
    mimeType: 'image/png',
    buffer: Buffer.from(await makePhoto('#336699')),
  });
  await page.waitForSelector('.background-image');
  assert.ok(
    await waitUntil(async () => (await storedSettings(page))?.background?.imageId != null),
    'the old image was committed',
  );
  const oldId = (await storedSettings(page))!.background!.imageId!;

  await page.evaluate(() => {
    const state = window as unknown as { unhandled?: string[] };
    state.unhandled = [];
    window.addEventListener('unhandledrejection', (event) =>
      state.unhandled!.push(String(event.reason)),
    );
    const local = chrome.storage.local;
    const original = (local.set as (...args: unknown[]) => Promise<void>).bind(local);
    const patched = local as unknown as {
      set: (...args: unknown[]) => Promise<void>;
    };
    patched.set = (items, ...rest) => {
      if (typeof items === 'object' && items !== null && 'settings' in items) {
        return Promise.reject(new Error('Simulated settings write failure'));
      }
      return original(items, ...rest);
    };
  });
  await page.locator('input[type=file]').setInputFiles({
    name: 'new.png',
    mimeType: 'image/png',
    buffer: Buffer.from(await makePhoto('#993366')),
  });
  assert.ok(
    await waitUntil(async () => {
      const errorShown = (await page.getByText('The image could not be saved.').count()) > 0;
      const unhandled = await page.evaluate(
        () => (window as unknown as { unhandled?: string[] }).unhandled?.length ?? 0,
      );
      return errorShown || unhandled > 0;
    }, 4000),
    'the failed upload settled',
  );

  assert.ok(
    (await page.getByText('The image could not be saved.').count()) > 0,
    'the user is told the image was not saved',
  );
  assert.equal((await storedSettings(page))?.background?.imageId, oldId);
  assert.equal(await page.locator('.background-image').count(), 1);
  assert.ok(
    await waitUntil(async () => {
      const ids = await imageKeys(page);
      return ids.length === 1 && ids[0] === oldId;
    }, 2000),
    `the old image blob survives and the new one is removed, found ${JSON.stringify(await imageKeys(page))}`,
  );
  const unhandled = await page.evaluate(
    () => (window as unknown as { unhandled?: string[] }).unhandled ?? [],
  );
  assert.deepEqual(unhandled, []);
});

test('a successful image upload removes leftover image blobs', async () => {
  await reset();
  const page = await openTab();
  await openSettings(page, 'Appearance');
  await page.evaluate(async () => {
    await new Promise<void>((resolve, reject) => {
      const request = indexedDB.open('atria', 1);
      request.onupgradeneeded = () => request.result.createObjectStore('images');
      request.onerror = () => reject(request.error);
      request.onsuccess = () => {
        const db = request.result;
        const transaction = db.transaction('images', 'readwrite');
        transaction.objectStore('images').put(new Blob(['leftover']), 'leftover');
        transaction.oncomplete = () => {
          db.close();
          resolve();
        };
        transaction.onerror = () => {
          db.close();
          reject(transaction.error);
        };
      };
    });
  });
  await page.getByRole('radio', { name: 'Image', exact: true }).check();
  const photo = await page.evaluate(async () => {
    const canvas = new OffscreenCanvas(64, 64);
    const context = canvas.getContext('2d')!;
    context.fillStyle = '#336699';
    context.fillRect(0, 0, 64, 64);
    const blob = await canvas.convertToBlob({ type: 'image/png' });
    return [...new Uint8Array(await blob.arrayBuffer())];
  });
  await page
    .locator('input[type=file]')
    .setInputFiles({ name: 'new.png', mimeType: 'image/png', buffer: Buffer.from(photo) });
  await waitUntil(async () => (await storedSettings(page))?.background?.imageId != null);
  const id = (await storedSettings(page))!.background!.imageId!;
  assert.ok(
    await waitUntil(async () => {
      const ids = await imageKeys(page);
      return ids.length === 1 && ids[0] === id;
    }, 4000),
    `leftovers should be removed after a successful save, found ${JSON.stringify(await imageKeys(page))}`,
  );
});

test('a fast Custom search choice made while the panel mounts is kept', async () => {
  await reset();
  const page = await openTab();
  const states = await page.evaluate(async () => {
    // Everything here runs in microtasks, before passive effects can flush on rAF/timeout.
    const tick = async (count = 10) => {
      for (let index = 0; index < count; index++) await Promise.resolve();
    };
    (document.querySelector('.settings-button') as HTMLElement).click();
    await tick();
    const searchTab = [...document.querySelectorAll<HTMLButtonElement>('.tabs button')].find(
      (button) => button.textContent?.trim() === 'Search',
    );
    if (!searchTab) throw new Error('Search tab did not render');
    searchTab.click();
    await tick();
    const select = document.querySelector<HTMLSelectElement>('.panel select');
    if (!select) throw new Error('Engine select did not render');
    select.value = 'custom';
    select.dispatchEvent(new Event('change', { bubbles: true }));
    await tick();
    const address = document.querySelector<HTMLInputElement>('.panel input[type="url"]');
    if (!address) throw new Error('Search address did not appear for custom engine');
    address.value = 'https://example.com/search';
    address.dispatchEvent(new Event('input', { bubbles: true }));
    await tick();
    const before = { engine: select.value, address: address.value };
    // Give the passive effect that was queued on mount time to run (rAF or 35 ms fallback).
    await new Promise((done) => setTimeout(done, 120));
    const selectAfter = document.querySelector<HTMLSelectElement>('.panel select');
    const addressAfter = document.querySelector<HTMLInputElement>('.panel input[type="url"]');
    return {
      before,
      after: {
        engine: selectAfter?.value ?? null,
        address: addressAfter?.value ?? null,
        addressVisible: Boolean(addressAfter),
      },
    };
  });
  assert.deepEqual(states.before, {
    engine: 'custom',
    address: 'https://example.com/search',
  });
  assert.deepEqual(states.after, {
    engine: 'custom',
    address: 'https://example.com/search',
    addressVisible: true,
  });
});

test('a fast Image background choice made while Appearance mounts is kept', async () => {
  await reset();
  const page = await openTab();
  const states = await page.evaluate(async () => {
    const tick = async (count = 10) => {
      for (let index = 0; index < count; index++) await Promise.resolve();
    };
    (document.querySelector('.settings-button') as HTMLElement).click();
    await tick();
    const radios = () => [
      ...document.querySelectorAll<HTMLInputElement>('.panel input[type="radio"]'),
    ];
    const imageRadio = radios().find(
      (input) => input.closest('label')?.textContent?.trim() === 'Image',
    );
    if (!imageRadio) throw new Error('Image radio did not render');
    imageRadio.click();
    await tick();
    const before = {
      checked: radios()
        .filter((input) => input.checked)
        .map((input) => input.closest('label')?.textContent?.trim()),
      chooseVisible: document.body.textContent?.includes('Choose an image') ?? false,
    };
    await new Promise((done) => setTimeout(done, 120));
    const after = {
      checked: radios()
        .filter((input) => input.checked)
        .map((input) => input.closest('label')?.textContent?.trim()),
      chooseVisible: document.body.textContent?.includes('Choose an image') ?? false,
    };
    return { before, after };
  });
  assert.ok(states.before.checked.includes('Image'), JSON.stringify(states.before));
  assert.ok(states.before.chooseVisible, JSON.stringify(states.before));
  assert.ok(states.after.checked.includes('Image'), JSON.stringify(states.after));
  assert.ok(states.after.chooseVisible, JSON.stringify(states.after));
});

test('the page logged no errors', () => assert.deepEqual(pageErrors, []));
