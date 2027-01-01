/**
 * What is new after an update: shown once beside the settings button, never on a new install or
 * for a release without notes. Runs a copy of Atria built as 0.4.0, the first version with notes.
 */
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { createRequire } from 'node:module';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { promisify } from 'node:util';
import { after, before, test } from 'node:test';
import type { BrowserContext, Page } from 'playwright-core';
import { launchWithExtension } from './chromium.ts';

const { SCREENSHOTS } = process.env;
const { source: axe } = createRequire(import.meta.url)('axe-core') as { source: string };

/** WCAG 2.2 A and AA problems on the page, as in accessibility-scan.e2e.ts, one line each. */
async function problems(page: Page): Promise<string[]> {
  await page.evaluate(() =>
    Promise.all(
      document
        .getAnimations()
        .filter((a) => a.effect?.getComputedTiming().iterations !== Infinity)
        .map(({ finished }) => finished.catch(() => {})),
    ),
  );
  await page.evaluate(axe);
  return page.evaluate(async () => {
    const { violations } = await (window as unknown as { axe: { run: Function } }).axe.run(
      document,
      {
        runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'] },
        iframes: false,
        resultTypes: ['violations'],
      },
    );
    return (violations as { id: string; nodes: { target: unknown[] }[] }[]).flatMap(
      ({ id, nodes }) => nodes.map((node) => `${id} at ${node.target.join(' ')}`),
    );
  });
}
let built: string;
const opened: { context: BrowserContext; profile: string }[] = [];
const errors: string[] = [];

before(async () => {
  built = await mkdtemp(join(tmpdir(), 'atria-news-build-'));
  await promisify(execFile)('node', [
    'scripts/build.mjs',
    '--target=e2e',
    `--out=${built}`,
    '--version=0.4.0',
  ]);
});

after(async () => {
  for (const { context, profile } of opened) {
    await context.close();
    await rm(profile, { recursive: true, force: true });
  }
  await rm(built, { recursive: true, force: true });
  assert.deepEqual(errors, []);
});

/** A new profile, with what an earlier version stored, if anything. */
async function open(settings?: object, language = 'en-US'): Promise<Page> {
  const profile = await mkdtemp(join(tmpdir(), 'atria-news-'));
  const context = await launchWithExtension(profile, resolve(built, 'e2e'), {
    viewport: { width: 1200, height: 800 },
    colorScheme: 'light',
    locale: language,
  });
  opened.push({ context, profile });
  const page = await context.newPage();
  page.on('pageerror', (error) => errors.push(String(error)));
  await page.goto('chrome://newtab/');
  await page.waitForSelector('.background');
  if (settings) {
    await page.evaluate((value) => chrome.storage.local.set({ settings: value }), settings);
    await page.reload();
    await page.waitForSelector('.background');
  }
  return page;
}

const notes = (page: Page) => page.getByRole('complementary', { name: 'New in Atria 0.4' });
/** The version stored as seen, once it is the one expected or a few seconds have passed. */
async function seen(page: Page, expected = '0.4.0') {
  const read = () =>
    page.evaluate(async () => {
      const { settings } = await chrome.storage.local.get('settings');
      return (settings as { seenVersion?: string } | undefined)?.seenVersion;
    });
  const end = Date.now() + 5000;
  let value = await read();
  while (value !== expected && Date.now() < end) {
    await page.waitForTimeout(50);
    value = await read();
  }
  return value;
}

test('a new install shows the welcome, not what is new', async () => {
  const page = await open();
  await page.getByRole('heading', { name: 'Welcome to Atria' }).waitFor();
  await page.waitForTimeout(300);
  assert.equal(await notes(page).count(), 0);
  assert.equal(await seen(page), '0.4.0');
});

test('an update shows the notes once, with a link to all changes', async () => {
  // As 0.3.2 left it: settings, without a seen version.
  const page = await open({ version: 1, theme: 'light' });
  await notes(page).waitFor();
  assert.equal(await notes(page).getByRole('listitem').count(), 5);
  assert.equal(
    await notes(page).getByRole('link', { name: 'All changes' }).getAttribute('href'),
    'https://github.com/Panahifarah/atria/releases/tag/v0.4.0',
  );
  // It takes no focus away from the search bar.
  assert.ok(
    await page.locator('.search-input').evaluate((input) => input === document.activeElement),
  );
  // Clear of the search bar in a window of this size.
  const card = (await notes(page).boundingBox())!;
  const bar = (await page.locator('.search-input').boundingBox())!;
  assert.ok(
    card.x >= bar.x + bar.width || card.y >= bar.y + bar.height,
    'it does not cover the search bar',
  );
  assert.deepEqual(await problems(page), []);
  if (SCREENSHOTS) await page.screenshot({ path: join(SCREENSHOTS, 'whats-new.png') });

  await notes(page).getByRole('button', { name: 'Got it' }).click();
  await notes(page).waitFor({ state: 'detached' });
  assert.equal(await seen(page), '0.4.0');
  await page.reload();
  await page.waitForSelector('.background');
  await page.waitForTimeout(300);
  assert.equal(await notes(page).count(), 0, 'not again after a reload');
});

test('Escape closes them too', async () => {
  const page = await open({ version: 1, seenVersion: '0.3.2' });
  await notes(page).waitFor();
  await page.keyboard.press('Escape');
  await notes(page).waitFor({ state: 'detached' });
  assert.equal(await seen(page), '0.4.0');
});

test('in Persian, right to left and dark, with no accessibility problems either', async () => {
  const page = await open({ version: 1, language: 'fa', theme: 'dark' }, 'fa-IR');
  const persian = page.getByRole('complementary', { name: 'تازه‌های آتریا 0.4' });
  await persian.waitFor();
  assert.equal(await persian.getByRole('listitem').count(), 5);
  assert.deepEqual(await problems(page), [], 'and in the dark theme');
  if (SCREENSHOTS) await page.screenshot({ path: join(SCREENSHOTS, 'whats-new-fa.png') });
});
