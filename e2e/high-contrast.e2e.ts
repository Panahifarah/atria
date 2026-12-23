/**
 * In high contrast, such as Windows Contrast themes, the user's colors replace backgrounds. The
 * chosen option, the state of a switch, the chosen color and the edges of fields and buttons must
 * still show, on the page, in the settings and in the included widgets.
 */
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { after, before, test } from 'node:test';
import type { BrowserContext, FrameLocator, Locator, Page } from 'playwright-core';
import { launchWithExtension } from './chromium.ts';

let context: BrowserContext;
let profile: string;
let page: Page;

before(async () => {
  profile = await mkdtemp(join(tmpdir(), 'atria-high-contrast-'));
  context = await launchWithExtension(profile, resolve('dist/e2e'), {
    viewport: { width: 1280, height: 900 },
    colorScheme: 'dark',
    forcedColors: 'active',
    // Without it the media query matches, but no color is replaced, as it would be in Windows.
    args: ['--force-high-contrast'],
  });
  page = await context.newPage();
  await page.goto('chrome://newtab/');
  await page.waitForSelector('.background');
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  await page.getByRole('tab', { name: 'Plugins', exact: true }).click();
  for (const name of ['Focus', 'Quick Notes', 'Tasks']) {
    await page.getByRole('button', { name: `Add ${name}`, exact: true }).click();
    await page.getByRole('button', { name: 'Add plugin', exact: true }).click();
    await page.getByRole('switch', { name: `Turn on ${name}` }).waitFor();
  }
});

after(async () => {
  await context?.close();
  await rm(profile, { recursive: true, force: true });
});

/** What decides whether a state shows: the colors as drawn, after the user's colors apply. */
const look = (locator: Locator, pseudo?: string) =>
  locator.evaluate((element, pseudo) => {
    const style = getComputedStyle(element, pseudo);
    return {
      color: style.color,
      background: style.backgroundColor,
      shadow: style.boxShadow,
      border: `${style.borderTopWidth} ${style.borderTopStyle}`,
    };
  }, pseudo);
const frame = (id: string): FrameLocator => page.frameLocator(`iframe[data-plugin=${id}]`);

test('the colors of high contrast are in force', async () => {
  assert.ok(await page.evaluate(() => matchMedia('(forced-colors: active)').matches));
  // A color of the page's own is replaced: the panel is drawn in the user's background.
  const panel = await look(page.locator('dialog.panel'));
  const canvas = await page.evaluate(() => {
    const probe = document.createElement('i');
    probe.style.color = 'Canvas';
    document.body.append(probe);
    const color = getComputedStyle(probe).color;
    probe.remove();
    return color;
  });
  assert.equal(panel.background, canvas);
});

test('the chosen option of a choice differs from the others', async () => {
  await page.getByRole('tab', { name: 'Appearance', exact: true }).click();
  const theme = page.locator('.choice', { has: page.getByRole('radio', { name: 'System' }) });
  const chosen = await look(theme.locator(':checked + span'));
  const other = await look(theme.locator(':not(:checked) + span').first());
  assert.notEqual(chosen.color, other.color, 'the chosen option has its own text color');
  const mark = await look(theme, '::before');
  assert.notEqual(mark.background, (await look(page.locator('dialog.panel'))).background);
});

test('switches show whether they are on', async () => {
  // Off by default, on the Appearance tab; the plugins are on, on the next one.
  const off = await look(page.getByRole('switch', { name: 'Hide the settings button' }));
  await page.getByRole('tab', { name: 'Plugins', exact: true }).click();
  const on = await look(page.getByRole('switch', { name: 'Turn on Focus' }));
  assert.notEqual(on.background, off.background);
  assert.notEqual(off.shadow, 'none', 'an off switch still has an edge');
});

test('the chosen accent is marked, and each shows its color', async () => {
  await page.getByRole('tab', { name: 'Appearance', exact: true }).click();
  const accents = page.locator('.accent');
  const chosen = await look(page.locator('.accent[aria-pressed=true]'));
  const other = await look(page.locator('.accent[aria-pressed=false]').first());
  assert.notEqual(chosen.shadow, other.shadow);
  const colors = new Set(
    await accents.evaluateAll((all) =>
      all.map((accent) => getComputedStyle(accent).backgroundColor),
    ),
  );
  assert.equal(colors.size, await accents.count(), 'every accent keeps a color of its own');
});

test('fields and buttons have edges', async () => {
  await page.getByRole('tab', { name: 'Plugins', exact: true }).click();
  assert.equal(
    (await look(page.getByRole('button', { name: 'Arrange widgets' }))).border,
    '1px solid',
  );
  await page.keyboard.press('Escape');
  await page.locator('dialog.panel').waitFor({ state: 'detached' });
  assert.equal((await look(page.locator('.search'))).border, '1px solid');
  assert.equal((await look(frame('quick-notes').locator('textarea'))).border, '1px solid');
  assert.equal((await look(frame('tasks').locator('form input'))).border, '1px solid');
});

test('the chosen mode of Focus differs from the others', async () => {
  const modes = frame('focus-timer').locator('.modes');
  const chosen = await look(modes.locator('button[aria-pressed=true]'));
  const other = await look(modes.locator('button[aria-pressed=false]').first());
  assert.notEqual(chosen.color, other.color);
});
