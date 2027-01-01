/**
 * The checks of the accessibility audit on 0.4.2 that axe cannot make: the keyboard reaches every
 * control and shows where it is (2.1.1, 2.1.2, 2.4.7), dialogs keep the focus (2.4.3), nothing
 * needs sideways scrolling or is cut off at 320 px wide or at 200 % zoom (1.4.10, 1.4.4), nor with
 * wider text spacing (1.4.12), and nothing moves with reduced motion (2.3.3). On the page, in the
 * compact views, the widget menu, every settings tab, arranging widgets and restoring a backup, in
 * English and Persian, light and dark. Target size and high contrast have their own files,
 * target-size.e2e.ts and high-contrast.e2e.ts, and firefox.e2e.ts runs the keyboard and motion
 * checks in Firefox.
 */
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { after, before, test } from 'node:test';
import type { BrowserContext, Frame, Page } from 'playwright-core';
import { launchWithExtension } from './chromium.ts';

const WIDGETS = ['Clock', 'Quick Notes', 'Calendar', 'Bookmarks', 'Tasks', 'Weather', 'Focus'];
const IDS = ['clock', 'quick-notes', 'calendar', 'bookmarks', 'tasks', 'weather', 'focus-timer'];
const COMPACT = ['quick-notes', 'calendar', 'tasks', 'weather', 'focus-timer'];
const TABS = ['appearance', 'search', 'plugins', 'backup'];
const VIEWPORT = { width: 1440, height: 900 };
/** 200 % zoom of the usual window: half as many CSS pixels each way. */
const ZOOMED = { width: VIEWPORT.width / 2, height: VIEWPORT.height / 2 };
const NARROW = { width: 320, height: 640 };
const BACKUP = JSON.stringify({
  format: 'atria-backup',
  version: 1,
  created: '2026-12-24T12:00:00.000Z',
  settings: {},
  image: null,
  plugins: [],
});

let context: BrowserContext;
let profile: string;
let page: Page;

before(async () => {
  profile = await mkdtemp(join(tmpdir(), 'atria-accessibility-checks-'));
  context = await launchWithExtension(profile, resolve('dist/e2e'), {
    viewport: VIEWPORT,
    colorScheme: 'light',
    locale: 'en-US',
  });
  // Weather never reaches the real service; it shows what is stored below.
  await context.route(/^https:\/\/(api|geocoding-api)\.open-meteo\.com\//, (route) =>
    route.fulfill({ status: 503, body: 'Unavailable' }),
  );
  page = await context.newPage();
  await page.goto('chrome://newtab/');
  await page.waitForSelector('.background');
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  await page.getByRole('tab', { name: 'Plugins', exact: true }).click();
  for (const name of WIDGETS) {
    await page.getByRole('button', { name: `Add ${name}`, exact: true }).click();
    await page.getByRole('button', { name: 'Add plugin', exact: true }).click();
    await page.getByRole('switch', { name: `Turn on ${name}` }).waitFor();
  }
  // Something in every list, so that all of it is checked.
  await page.evaluate(async () => {
    await chrome.storage.local.set({
      'plugin-data:tasks': {
        tasks: [
          { id: 'a', text: 'Water the plants', done: false },
          { id: 'b', text: 'Call the bank', done: true },
        ],
      },
      'plugin-data:weather': {
        city: {
          name: 'Tehran',
          region: 'Tehran Province, Iran',
          latitude: 35.69,
          longitude: 51.42,
        },
        weather: {
          key: '35.69,51.42,celsius',
          at: Date.now(),
          weather: {
            temperature: 7,
            code: 2,
            day: true,
            days: [
              { date: '2026-12-23', code: 45, high: 8, low: 0 },
              { date: '2026-12-24', code: 61, high: 10, low: 2 },
              { date: '2026-12-25', code: 0, high: 12, low: 3 },
              { date: '2026-12-26', code: 73, high: 4, low: -2 },
            ],
          },
        },
      },
    });
  });
});

after(async () => {
  await context?.close();
  await rm(profile, { recursive: true, force: true });
});

/** The page and each plugin frame, with a name for messages. */
async function documents(): Promise<{ name: string; frame: Frame }[]> {
  const all = [{ name: 'page', frame: page.mainFrame() }];
  for (const frame of page.frames()) {
    if (frame === page.mainFrame()) continue;
    const id = await (await frame.frameElement()).getAttribute('data-plugin');
    all.push({ name: id ?? 'frame', frame });
  }
  return all;
}

/** Waits until nothing moves, and until each widget has drawn what it shows. */
async function settle() {
  let before = '';
  for (let i = 0; i < 20; i++) {
    const now: string[] = [];
    for (const { frame } of await documents()) {
      now.push(
        await frame.evaluate(async () => {
          await Promise.all(
            document
              .getAnimations()
              .filter((a) => a.effect?.getComputedTiming().iterations !== Infinity)
              .map(({ finished }) => finished.catch(() => {})),
          );
          return `${document.querySelectorAll('*').length}`;
        }),
      );
    }
    if (now.join() === before) return;
    before = now.join();
    await page.waitForTimeout(150);
  }
}

async function showPage(language: 'en' | 'fa', theme: 'light' | 'dark') {
  await page.evaluate(
    async (changes) => {
      const { settings } = (await chrome.storage.local.get('settings')) as { settings: object };
      await chrome.storage.local.set({ settings: { ...settings, ...changes } });
    },
    { language, theme },
  );
  await page.reload();
  await page.waitForSelector(`html[lang=${language}][data-scheme=${theme}]`);
  for (const id of IDS) await page.locator(`iframe[data-plugin=${id}].is-visible`).waitFor();
  await settle();
}

/** Turns the compact view of every widget that has one on or off, and waits until all show it. */
async function setCompact(on: boolean) {
  await page.evaluate(
    async ({ ids, on }) => {
      const { plugins = [] } = (await chrome.storage.local.get('plugins')) as {
        plugins?: Array<Record<string, unknown>>;
      };
      await chrome.storage.local.set({
        plugins: plugins.map(({ compact: _compact, ...plugin }) =>
          on && ids.includes(plugin.id as string) ? { ...plugin, compact: true } : plugin,
        ),
      });
    },
    { ids: COMPACT, on },
  );
  for (const id of COMPACT) {
    await page
      .frameLocator(`iframe[data-plugin=${id}]`)
      .locator(`:root[data-compact=${on}]`)
      .waitFor({ state: 'attached' });
  }
  await settle();
}

const panel = () => page.locator('dialog.panel');

async function openSettings(tab: string) {
  if (!(await panel().count())) {
    await page.locator('.settings-button').click();
    await panel().waitFor();
  }
  await settle();
  await page.locator(`#settings-tab-${tab}`).click();
  await page.locator(`#settings-tab-${tab}[aria-selected=true]`).waitFor();
  // Folded sections are opened, so that what is in them is checked too.
  await panel().evaluate((dialog) =>
    dialog.querySelectorAll('details').forEach((details) => (details.open = true)),
  );
  await settle();
}

async function closeDialogs() {
  while (await page.locator('dialog[open]').count()) {
    await page.keyboard.press('Escape');
    await page.waitForTimeout(50);
  }
  await settle();
}

async function openArranging() {
  await openSettings('plugins');
  await page.locator('.arrange-button').click();
  await page.locator('dialog.arrange[open]').waitFor();
  await settle();
}

async function openRestore() {
  await openSettings('backup');
  await panel()
    .locator('input[type="file"]')
    .setInputFiles({
      name: 'backup.json',
      mimeType: 'application/json',
      buffer: Buffer.from(BACKUP),
    });
  await panel().locator('h3[tabindex="-1"]').waitFor();
  await settle();
}

/** Every screen, from the page to the dialogs, ready to be checked one after the other. */
const SCREENS: { name: string; show: () => Promise<void> }[] = [
  { name: 'page', show: async () => {} },
  { name: 'compact views', show: () => setCompact(true) },
  ...TABS.map((tab) => ({ name: `settings ${tab}`, show: () => openSettings(tab) })),
  { name: 'arranging', show: openArranging },
  { name: 'restoring a backup', show: openRestore },
];

async function leave(screen: string) {
  await closeDialogs();
  if (screen === 'compact views') await setCompact(false);
}

interface Stop {
  where: string;
  id: string;
  name: string;
  ring: boolean;
  dialog: string | null;
}

/** What has the focus now, inside a plugin frame if one has it, and whether it shows a ring. */
async function focused(): Promise<Stop | null> {
  const describe = (where: string): Stop | { frame: string } | null => {
    const element = document.activeElement as HTMLElement | null;
    // First: while a plugin frame takes the focus, the page can briefly say it has none.
    if (element?.tagName === 'IFRAME') return { frame: element.dataset.plugin ?? '' };
    if (!element || element === document.body) return null;
    // On the browser's toolbar, the page can still name the control it had focused. Not asked in a
    // plugin frame, which can say it has no focus for a while after the focus came into it.
    if (where === 'page' && !document.hasFocus()) return null;
    const ids = ((window as unknown as { stops?: WeakMap<Element, string> }).stops ??=
      new WeakMap());
    if (!ids.has(element)) ids.set(element, `${where}#${Math.random().toString(36).slice(2)}`);
    // A ring on the control, or on what holds it, as the search bar does.
    const ring = [element, element.parentElement, element.parentElement?.parentElement].some(
      (each) => {
        if (!each?.matches(':focus-within')) return false;
        const style = getComputedStyle(each);
        return style.outlineStyle !== 'none' && parseFloat(style.outlineWidth) >= 1;
      },
    );
    const name = (element.ariaLabel || element.textContent || element.tagName).trim().slice(0, 40);
    const dialog = element.closest('dialog[open]')?.className ?? null;
    return {
      where,
      id: ids.get(element)!,
      name: `${where}: ${element.tagName.toLowerCase()} "${name}"`,
      ring,
      dialog,
    };
  };
  // On its way into a plugin frame, the focus is for a moment nowhere. Only after a while does
  // nowhere mean the browser's toolbar.
  let top = await page.evaluate(describe, 'page');
  for (let i = 0; !top && i < 12; i++) {
    await page.waitForTimeout(25);
    top = await page.evaluate(describe, 'page');
  }
  if (!top || !('frame' in top)) return top;
  const frame = (await documents()).find(({ name }) => name === top.frame)?.frame;
  // A plugin frame runs on its own, so it can learn a moment after the page that it has the focus.
  for (let i = 0; frame && i < 80; i++) {
    const inside = await frame.evaluate(describe, top.frame);
    if (inside && 'id' in inside) return inside;
    await page.waitForTimeout(25);
  }
  return null;
}

/** Presses a key until the focus comes back to where it started, and lists each stop on the way. */
async function goAround(
  key = 'Tab',
  limit = 300,
): Promise<{ stops: Stop[]; stuck: string | null }> {
  const stops: Stop[] = [];
  for (let i = 0; i < limit; i++) {
    await page.keyboard.press(key);
    const stop = await focused();
    if (!stop) continue; // the browser's own toolbar
    if (stop.id === stops[0]?.id) return { stops, stuck: null };
    if (stops.at(-1)?.id === stop.id) return { stops, stuck: `stays on ${stop.name}` };
    stops.push(stop);
  }
  return { stops, stuck: `does not come back round in ${limit} presses` };
}

/** Every control a person can reach with Tab in each document, and whether the focus got there. */
async function unreached(): Promise<string[]> {
  const all: string[] = [];
  // Behind a dialog, the page and its widgets are out of reach, as they should be.
  const modal = await page.evaluate(() => !!document.querySelector('dialog[open]:modal'));
  for (const { name: where, frame } of modal
    ? [{ name: 'page', frame: page.mainFrame() }]
    : await documents()) {
    all.push(
      ...(await frame.evaluate((where) => {
        const ids = (window as unknown as { stops?: WeakMap<Element, string> }).stops;
        const modal = document.querySelector('dialog[open]:modal');
        const list = [
          ...document.querySelectorAll<HTMLElement>(
            'button, a[href], input:not([type=hidden]), select, textarea, summary, [tabindex]',
          ),
        ].filter((element) => {
          if (element.tabIndex < 0 || (element as HTMLButtonElement).disabled) return false;
          if (modal && !modal.contains(element)) return false;
          const box = element.getBoundingClientRect();
          if (!box.width || !box.height) return false;
          if (
            element.closest('[inert], [hidden], dialog:not([open]), [popover]:not(:popover-open)')
          )
            return false;
          return getComputedStyle(element).visibility !== 'hidden';
        });
        // A group of radios is a single stop.
        const groupOf = (element: HTMLElement) => {
          const input = element as HTMLInputElement;
          return input.type === 'radio'
            ? list.filter((each) => (each as HTMLInputElement).name === input.name)
            : [element];
        };
        return list
          .filter((element) => groupOf(element)[0] === element)
          .filter((element) => !groupOf(element).some((each) => ids?.has(each)))
          .map((element) => {
            const name = (element.ariaLabel || element.textContent || element.tagName).trim();
            return `${where}: ${element.tagName.toLowerCase()} "${name.slice(0, 40)}"`;
          });
      }, where)),
    );
  }
  return all;
}

/** In each document: whether it scrolls sideways, and text cut off by a box too small for it. */
async function cutOff(): Promise<string[]> {
  const problems: string[] = [];
  for (const { name: where, frame } of await documents()) {
    problems.push(
      ...(await frame.evaluate((where) => {
        const found: string[] = [];
        const root = document.documentElement;
        if (root.scrollWidth > root.clientWidth + 1) {
          found.push(`${where} scrolls sideways, ${root.scrollWidth} > ${root.clientWidth}`);
        }
        for (const element of document.querySelectorAll<HTMLElement>('body *')) {
          if (element.closest('.visually-hidden, [hidden], [inert], dialog:not([open])')) continue;
          const style = getComputedStyle(element);
          if (style.visibility === 'hidden' || style.display === 'contents') continue;
          const label = `${element.tagName.toLowerCase()}.${String(element.className).split(' ')[0]}`;
          // A box of its own that scrolls sideways, such as the settings panel.
          const scrolls = (value: string) => value === 'auto' || value === 'scroll';
          if (scrolls(style.overflowX) && element.scrollWidth > element.clientWidth + 1) {
            found.push(`${where}: ${label} scrolls sideways`);
            continue;
          }
          const clips = (value: string) => value === 'hidden' || value === 'clip';
          const wide = clips(style.overflowX) && element.scrollWidth > element.clientWidth + 1;
          const tall = clips(style.overflowY) && element.scrollHeight > element.clientHeight + 1;
          const text = (element.innerText || '').trim();
          if ((wide || tall) && text)
            found.push(`${where}: "${text.slice(0, 30)}" is cut off in ${label}`);
        }
        return found;
      }, where)),
    );
  }
  const outside = await page.evaluate(() =>
    [...document.querySelectorAll<HTMLElement>('.widget.is-visible, dialog[open]')].flatMap(
      (element) => {
        const box = element.getBoundingClientRect();
        const name = element.dataset.widget ?? element.className;
        return box.left < -1 || box.right > innerWidth + 1
          ? [`${name} is out of reach sideways`]
          : [];
      },
    ),
  );
  return [...problems, ...outside];
}

/** WCAG's text spacing, 1.4.12, in every document, or back to normal. */
async function widenSpacing(on: boolean) {
  for (const { frame } of await documents()) {
    await frame.evaluate((on) => {
      const marked = (sheet: CSSStyleSheet) => sheet.cssRules[0]?.cssText.includes('0.12em');
      document.adoptedStyleSheets = document.adoptedStyleSheets.filter((each) => !marked(each));
      if (!on) return;
      // A constructed sheet, which the pages' policies allow, unlike a style element.
      const sheet = new CSSStyleSheet();
      sheet.replaceSync(`* {
        line-height: 1.5 !important; letter-spacing: 0.12em !important;
        word-spacing: 0.16em !important;
      }
      p { margin-block-end: 2em !important; }`);
      document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet];
    }, on);
  }
  await settle();
}

/** Anything in any document that moves, or would move when it changes. */
async function moving(): Promise<string[]> {
  const found: string[] = [];
  for (const { name: where, frame } of await documents()) {
    found.push(
      ...(await frame.evaluate((where) => {
        const label = (element: Element | null | undefined) =>
          `${element?.tagName.toLowerCase()}.${String(element?.className).split(' ')[0]}`;
        const lines = document
          .getAnimations()
          .filter((each) => each.playState === 'running')
          .map(
            (each) =>
              `${where}: an animation runs on ${label((each.effect as KeyframeEffect).target)}`,
          );
        for (const element of document.querySelectorAll('*')) {
          const style = getComputedStyle(element);
          const takesTime = (value: string) =>
            value.split(',').some((each) => parseFloat(each) > 0);
          if (takesTime(style.transitionDuration) && style.transitionProperty !== 'none') {
            lines.push(`${where}: ${label(element)} has a transition`);
          }
          if (style.animationName !== 'none')
            lines.push(`${where}: ${label(element)} has an animation`);
        }
        return lines;
      }, where)),
    );
  }
  return found;
}

for (const language of ['en', 'fa'] as const) {
  for (const theme of ['light', 'dark'] as const) {
    const label = `${language === 'en' ? 'English' : 'Persian'}, ${theme}`;

    test(`the keyboard reaches every control and shows where it is, ${label}`, async () => {
      await showPage(language, theme);
      const problems: string[] = [];
      for (const screen of SCREENS) {
        await screen.show();
        const { stops, stuck } = await goAround();
        if (stuck) problems.push(`${screen.name}: the focus ${stuck}`);
        for (const stop of stops) {
          if (!stop.ring) problems.push(`${screen.name}: no focus ring on ${stop.name}`);
        }
        problems.push(
          ...(await unreached()).map((line) => `${screen.name}: Tab never reaches ${line}`),
        );
        // A dialog keeps the focus while it is open (2.4.3).
        const dialog =
          screen.name.startsWith('settings') || screen.name.startsWith('restoring')
            ? 'panel'
            : screen.name === 'arranging'
              ? 'arrange'
              : null;
        if (dialog) {
          for (const stop of stops.filter((each) => !each.dialog?.includes(dialog))) {
            problems.push(`${screen.name}: the focus leaves the dialog, to ${stop.name}`);
          }
        }
        await leave(screen.name);
      }

      // The widget menu goes round with the arrow keys, and Escape goes back to its button.
      await page.locator('.widget[data-widget=calendar] .widget-menu-button').focus();
      await page.keyboard.press('Enter');
      await page.locator('.widget-menu button:focus').waitFor();
      const { stops, stuck } = await goAround('ArrowDown');
      if (stuck) problems.push(`widget menu: the focus ${stuck}`);
      const items = await page.locator('.widget-menu button:visible').count();
      if (stops.length !== items)
        problems.push(`widget menu: ${stops.length} of ${items} items reached`);
      for (const stop of stops.filter(({ ring }) => !ring)) {
        problems.push(`widget menu: no focus ring on ${stop.name}`);
      }
      await page.keyboard.press('Escape');
      assert.equal(
        await page.evaluate(() => document.activeElement?.matches('.widget-menu-button')),
        true,
        'Escape puts the focus back on the menu button',
      );
      assert.deepEqual(problems, []);
    });

    test(`nothing scrolls sideways or is cut off at 320 px or at 200 % zoom, ${label}`, async () => {
      await showPage(language, theme);
      const problems: string[] = [];
      try {
        for (const size of [NARROW, ZOOMED]) {
          await page.setViewportSize(size);
          await settle();
          // Below 760 px the page is one column, so there is nothing to arrange.
          for (const screen of SCREENS.filter(({ name }) => name !== 'arranging')) {
            await screen.show();
            for (const line of await cutOff())
              problems.push(`${size.width} px, ${screen.name}: ${line}`);
            await leave(screen.name);
          }
        }
      } finally {
        await closeDialogs();
        await page.setViewportSize(VIEWPORT);
      }
      assert.deepEqual(problems, []);
    });

    test(`wider text spacing cuts nothing off, ${label}`, async () => {
      await showPage(language, theme);
      const problems: string[] = [];
      for (const screen of SCREENS) {
        await screen.show();
        await widenSpacing(true);
        const spaced = await page.evaluate(() => getComputedStyle(document.body).letterSpacing);
        assert.notEqual(spaced, 'normal', 'the wider spacing is in effect');
        for (const line of await cutOff()) problems.push(`${screen.name}: ${line}`);
        await widenSpacing(false);
        await leave(screen.name);
      }
      assert.deepEqual(problems, []);
    });
  }
}

test('nothing moves with reduced motion, and without it the check sees what does', async () => {
  await showPage('en', 'light');
  await openSettings('appearance');
  assert.notDeepEqual(await moving(), [], 'without reduced motion, transitions are found');
  await closeDialogs();

  await page.emulateMedia({ reducedMotion: 'reduce' });
  try {
    await showPage('en', 'light');
    const problems: string[] = [];
    for (const screen of SCREENS) {
      await screen.show();
      problems.push(...(await moving()).map((line) => `${screen.name}: ${line}`));
      await leave(screen.name);
    }
    // Right after changes that move things otherwise: a new theme, a new task, the widget menu.
    await showPage('en', 'dark');
    problems.push(...(await moving()).map((line) => `new theme: ${line}`));
    const tasks = page.frameLocator('iframe[data-plugin=tasks]');
    await tasks.getByRole('textbox', { name: 'Add a task' }).fill('Read a book');
    await tasks.getByRole('textbox', { name: 'Add a task' }).press('Enter');
    problems.push(...(await moving()).map((line) => `new task: ${line}`));
    await page.locator('.widget[data-widget=calendar] .widget-menu-button').click();
    problems.push(...(await moving()).map((line) => `widget menu: ${line}`));
    await page.keyboard.press('Escape');
    assert.deepEqual(problems, []);
  } finally {
    await page.emulateMedia({ reducedMotion: 'no-preference' });
  }
});
