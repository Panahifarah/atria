/**
 * Closing the settings gives the focus back to the Settings button when it was used from the
 * keyboard, and otherwise puts it in the search bar, so the next keys search. It never takes the
 * focus from where the user already put it, such as a widget.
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
const note = () => page.frameLocator('iframe[data-plugin=quick-notes]').getByRole('textbox');

before(async () => {
  profile = await mkdtemp(join(tmpdir(), 'atria-settings-focus-'));
  context = await launchWithExtension(profile, resolve('dist/e2e'), {
    viewport: { width: 1000, height: 800 },
    colorScheme: 'light',
  });
  page = await context.newPage();
  await page.goto('chrome://newtab/');
  await page.waitForSelector('.background');
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  await page.getByRole('tab', { name: 'Plugins', exact: true }).click();
  await page.getByRole('button', { name: 'Add Quick Notes' }).click();
  await page.getByRole('button', { name: 'Add plugin' }).click();
  await page.getByRole('switch', { name: 'Turn on Quick Notes' }).waitFor();
  await note().waitFor();
});

after(async () => {
  await context?.close();
  await rm(profile, { recursive: true, force: true });
});

test('closed with Escape, the focus goes to the search bar', async () => {
  await page.keyboard.press('Escape');
  await page.locator('dialog.panel').waitFor({ state: 'detached' });
  assert.ok(
    await page.locator('.search input').evaluate((input) => input === document.activeElement),
  );
});

test('a widget clicked as the settings close keeps the focus', async () => {
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  await page.locator('dialog.panel').waitFor();
  // Both in one moment, as a quick click right after Escape: before the page reacts to the close.
  await page.evaluate(() => {
    document.querySelector<HTMLDialogElement>('dialog.panel')!.close();
    document.querySelector<HTMLIFrameElement>('iframe[data-plugin=quick-notes]')!.focus();
  });
  await page.locator('dialog.panel').waitFor({ state: 'detached' });
  await page.waitForTimeout(100);
  const focused = await page.evaluate(() => (document.activeElement as HTMLElement).dataset.plugin);
  assert.equal(focused, 'quick-notes');
  await page.keyboard.type('hello');
  assert.equal(await page.locator('.search input').inputValue(), '');
});

const focused = () =>
  page.evaluate(() => {
    const element = document.activeElement as HTMLElement | null;
    return element?.ariaLabel ?? element?.className ?? '';
  });

/** Presses Tab until the Settings button has the focus, as someone using the keyboard would. */
async function tabToSettings() {
  await page.locator('.search input').focus();
  for (let step = 0; step < 40; step++) {
    if (
      await page.locator('.settings-button').evaluate((button) => button === document.activeElement)
    )
      return;
    await page.keyboard.press('Tab');
  }
  assert.fail(`Tab never reached the Settings button, it stopped at ${await focused()}`);
}

test('opened from the keyboard, the settings give the focus back to the Settings button', async () => {
  await tabToSettings();
  await page.keyboard.press('Enter');
  await page.locator('dialog.panel').waitFor();
  await page.keyboard.press('Escape');
  await page.locator('dialog.panel').waitFor({ state: 'detached' });
  assert.equal(await focused(), 'Settings');
  // From there, Tab goes on as before the settings opened, and Enter opens them again.
  await page.keyboard.press('Enter');
  await page.locator('dialog.panel').waitFor();
  await page.keyboard.press('Escape');
  await page.locator('dialog.panel').waitFor({ state: 'detached' });
  assert.equal(await focused(), 'Settings');
});

test("closed with Escape, a widget's menu gives the focus back to its button", async () => {
  const button = page.locator('.widget[data-widget=quick-notes] .widget-menu-button');
  await button.focus();
  await page.keyboard.press('Enter');
  // The menu takes the focus as it opens; Escape is for it from then on.
  await page.locator('.widget-menu :focus').waitFor();
  await page.keyboard.press('Escape');
  await page.locator('.widget-menu').waitFor({ state: 'detached' });
  assert.ok(await button.evaluate((element) => element === document.activeElement));
});

test('arranging, reached from the settings with the keyboard, comes back to the Settings button', async () => {
  await tabToSettings();
  await page.keyboard.press('Enter');
  await page.getByRole('tab', { name: 'Plugins', exact: true }).press('Enter');
  await page.getByRole('button', { name: 'Arrange widgets' }).press('Enter');
  await page.locator('dialog.arrange').waitFor();
  await page.keyboard.press('Escape');
  await page.locator('dialog.arrange').waitFor({ state: 'detached' });
  assert.equal(await focused(), 'Settings');
});
