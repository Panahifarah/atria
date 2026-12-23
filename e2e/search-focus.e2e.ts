/**
 * The search bar shows the focus ring when it is reached on purpose with the keyboard, with Tab or
 * "/", and stays calm when it is clicked, when the page focuses it, or when typing goes into it.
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

before(async () => {
  profile = await mkdtemp(join(tmpdir(), 'atria-search-focus-'));
  context = await launchWithExtension(profile, resolve('dist/e2e'), {
    viewport: { width: 1000, height: 800 },
    colorScheme: 'light',
  });
  page = await context.newPage();
  await page.goto('chrome://newtab/');
  await page.waitForSelector('.background');
});

after(async () => {
  await context?.close();
  await rm(profile, { recursive: true, force: true });
});

const input = () => page.locator('.search-input');
const ring = () =>
  page.locator('.search').evaluate((search) => {
    const style = getComputedStyle(search);
    const accent = getComputedStyle(document.documentElement).getPropertyValue('--ground-accent');
    // The accent as the browser writes a color, to compare it with the outline.
    const probe = document.createElement('i');
    probe.style.color = accent;
    document.body.append(probe);
    const expected = getComputedStyle(probe).color;
    probe.remove();
    return {
      shown: style.outlineStyle !== 'none' && style.outlineWidth !== '0px',
      width: style.outlineWidth,
      accent: style.outlineColor === expected,
    };
  });
const isFocused = () => input().evaluate((field) => field === document.activeElement);
const leave = () => page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());

test('focused when the page opens, the search bar shows no ring', async () => {
  await page.waitForFunction(() => document.activeElement?.classList.contains('search-input'));
  assert.equal((await ring()).shown, false);
});

test('reached with Tab, the search bar shows the ring in the accent', async () => {
  await page.locator('.settings-button').focus();
  for (let step = 0; step < 40 && !(await isFocused()); step++)
    await page.keyboard.press('Shift+Tab');
  assert.ok(await isFocused(), 'Shift+Tab reaches the search bar');
  assert.deepEqual(await ring(), { shown: true, width: '2px', accent: true });
  // Typing in it keeps the ring, and leaving takes it away.
  await page.keyboard.type('atria');
  assert.equal((await ring()).shown, true);
  await page.keyboard.press('Tab');
  assert.equal((await ring()).shown, false);
  await input().fill('');
});

test('clicked, the search bar shows no ring', async () => {
  await leave();
  await input().click();
  assert.ok(await isFocused());
  assert.equal((await ring()).shown, false);
});

test('a letter typed on the page goes in without the ring, but "/" shows it', async () => {
  await leave();
  await page.keyboard.type('a');
  assert.ok(await isFocused());
  assert.equal(await input().inputValue(), 'a');
  assert.equal((await ring()).shown, false);
  await input().fill('');

  await leave();
  await page.keyboard.press('/');
  assert.ok(await isFocused());
  assert.equal(await input().inputValue(), '', '"/" only moves the focus');
  assert.equal((await ring()).shown, true);
});
