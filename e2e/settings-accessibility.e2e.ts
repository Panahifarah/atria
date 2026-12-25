/** Accessibility and narrow-layout regressions for the Settings panel and review flows. */
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { after, before, test } from 'node:test';
import type { BrowserContext, Page } from 'playwright-core';
import { launchWithExtension } from './chromium.ts';

const EXTENSION = resolve('dist/e2e');

let context: BrowserContext;
let profile: string;

before(async () => {
  profile = await mkdtemp(join(tmpdir(), 'atria-a11y-e2e-'));
  context = await launchWithExtension(profile, EXTENSION, {
    viewport: { width: 1440, height: 900 },
    colorScheme: 'light',
  });
});

after(async () => {
  await context?.close();
  await rm(profile, { recursive: true, force: true });
});

async function openTab(): Promise<Page> {
  const page = await context.newPage();
  await page.goto('chrome://newtab/');
  await page.waitForSelector('.background');
  return page;
}

/** A tab with default settings, so tests do not depend on each other's changes. */
async function freshTab(): Promise<Page> {
  const page = await openTab();
  await page.evaluate(async () => {
    await chrome.storage.local.clear();
    localStorage.clear();
  });
  await page.reload();
  await page.waitForSelector('.background');
  return page;
}

async function openSettings(page: Page, tab: string): Promise<void> {
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  await page.getByRole('tab', { name: tab, exact: true }).click();
}

interface FocusInfo {
  tag: string | null;
  text: string;
  isBody: boolean;
  insideDialog: boolean;
  isActiveTab: boolean;
}

async function activeElement(page: Page): Promise<FocusInfo> {
  return page.evaluate(() => {
    const element = document.activeElement;
    const dialog = document.querySelector('dialog[open]');
    return {
      tag: element?.tagName ?? null,
      text: (element?.textContent ?? '').trim(),
      isBody: element === document.body,
      insideDialog: !!dialog && !!element && dialog.contains(element),
      isActiveTab:
        element instanceof HTMLElement &&
        element.matches('.panel .tabs [role="tab"][aria-selected="true"]'),
    };
  });
}

async function tabUntil(page: Page, selector: string, max = 40): Promise<boolean> {
  for (let press = 0; press < max; press++) {
    await page.keyboard.press('Tab');
    const matched = await page.evaluate((query) => {
      const element = document.activeElement;
      return !!element && element.matches(query);
    }, selector);
    if (matched) return true;
  }
  return false;
}

function ringOf(element: Element) {
  const style = getComputedStyle(element);
  return {
    outlineStyle: style.outlineStyle,
    outlineWidth: style.outlineWidth,
    outlineColor: style.outlineColor,
    outlineOffset: style.outlineOffset,
    boxShadow: style.boxShadow,
  };
}

test('settings panel reflows at 320px in English and Persian', async (t) => {
  const page = await freshTab();
  t.after(() => page.close());
  await page.setViewportSize({ width: 320, height: 568 });
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  const panel = page.locator('.panel');
  await panel.waitFor();
  const checkTabs = async (closeName: string, tabs: string[], labels: string[]) => {
    await page.evaluate(async () => {
      await document.fonts.ready;
    });
    for (let index = 0; index < tabs.length; index++) {
      const tab = tabs[index]!;
      await page.getByRole('tab', { name: tab, exact: true }).click();
      const overflow = await panel.evaluate((element) => element.scrollWidth - element.clientWidth);
      assert.equal(overflow, 0, `${labels[index]} tab should not overflow horizontally at 320px`);
      const close = page.getByRole('button', { name: closeName, exact: true });
      const box = await close.boundingBox();
      assert.ok(box, 'close button should be rendered');
      assert.ok(
        box.width >= 40 && box.height >= 40,
        `close button target ${box.width}x${box.height} should be at least 40x40`,
      );
      assert.ok(
        box.x >= 0 && box.y >= 0 && box.x + box.width <= 320 && box.y + box.height <= 568,
        `close button ${JSON.stringify(box)} should be fully inside the 320x568 viewport`,
      );
      for (const label of tabs) {
        const tabBox = await page.getByRole('tab', { name: label, exact: true }).boundingBox();
        assert.ok(tabBox, `tab ${label} should be rendered`);
        assert.ok(
          tabBox.height >= 40,
          `tab ${label} target height ${tabBox.height} should be at least 40px`,
        );
        assert.ok(
          tabBox.x >= 0 &&
            tabBox.y >= 0 &&
            tabBox.x + tabBox.width <= 320 &&
            tabBox.y + tabBox.height <= 568,
          `tab ${label} ${JSON.stringify(tabBox)} should be fully inside the 320x568 viewport`,
        );
      }
    }
  };
  const english = ['Appearance', 'Search', 'Plugins', 'Backup'];
  await checkTabs('Close settings', english, english);
  await page.getByRole('tab', { name: 'Appearance', exact: true }).click();
  await page.getByLabel('Language').selectOption({ label: 'فارسی' });
  await page.locator('html[dir="rtl"]').waitFor();
  await page.getByRole('button', { name: 'بستن تنظیمات', exact: true }).waitFor();
  const persian = ['ظاهر', 'جستجو', 'افزونه‌ها', 'پشتیبان'];
  await checkTabs(
    'بستن تنظیمات',
    persian,
    persian.map((label) => `fa:${label}`),
  );
});

test('the mark stays under the chosen option when the direction changes', async (t) => {
  const page = await freshTab();
  t.after(() => page.close());
  await openSettings(page, 'Appearance');
  // How far each mark is from its chosen option, in pixels.
  const offsets = () =>
    page.locator('.choice').evaluateAll((rows) =>
      rows.map((row) => {
        const chosen = row.querySelector(':checked + span')!.getBoundingClientRect();
        const left = parseFloat((row as HTMLElement).style.getPropertyValue('--mark-left'));
        return Math.abs(row.getBoundingClientRect().left + 3 + left - chosen.left);
      }),
    );
  for (const [label, language, direction] of [
    ['Language', 'fa', 'rtl'],
    ['زبان', 'en', 'ltr'],
  ] as const) {
    await page.getByLabel(label).selectOption(language);
    await page.locator(`html[dir="${direction}"]`).waitFor();
    const found = await offsets();
    assert.ok(found.length > 0 && found.every((offset) => offset < 1), `${direction}: ${found}`);
  }
});

test('normal-width settings tabs stay on one row and keep the close button at 40px', async (t) => {
  const page = await freshTab();
  t.after(() => page.close());
  await openSettings(page, 'Appearance');
  await page.evaluate(async () => {
    await document.fonts.ready;
  });
  const tabs = page.getByRole('tab');
  const boxes = await tabs.evaluateAll((elements) =>
    elements.map((element) => {
      const box = element.getBoundingClientRect();
      return {
        x: box.x,
        y: box.y,
        width: box.width,
        height: box.height,
        right: box.right,
        clipped: element.scrollWidth > element.clientWidth + 1,
      };
    }),
  );
  assert.equal(boxes.length, 4);
  const firstTop = Math.round(boxes[0]!.y);
  assert.ok(
    boxes.every((box) => Math.abs(box.y - firstTop) < 1),
    `tabs should stay on one row at normal width: ${JSON.stringify(boxes)}`,
  );
  assert.ok(
    boxes.every((box) => !box.clipped),
    `tab labels should not be clipped: ${JSON.stringify(boxes)}`,
  );
  const close = page.getByRole('button', { name: 'Close settings', exact: true });
  const closeBox = await close.boundingBox();
  assert.ok(closeBox, 'close button should be rendered');
  assert.ok(
    closeBox.width >= 40 && closeBox.height >= 40,
    `close button should keep a 40px target, got ${closeBox.width}x${closeBox.height}`,
  );
  assert.ok(
    boxes.every((box) => box.right <= closeBox.x),
    `tabs should not overlap the close button: ${JSON.stringify({ boxes, closeBox })}`,
  );
  const panel = page.locator('.panel');
  const overflow = await panel.evaluate((element) => element.scrollWidth - element.clientWidth);
  assert.equal(overflow, 0, 'panel should not overflow horizontally at normal width');
});

test('narrow plugin drag handles stay inside the panel', async (t) => {
  const page = await freshTab();
  t.after(() => page.close());
  await openSettings(page, 'Plugins');
  for (const name of ['Clock', 'Bookmarks']) {
    await page.getByRole('button', { name: `Add ${name}`, exact: true }).click();
    await page.getByRole('button', { name: 'Add plugin', exact: true }).click();
    await page.getByRole('switch', { name: `Turn on ${name}` }).waitFor();
  }
  await page.setViewportSize({ width: 320, height: 568 });
  await page.evaluate(async () => {
    await document.fonts.ready;
  });
  const handle = page.locator('.drag-handle').first();
  await handle.waitFor();
  const panel = page.locator('.panel');
  const [handleBox, panelBox] = await Promise.all([handle.boundingBox(), panel.boundingBox()]);
  assert.ok(handleBox, 'drag handle should be rendered');
  assert.ok(panelBox, 'panel should be rendered');
  assert.ok(
    handleBox.x >= panelBox.x,
    `drag handle ${JSON.stringify(handleBox)} should not be cut off by panel ${JSON.stringify(panelBox)}`,
  );
  assert.ok(
    handleBox.x + handleBox.width <= panelBox.x + panelBox.width,
    `drag handle ${JSON.stringify(handleBox)} should stay inside panel ${JSON.stringify(panelBox)}`,
  );
});

test('plugin review moves focus to its heading and restores it inside the dialog', async (t) => {
  const page = await freshTab();
  t.after(() => page.close());
  await openSettings(page, 'Plugins');
  await page.getByRole('button', { name: 'Add Clock', exact: true }).waitFor();
  assert.equal(
    await tabUntil(page, 'button[aria-label="Add Clock"]'),
    true,
    'keyboard should reach Add Clock',
  );
  await page.keyboard.press('Enter');
  await page.getByRole('heading', { name: 'Clock', level: 3 }).waitFor();
  let focused = await activeElement(page);
  assert.equal(focused.tag, 'H3');
  assert.equal(focused.text, 'Clock');
  assert.equal(focused.insideDialog, true);
  assert.equal(focused.isBody, false);
  await page.getByRole('button', { name: 'Cancel', exact: true }).focus();
  await page.keyboard.press('Enter');
  await page.getByRole('button', { name: 'Add Clock', exact: true }).waitFor();
  focused = await activeElement(page);
  assert.equal(focused.isBody, false, 'cancel must restore focus instead of dropping it to body');
  assert.equal(focused.insideDialog, true, 'restored focus must remain inside the dialog');
  assert.equal(focused.isActiveTab, true, 'cancel should restore focus to the active Plugins tab');
  assert.equal(focused.text, 'Plugins');

  assert.equal(await tabUntil(page, 'button[aria-label="Add Clock"]'), true);
  await page.keyboard.press('Enter');
  await page.getByRole('heading', { name: 'Clock', level: 3 }).waitFor();
  await page.getByRole('button', { name: 'Add plugin', exact: true }).focus();
  await page.keyboard.press('Enter');
  await page.getByRole('switch', { name: 'Turn on Clock' }).waitFor();
  focused = await activeElement(page);
  assert.equal(focused.isBody, false, 'install must restore focus instead of dropping it to body');
  assert.equal(focused.insideDialog, true);
  assert.equal(focused.isActiveTab, true, 'install should restore focus to the active Plugins tab');
  assert.equal(focused.text, 'Plugins');
});

test('backup review keeps focus in the dialog and restores into a persistent status region', async (t) => {
  const page = await freshTab();
  t.after(() => page.close());
  await openSettings(page, 'Backup');
  const panel = page.locator('.panel');
  const status = panel.locator('[role="status"]');
  assert.equal(await status.count(), 1, 'Backup tab should always render a status region');
  assert.equal((await status.textContent())?.trim(), '', 'status region starts empty');
  await status.evaluate((element) => {
    (element as HTMLElement).dataset.probe = 'persistent';
  });
  const backup = JSON.stringify({
    format: 'atria-backup',
    version: 1,
    created: new Date().toISOString(),
    settings: {},
    image: null,
    plugins: [],
  });
  const selectBackup = async () => {
    await panel.locator('input[type="file"]').setInputFiles({
      name: 'backup.json',
      mimeType: 'application/json',
      buffer: Buffer.from(backup),
    });
    await page.getByRole('heading', { name: 'Restore this backup?', level: 3 }).waitFor();
  };
  await selectBackup();
  let focused = await activeElement(page);
  assert.equal(focused.tag, 'H3');
  assert.equal(focused.text, 'Restore this backup?');
  assert.equal(focused.insideDialog, true);
  assert.equal(focused.isBody, false);
  assert.equal(
    await panel.locator('[role="status"][data-probe="persistent"]').count(),
    1,
    'the status region must survive the swap into the review',
  );
  await page.getByRole('button', { name: 'Cancel', exact: true }).focus();
  await page.keyboard.press('Enter');
  await page.getByRole('heading', { name: 'Restore a backup', level: 3 }).waitFor();
  focused = await activeElement(page);
  assert.equal(focused.isBody, false, 'cancel must restore focus instead of dropping it to body');
  assert.equal(focused.insideDialog, true, 'restored focus must remain inside the dialog');
  assert.equal(focused.isActiveTab, true, 'cancel should restore focus to the active Backup tab');
  assert.equal(focused.text, 'Backup');
  assert.equal(
    (await panel.locator('[role="status"][data-probe="persistent"]').textContent())?.trim(),
    '',
  );

  await selectBackup();
  focused = await activeElement(page);
  assert.equal(focused.tag, 'H3');
  await page.getByRole('button', { name: 'Replace everything', exact: true }).focus();
  await page.keyboard.press('Enter');
  await page.getByText('Your backup is restored.').waitFor({ timeout: 15000 });
  const region = panel.locator('[role="status"][data-probe="persistent"]');
  assert.equal(
    await region.count(),
    1,
    'restore result must be rendered inside the persistent status region',
  );
  assert.match((await region.textContent()) ?? '', /Your backup is restored\./);
  focused = await activeElement(page);
  assert.equal(focused.isBody, false, 'restore must restore focus instead of dropping it to body');
  assert.equal(focused.insideDialog, true);
  assert.equal(focused.isActiveTab, true, 'restore should restore focus to the active Backup tab');
  assert.equal(focused.text, 'Backup');
});

test('selected swatch keeps its pressed cue distinct from focus and unselected states', async (t) => {
  const page = await freshTab();
  t.after(() => page.close());
  await openSettings(page, 'Appearance');
  const color = page.getByRole('radio', { name: 'Color', exact: true });
  await color.check();
  if ((await page.locator('.swatch[aria-pressed="true"]').count()) === 0) {
    await page.locator('.swatch').first().click();
  }
  const swatch = page.locator('.swatch[aria-pressed="true"]');
  assert.equal(await swatch.count(), 1, 'exactly one swatch should be selected');
  const pressed = await swatch.evaluate(ringOf);
  await color.focus();
  assert.equal(
    await tabUntil(page, '.swatch[aria-pressed="true"]'),
    true,
    'keyboard focus should reach the selected swatch',
  );
  assert.equal(
    await swatch.evaluate((element) => element.matches(':focus-visible')),
    true,
    'the selected swatch should be keyboard focus-visible',
  );
  const focusedSelected = await swatch.evaluate(ringOf);
  const swatches = page.locator('.swatch');
  const count = await swatches.count();
  assert.ok(count > 1, 'there should be more than one swatch');
  const selectedIndex = await swatches.evaluateAll((elements) =>
    elements.findIndex((element) => element.getAttribute('aria-pressed') === 'true'),
  );
  if (selectedIndex < count - 1) await page.keyboard.press('Tab');
  else await page.keyboard.press('Shift+Tab');
  const focusedUnselected = page.locator('.swatch:focus:not([aria-pressed="true"])');
  assert.equal(await focusedUnselected.count(), 1, 'focus should move to an unselected swatch');
  assert.equal(
    await focusedUnselected.evaluate((element) => element.matches(':focus-visible')),
    true,
  );
  const focusedUnselectedRing = await focusedUnselected.evaluate(ringOf);
  assert.notEqual(focusedSelected.outlineStyle, 'none', 'focused swatch needs a visible outline');
  const ringDiffers = (first: typeof pressed, second: typeof pressed) =>
    first.outlineStyle !== second.outlineStyle ||
    first.outlineWidth !== second.outlineWidth ||
    first.outlineColor !== second.outlineColor ||
    first.outlineOffset !== second.outlineOffset ||
    first.boxShadow !== second.boxShadow;
  assert.ok(
    ringDiffers(focusedSelected, pressed),
    `focused selected swatch ${JSON.stringify(focusedSelected)} must differ from unfocused pressed state ${JSON.stringify(pressed)}`,
  );
  assert.ok(
    ringDiffers(focusedSelected, focusedUnselectedRing),
    `focused selected swatch ${JSON.stringify(focusedSelected)} must keep a pressed cue distinct from focused unselected swatch ${JSON.stringify(focusedUnselectedRing)}`,
  );
});
