/**
 * Every control is easy to hit: at least 24 × 24 CSS pixels, or with room around it, as WCAG 2.2
 * asks in 2.5.8 Target Size (Minimum). A smaller one passes when a 24px circle around its center
 * touches no other control and no circle of another small one. Checked on the page, on every
 * settings tab with its sections open, and in every included widget.
 */
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { after, before, test } from 'node:test';
import type { BrowserContext, Frame, Page } from 'playwright-core';
import { launchWithExtension } from './chromium.ts';

const PLUGINS = ['Bookmarks', 'Calendar', 'Clock', 'Focus', 'Quick Notes', 'Tasks', 'Weather'];
let context: BrowserContext;
let profile: string;
let page: Page;

before(async () => {
  profile = await mkdtemp(join(tmpdir(), 'atria-target-size-'));
  context = await launchWithExtension(profile, resolve('dist/e2e'), {
    viewport: { width: 1280, height: 900 },
    colorScheme: 'light',
  });
  page = await context.newPage();
  await page.goto('chrome://newtab/');
  await page.waitForSelector('.background');
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  await page.getByRole('tab', { name: 'Plugins', exact: true }).click();
  for (const name of PLUGINS) {
    await page.getByRole('button', { name: `Add ${name}`, exact: true }).click();
    await page.getByRole('button', { name: 'Add plugin', exact: true }).click();
    await page.getByRole('switch', { name: `Turn on ${name}` }).waitFor();
  }
});

after(async () => {
  await context?.close();
  await rm(profile, { recursive: true, force: true });
});

/** The controls in one document that fail 2.5.8, each with its name and size. */
const tooSmall = (where: Page | Frame) =>
  where.evaluate(() => {
    const SIZE = 24;
    const controls = [
      ...document.querySelectorAll<HTMLElement>(
        'button, a[href], input:not([type=hidden]), select, textarea, summary, [role=button], [role=tab], [role=switch], [tabindex]:not([tabindex="-1"])',
      ),
    ].flatMap((element) => {
      const box = element.getBoundingClientRect();
      const style = getComputedStyle(element);
      // Out of sight or out of reach, such as a file input opened by a button beside it.
      if (!box.width || !box.height || style.visibility === 'hidden' || style.opacity === '0')
        return [];
      if (element.closest('.visually-hidden, [inert], [aria-hidden=true]')) return [];
      return [{ element, box, small: box.width < SIZE || box.height < SIZE }];
    });
    const center = (box: DOMRect) => ({ x: box.x + box.width / 2, y: box.y + box.height / 2 });
    const distanceTo = (point: { x: number; y: number }, box: DOMRect) =>
      Math.hypot(
        Math.max(box.left - point.x, 0, point.x - box.right),
        Math.max(box.top - point.y, 0, point.y - box.bottom),
      );
    return controls.flatMap(({ element, box, small }) => {
      if (!small) return [];
      const middle = center(box);
      const crowded = controls.some((other) => {
        if (other.element === element || other.element.contains(element)) return false;
        if (element.contains(other.element)) return false;
        if (other.small) {
          const { x, y } = center(other.box);
          return Math.hypot(x - middle.x, y - middle.y) < SIZE;
        }
        return distanceTo(middle, other.box) < SIZE / 2;
      });
      if (!crowded) return [];
      const name = (element.ariaLabel ?? element.textContent ?? '').trim().slice(0, 40);
      return [
        `${element.tagName.toLowerCase()} "${name}" ${Math.round(box.width)}×${Math.round(box.height)}`,
      ];
    });
  });

test('controls in the settings are easy to hit, on every tab', async () => {
  const problems = [];
  for (const tab of ['Appearance', 'Search', 'Plugins', 'Backup']) {
    await page.getByRole('tab', { name: tab, exact: true }).click();
    await page.evaluate(() =>
      document.querySelectorAll<HTMLDetailsElement>('dialog details').forEach((details) => {
        details.open = true;
      }),
    );
    problems.push(...(await tooSmall(page)).map((problem) => `${tab}: ${problem}`));
  }
  assert.deepEqual(problems, []);
});

test('the sections and sliders of the settings are 24px tall, more than the spacing needs', async () => {
  // Both passed by the room around them already. They are kept 24px tall, in the same room.
  await page.getByRole('tab', { name: 'Plugins', exact: true }).click();
  await page.evaluate(() =>
    document.querySelectorAll<HTMLDetailsElement>('dialog details').forEach((details) => {
      details.open = true;
    }),
  );
  const heights = await page.evaluate(() =>
    [...document.querySelectorAll<HTMLElement>('dialog summary, dialog input[type=range]')].map(
      (element) =>
        `${element.textContent?.trim() || element.ariaLabel || element.tagName}: ${element.getBoundingClientRect().height}`,
    ),
  );
  assert.ok(heights.length > 2, 'the Plugins tab has sections and a slider open');
  assert.deepEqual(
    heights.filter((line) => Number(line.split(': ').pop()) < 24),
    [],
  );
});

test('controls on the page and in every widget are easy to hit', async () => {
  await page.keyboard.press('Escape');
  await page.locator('dialog.panel').waitFor({ state: 'detached' });
  // A task, so that the list has its handle and checkbox.
  const tasks = page.frameLocator('iframe[data-plugin=tasks]');
  await tasks.locator('form input').fill('Water the plants');
  await tasks.locator('form input').press('Enter');
  await tasks.getByRole('checkbox').waitFor();
  const problems = (await tooSmall(page)).map((problem) => `page: ${problem}`);
  for (const frame of page.frames()) {
    if (frame === page.mainFrame()) continue;
    const id = await (await frame.frameElement()).getAttribute('data-plugin');
    problems.push(...(await tooSmall(frame)).map((problem) => `${id}: ${problem}`));
  }
  assert.equal(page.frames().length, PLUGINS.length + 1, 'every widget was checked');
  assert.deepEqual(problems, []);
});
