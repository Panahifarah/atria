/**
 * The Focus timer in two tabs: it keeps time from a stored end, follows the other tab, survives a
 * reload, takes its lengths from the options, and says when an interval ends.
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
let first: Page;
let second: Page;
const errors: string[] = [];

async function newTab(): Promise<Page> {
  const page = await context.newPage();
  page.on('pageerror', (error) => errors.push(String(error)));
  await page.goto('chrome://newtab/');
  await page.waitForSelector('.background');
  return page;
}
/**
 * Brings a tab to the front and waits until it has drawn again. Right after a tab was in the
 * background, Chromium drops a click in a widget, whose frame is not ready for input yet.
 */
async function toFront(page: Page) {
  await page.bringToFront();
  await page.evaluate(async () => {
    await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
    await Promise.all(
      document
        .getAnimations()
        .filter((a) => a.effect?.getComputedTiming().iterations !== Infinity)
        .map((each) => each.finished),
    );
  });
}

const focus = (page: Page) => page.frameLocator('iframe[data-plugin=focus-timer]');
const time = (page: Page) => focus(page).getByRole('timer', { name: 'Time left' });

before(async () => {
  profile = await mkdtemp(join(tmpdir(), 'atria-focus-'));
  context = await launchWithExtension(profile, resolve('dist/e2e'), {
    viewport: { width: 1200, height: 800 },
    colorScheme: 'light',
  });
  first = await newTab();
  await first.getByRole('button', { name: 'Settings', exact: true }).click();
  await first.getByRole('tab', { name: 'Plugins', exact: true }).click();
  await first.getByRole('button', { name: 'Add Focus' }).click();
  await first.getByRole('button', { name: 'Add plugin' }).click();
  await first.getByRole('switch', { name: 'Turn on Focus' }).waitFor();
  await first.keyboard.press('Escape');
  await first.locator('dialog.panel').waitFor({ state: 'detached' });
  second = await newTab();
});

after(async () => {
  await context?.close();
  await rm(profile, { recursive: true, force: true });
  assert.deepEqual(errors, []);
});

test('ready for 25 minutes of focus', async () => {
  await time(first).getByText('25:00').waitFor();
  assert.equal(
    await focus(first).getByRole('button', { name: 'Focus' }).getAttribute('aria-pressed'),
    'true',
  );
  await focus(first).getByText('No focus sessions yet today').waitFor();
});

test('started in one tab, it runs in the other and after a reload', async () => {
  await toFront(first);
  await focus(first).getByRole('button', { name: 'Start' }).click();
  await time(first).getByText('24:5', { exact: false }).waitFor();
  await focus(second).getByRole('button', { name: 'Pause' }).waitFor();
  await time(second).getByText('24:5', { exact: false }).waitFor();
  await second.reload();
  await focus(second).getByRole('button', { name: 'Pause' }).waitFor();
  await time(second).getByText('24:5', { exact: false }).waitFor();
  if (SCREENSHOTS) await first.screenshot({ path: join(SCREENSHOTS, 'focus.png') });

  await toFront(second);
  await focus(second).getByRole('button', { name: 'Pause' }).click();
  await focus(first).getByRole('button', { name: 'Resume' }).waitFor();
  const shown = await time(first).textContent();
  await first.waitForTimeout(1200);
  assert.equal(await time(first).textContent(), shown, 'paused means it does not move');
});

test('each mode keeps its time left while another one is chosen', async () => {
  // Focus is paused from the test above.
  const focusLeft = await time(first).textContent();
  await toFront(first);
  await focus(first).getByRole('button', { name: 'Short break' }).click();
  await time(first).getByText('05:00').waitFor();
  await focus(first).getByRole('button', { name: 'Start' }).click();
  await time(first).getByText('04:5', { exact: false }).waitFor();

  await focus(first).getByRole('button', { name: 'Focus' }).click();
  await time(first).getByText(focusLeft!).waitFor();
  await focus(first).getByRole('button', { name: 'Resume' }).waitFor();
  await time(second).getByText(focusLeft!).waitFor();

  await focus(first).getByRole('button', { name: 'Short break' }).click();
  await time(first).getByText('04:5', { exact: false }).waitFor();
  await focus(first).getByRole('button', { name: 'Resume' }).waitFor();
  // Reset clears only the break, which the tests below expect in full.
  await focus(first).getByRole('button', { name: 'Reset' }).click();
  await time(first).getByText('05:00').waitFor();
  await focus(first).getByRole('button', { name: 'Focus' }).click();
  await time(first).getByText(focusLeft!).waitFor();
});

test('the lengths come from the options', async () => {
  await focus(first).getByRole('button', { name: 'Reset' }).click();
  await first.getByRole('button', { name: 'Settings', exact: true }).click();
  await first.getByRole('tab', { name: 'Plugins', exact: true }).click();
  await first.getByLabel('Options for Focus').click();
  await first.getByLabel('Focus, in minutes').fill('40');
  await first.getByLabel('Focus, in minutes').blur();
  await time(first).getByText('40:00').waitFor();
  await first.keyboard.press('Escape');
  await first.locator('dialog.panel').waitFor({ state: 'detached' });
  await focus(first).getByRole('button', { name: 'Short break' }).click();
  await time(first).getByText('05:00').waitFor();
  await focus(first).getByRole('button', { name: 'Focus' }).click();
});

test('the end is said in words, counted once, and a break comes next', async () => {
  // A focus interval that ends in two seconds, as if started 40 minutes ago.
  await first.evaluate(async () => {
    const key = 'plugin-data:focus-timer';
    const data = (await chrome.storage.local.get(key))[key] as { timer: object };
    await chrome.storage.local.set({
      [key]: {
        ...data,
        timer: { ...data.timer, mode: 'work', endsAt: Date.now() + 2000, left: null },
      },
    });
  });
  // Whichever tab notices the end first saves it; both say it.
  await focus(first).getByText('Focus session done. Time for a break.').waitFor();
  await focus(second).getByText('Focus session done. Time for a break.').waitFor();
  await focus(first).getByText('1 focus session today').waitFor();
  await focus(second).getByText('1 focus session today').waitFor();
  assert.equal(
    await focus(first).getByRole('button', { name: 'Short break' }).getAttribute('aria-pressed'),
    'true',
  );
  await time(first).getByText('05:00').waitFor();
  await focus(first).getByRole('button', { name: 'Start' }).waitFor();
});
