/**
 * Iran's official holidays and the Hijri date in the Calendar: off until chosen, then on the days of
 * the official calendar, named for screen readers, and in Persian too.
 */
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { after, before, test } from 'node:test';
import type { BrowserContext, Page } from 'playwright-core';
import { launchWithExtension } from './chromium.ts';

const { SCREENSHOTS } = process.env;
let context: BrowserContext;
let profile: string;
let page: Page;
const errors: string[] = [];
const calendar = () => page.frameLocator('iframe[data-plugin=calendar]');

before(async () => {
  profile = await mkdtemp(join(tmpdir(), 'atria-holidays-'));
  context = await launchWithExtension(profile, resolve('dist/e2e'), {
    viewport: { width: 1200, height: 800 },
    colorScheme: 'light',
    timezoneId: 'Asia/Tehran',
  });
  // 19 Esfand 1405: Eid al-Fitr, the 1st of Shawwal 1448 in the official calendar.
  await context.clock.install({ time: new Date('2027-03-10T10:00:00+03:30') });
  page = await context.newPage();
  page.on('pageerror', (error) => errors.push(String(error)));
  await page.goto('chrome://newtab/');
  await page.waitForSelector('.background');
  // The Persian calendar on an English page, so that the days are the official ones.
  await page.evaluate(() =>
    chrome.storage.local.set({ 'plugin-config:calendar': { calendar: 'persian' } }),
  );
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  await page.getByRole('tab', { name: 'Plugins', exact: true }).click();
  await page.getByRole('button', { name: 'Add Calendar' }).click();
  await page.getByRole('button', { name: 'Add plugin' }).click();
  await page.getByRole('switch', { name: 'Turn on Calendar' }).waitFor();
});

after(async () => {
  await context?.close();
  await rm(profile, { recursive: true, force: true });
  assert.deepEqual(errors, []);
});

test('off at first: no holidays and no Hijri date', async () => {
  await calendar().getByRole('heading', { name: 'Esfand 1405 AP' }).waitFor();
  assert.equal(await calendar().locator('td.holiday').count(), 0);
  const footer = await calendar().locator('footer').textContent();
  assert.ok(!footer?.includes('Shawwal'), footer ?? '');
});

test('chosen, the official holidays are marked and named, with the Hijri date', async () => {
  await page.getByLabel('Options for Calendar').click();
  await page.getByRole('switch', { name: "Iran's official holidays and the Hijri date" }).check();
  await calendar().locator('td.holiday').first().waitFor();
  // In Esfand 1405: Martyrdom of Imam Ali on the 9th, Eid al-Fitr on the 19th and 20th, oil on the 29th.
  const marked = await calendar()
    .locator('td.holiday')
    .evaluateAll((cells) => cells.map((cell) => cell.textContent));
  assert.deepEqual(marked, [
    '9 Martyrdom of Imam Ali',
    '19 Eid al-Fitr',
    '20 Eid al-Fitr',
    '29 Nationalization of the oil industry',
  ]);
  const eid = calendar().locator('td.holiday', { hasText: '19' });
  assert.equal(await eid.getAttribute('aria-current'), 'date');
  assert.equal(await eid.getAttribute('title'), 'March 10, 2027\n1 Shawwal 1448\nEid al-Fitr');
  await calendar().locator('footer').getByText('Today: March 10, 2027, 1 Shawwal 1448').waitFor();
  await calendar().locator('footer').getByText('Eid al-Fitr', { exact: true }).waitFor();
  await page.keyboard.press('Escape');
  await page.locator('dialog.panel').waitFor({ state: 'detached' });
  if (SCREENSHOTS) await page.screenshot({ path: join(SCREENSHOTS, 'calendar-holidays.png') });
});

test('a year without official data keeps only its fixed holidays', async () => {
  await calendar().getByRole('button', { name: 'Next month' }).click();
  await calendar().getByRole('heading', { name: 'Farvardin 1406 AP' }).waitFor();
  const marked = await calendar()
    .locator('td.holiday')
    .evaluateAll((cells) => cells.map((cell) => cell.textContent));
  assert.deepEqual(marked, [
    '1 Nowruz',
    '2 Nowruz',
    '3 Nowruz',
    '4 Nowruz',
    '12 Islamic Republic Day',
    '13 Sizdah Bedar',
  ]);
  assert.ok(!(await calendar().locator('td[title*="Shawwal"]').count()));
  await calendar().getByRole('button', { name: 'Today' }).click();
});

test('in Persian, the names and the Hijri date are Persian', async () => {
  await page.evaluate(async () => {
    const { settings } = await chrome.storage.local.get('settings');
    await chrome.storage.local.set({ settings: { ...(settings as object), language: 'fa' } });
  });
  await calendar().locator('footer').getByText('عید سعید فطر', { exact: true }).waitFor();
  await calendar().locator('footer').getByText('۱ شوال ۱۴۴۸', { exact: false }).waitFor();
  assert.equal(await calendar().locator('html').getAttribute('dir'), 'rtl');
  if (SCREENSHOTS) {
    await page.waitForTimeout(800);
    await page.screenshot({ path: join(SCREENSHOTS, 'calendar-holidays-fa.png') });
  }
});

test('a long subtitle stays on one line, below the buttons', async () => {
  // Back to English after the test above, and without the settings that still cover the widget.
  await page.evaluate(async () => {
    const { settings } = await chrome.storage.local.get('settings');
    await chrome.storage.local.set({ settings: { ...(settings as object), language: 'en' } });
  });
  await page.keyboard.press('Escape');
  // Dey spans two Gregorian years, so its subtitle is the longest: December 2026 – January 2027.
  await calendar().getByRole('button', { name: 'Previous month' }).click();
  await calendar().getByRole('button', { name: 'Previous month' }).click();
  await calendar().getByRole('heading', { name: 'Dey 1405 AP' }).waitFor();
  const lines = await calendar()
    .getByRole('button', { name: 'Today' })
    .evaluate((button) => {
      const range = document.createRange();
      range.selectNodeContents(button);
      return new Set([...range.getClientRects()].map((line) => Math.round(line.top))).size;
    });
  assert.equal(lines, 1);
  const subtitle = (await calendar().locator('hgroup p').boundingBox())!;
  const button = (await calendar().getByRole('button', { name: 'Today' }).boundingBox())!;
  assert.ok(subtitle.y >= button.y + button.height, 'the subtitle is below the buttons');
  assert.ok(subtitle.height < 30, 'the subtitle is one line');
  for (const name of ['Previous month', 'Next month']) {
    const { width } = (await calendar().getByRole('button', { name }).boundingBox())!;
    assert.equal(Math.round(width), 30, name);
  }
  await calendar().getByRole('button', { name: 'Today' }).click();
  await calendar().getByRole('heading', { name: 'Esfand 1405 AP' }).waitFor();
});
