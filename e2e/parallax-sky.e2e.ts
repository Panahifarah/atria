/**
 * Parallax on the open sky: still until turned on, then follows the mouse on the page and over a
 * widget, and still with reduced motion.
 */
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { after, before, test } from 'node:test';
import type { BrowserContext, Page } from 'playwright-core';
import { launchWithExtension } from './chromium.ts';

const viewport = { width: 1280, height: 800 };

let context: BrowserContext;
let profile: string;
let page: Page;

const shift = () =>
  page.locator('.open-sky').evaluate((sky: HTMLElement) => sky.style.getPropertyValue('--px'));

/**
 * Moves the mouse about `x`, `y` until the opening has gone to `px`, from -1 to 1. One move is not
 * enough, as the page may only start to follow just after it.
 */
async function follows({ x, y }: { x: number; y: number }, px: number) {
  const end = Date.now() + 10_000;
  let now = await shift();
  for (let i = 0; (now === '' || Math.abs(Number(now) - px) >= 0.01) && Date.now() < end; i++) {
    await page.mouse.move(x, y + (i % 2));
    await page.waitForTimeout(50);
    now = await shift();
  }
  assert.ok(now !== '' && Math.abs(Number(now) - px) < 0.01, `${now || 'still'} instead of ${px}`);
}

/** A point near the right edge of the widget, which only its frame sees the mouse reach. */
async function overWidget() {
  const box = (await page.locator('iframe[data-plugin=quick-notes]').boundingBox())!;
  return { x: box.x + box.width - 10, y: box.y + box.height / 2 };
}

async function moveAround() {
  const { x, y } = await overWidget();
  await page.mouse.move(20, 400);
  await page.mouse.move(x, y);
  // Long enough for a report and a few frames, had there been any.
  await page.waitForTimeout(300);
}

before(async () => {
  profile = await mkdtemp(join(tmpdir(), 'atria-parallax-'));
  context = await launchWithExtension(profile, resolve('dist/e2e'), { viewport });
  page = await context.newPage();
  await page.goto('chrome://newtab/');
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  await page.getByRole('tab', { name: 'Plugins', exact: true }).click();
  await page.getByRole('button', { name: 'Add Quick Notes', exact: true }).click();
  await page.getByRole('button', { name: 'Add plugin', exact: true }).click();
  await page.locator('.widget.is-visible[data-widget=quick-notes]').waitFor();
  await page.keyboard.press('Escape');
});

after(async () => {
  await context?.close();
  await rm(profile, { recursive: true, force: true });
});

test('the sky follows the mouse only when on, and never with reduced motion', async () => {
  // Counts what reaches the page from the frames.
  await page.evaluate(() => {
    Object.assign(window, { reports: 0 });
    addEventListener(
      'atria:frame-pointer',
      () => (window as unknown as { reports: number }).reports++,
    );
  });
  const reports = () => page.evaluate(() => (window as unknown as { reports: number }).reports);

  await moveAround();
  assert.equal(await shift(), '');
  assert.equal(await reports(), 0);

  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  await page.getByRole('tab', { name: 'Appearance', exact: true }).click();
  await page.getByRole('switch', { name: 'Parallax' }).check();
  await page.keyboard.press('Escape');

  // Against the mouse: at the left edge of the window, the opening goes right.
  await follows({ x: 0, y: 400 }, 1);
  const over = await overWidget();
  await follows(over, 1 - (over.x / viewport.width) * 2);
  assert.ok((await reports()) > 0);

  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.waitForFunction(
    () => !document.querySelector<HTMLElement>('.open-sky')!.style.getPropertyValue('--px'),
  );
  // Lets reports already on their way arrive.
  await page.waitForTimeout(100);
  const before = await reports();
  await moveAround();
  assert.equal(await shift(), '');
  assert.equal(await reports(), before);
});
