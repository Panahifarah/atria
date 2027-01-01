/**
 * Freely placed widgets never cover another widget: one dropped onto another slides to the nearest
 * free place, and one that a smaller window or a growing corner would cover moves out of the way,
 * and back once there is room again.
 */
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { after, before, test } from 'node:test';
import type { BrowserContext, Page } from 'playwright-core';
import { launchWithExtension } from './chromium.ts';

/** Space between two widgets, as in free-layout.ts. */
const GAP = 12;
let context: BrowserContext;
let profile: string;
let page: Page;

before(async () => {
  profile = await mkdtemp(join(tmpdir(), 'atria-clear-'));
  context = await launchWithExtension(profile, resolve('dist/e2e'), {
    viewport: { width: 1280, height: 800 },
    colorScheme: 'light',
  });
  page = await context.newPage();
  await page.goto('chrome://newtab/');
  await page.waitForSelector('.background');
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  await page.getByRole('tab', { name: 'Plugins', exact: true }).click();
  for (const name of ['Calendar', 'Quick Notes']) {
    await page.getByRole('button', { name: `Add ${name}` }).click();
    await page.getByRole('button', { name: 'Add plugin' }).click();
    await page.getByRole('switch', { name: `Turn on ${name}` }).waitFor();
  }
  await page.keyboard.press('Escape');
  await page.frameLocator('iframe[data-plugin=quick-notes]').getByRole('textbox').waitFor();
  await page.frameLocator('iframe[data-plugin=calendar]').getByRole('table').waitFor();
});

after(async () => {
  await context?.close();
  await rm(profile, { recursive: true, force: true });
});

const box = (id: string) =>
  page.locator(`.widget.is-visible[data-widget="${id}"]`).evaluate((widget) => {
    const { left, top, right, bottom } = widget.getBoundingClientRect();
    return { left, top, right, bottom };
  });

/** How far apart two widgets are, along the axis they are apart on; negative when they overlap. */
async function apart(a: string, b: string) {
  const [one, two] = [await box(a), await box(b)];
  return Math.max(
    two.left - one.right,
    one.left - two.right,
    two.top - one.bottom,
    one.top - two.bottom,
  );
}

const storedPosition = () =>
  page.evaluate(async () => {
    const { plugins } = (await chrome.storage.local.get('plugins')) as {
      plugins: Array<{ id: string; position: { x: number; y: number } | null }>;
    };
    return plugins.find((plugin) => plugin.id === 'quick-notes')!.position;
  });

/** Records the widgets' animations on the page. */
const recordAnimations = () =>
  page.evaluate(() => {
    const started: string[] = [];
    Object.assign(window, { started });
    const animate = Element.prototype.animate;
    Element.prototype.animate = function (keyframes, options) {
      started.push((this as HTMLElement).dataset.widget ?? (this as HTMLElement).dataset.box ?? '');
      return animate.call(this, keyframes, options);
    };
  });
const animations = () =>
  page.evaluate(() => (window as unknown as { started: string[] }).started.splice(0));

async function dropOnto(target: string) {
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  await page.getByRole('tab', { name: 'Plugins', exact: true }).click();
  await page.getByRole('button', { name: 'Arrange widgets' }).click();
  const handle = page.getByRole('button', { name: 'Move Quick Notes', exact: true });
  await handle.waitFor();
  const from = (await handle.boundingBox())!;
  const onto = await box(target);
  await page.mouse.move(from.x + 20, from.y + 20);
  await page.mouse.down();
  // Ctrl places it freely, without snapping to a line, right on top of the other widget.
  await page.keyboard.down('Control');
  await page.mouse.move(onto.left + 40, onto.top + 40, { steps: 8 });
  await page.mouse.up();
  await page.keyboard.up('Control');
}

test('a widget dropped onto another slides to the nearest free place', async () => {
  await recordAnimations();
  await dropOnto('calendar');
  // It slides, the widget and its box in arrange mode, and stops one gap away.
  assert.deepEqual((await animations()).sort(), ['quick-notes', 'quick-notes']);
  await page.waitForFunction(
    () =>
      document.getAnimations().filter((a) => a.effect?.getComputedTiming().iterations !== Infinity)
        .length === 0,
  );
  assert.ok((await apart('quick-notes', 'calendar')) >= GAP - 0.5);
  await page.getByRole('button', { name: 'Done' }).click();
  await page.locator('dialog.arrange').waitFor({ state: 'detached' });

  // Where it stopped is what was saved.
  const saved = await storedPosition();
  assert.ok(saved);
  await page.reload();
  await page.frameLocator('iframe[data-plugin=quick-notes]').getByRole('textbox').waitFor();
  assert.ok((await apart('quick-notes', 'calendar')) >= GAP - 0.5);
});

test('in a smaller window, a widget moves out of the way, and back when there is room', async () => {
  // At the top, 50 pixels to the left of the calendar: clear of it, but not in a window 280 narrower,
  // where the calendar comes along with the right edge while the notes keep their share of the page.
  const calendar = await box('calendar');
  const notes = await box('quick-notes');
  const width = notes.right - notes.left;
  const left = calendar.left - GAP - 50 - width;
  await page.evaluate(
    async (position) => {
      const { plugins } = (await chrome.storage.local.get('plugins')) as {
        plugins: Array<{ id: string; position: unknown }>;
      };
      const moved = plugins.map((plugin) =>
        plugin.id === 'quick-notes' ? { ...plugin, position } : plugin,
      );
      await chrome.storage.local.set({ plugins: moved });
    },
    { x: left / (1280 - width), y: 0 },
  );
  await page.waitForFunction(
    (wanted) =>
      Math.abs(
        document.querySelector('[data-widget="quick-notes"]')!.getBoundingClientRect().left -
          wanted,
      ) < 1,
    left,
  );
  const wide = await box('quick-notes');

  await page.setViewportSize({ width: 1000, height: 800 });
  await page.waitForTimeout(300);
  const shared = (left / (1280 - width)) * (1000 - width);
  assert.ok(shared + width > (await box('calendar')).left, 'where it belongs is covered');
  assert.ok((await apart('quick-notes', 'calendar')) >= GAP - 0.5);

  await page.setViewportSize({ width: 1280, height: 800 });
  await page.waitForTimeout(300);
  const back = await box('quick-notes');
  assert.ok(Math.abs(back.left - wide.left) < 1 && Math.abs(back.top - wide.top) < 1);
});

test('with reduced motion, it goes there at once', async () => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await recordAnimations();
  await dropOnto('calendar');
  await page.getByRole('button', { name: 'Done' }).click();
  await page.locator('dialog.arrange').waitFor({ state: 'detached' });
  assert.deepEqual(await animations(), []);
  assert.ok((await apart('quick-notes', 'calendar')) >= GAP - 0.5);
  await page.emulateMedia({ reducedMotion: 'no-preference' });
});
