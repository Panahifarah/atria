/**
 * Scans the whole interface with axe-core for WCAG 2.2 A and AA problems: the page with the
 * included widgets, every settings tab and arranging widgets, in English and Persian, light and
 * dark. Plugin frames are scanned on their own, as they run in their own documents.
 */
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { after, before, test } from 'node:test';
import type { BrowserContext, Frame, Page } from 'playwright-core';
import { launchWithExtension } from './chromium.ts';

const { source } = createRequire(import.meta.url)('axe-core') as { source: string };
const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];
const WIDGETS = ['Clock', 'Quick Notes', 'Calendar', 'Bookmarks', 'Tasks', 'Weather', 'Focus'];
const TABS = ['appearance', 'search', 'plugins', 'backup'];

let context: BrowserContext;
let profile: string;
let page: Page;

interface Problem {
  id: string;
  impact: string | null;
  help: string;
  nodes: { target: unknown[]; failureSummary?: string }[];
}

/** Runs axe in one document, without going into its frames. */
async function scanFrame(frame: Frame, plugin: boolean): Promise<Problem[]> {
  // Not a script tag: the pages' policies allow only their own scripts.
  await frame.evaluate(source);
  return frame.evaluate(
    async ({ tags, plugin }) => {
      const axe = (window as unknown as { axe: { run: Function } }).axe;
      const { violations } = await axe.run(document, {
        runOnly: { type: 'tag', values: tags },
        iframes: false,
        resultTypes: ['violations'],
        // A plugin frame is transparent, and axe cannot see the page behind it, so it measures
        // against white. The colors plugins get are checked on every background instead, in
        // settings-sync.e2e.ts, and the design guide asks plugins to use only those.
        rules: plugin ? { 'color-contrast': { enabled: false } } : {},
      });
      return violations as Problem[];
    },
    { tags: TAGS, plugin },
  );
}

/** Every problem on the page and in its plugin frames, one line each. */
async function scan(where: string): Promise<string[]> {
  // Colors move for 700ms when the theme changes, and the panel slides in.
  await page.evaluate(() =>
    Promise.all(
      document
        .getAnimations()
        .filter((a) => a.effect?.getComputedTiming().iterations !== Infinity)
        .map(({ finished }) => finished.catch(() => {})),
    ),
  );
  await page.waitForTimeout(800);
  const lines: string[] = [];
  for (const frame of page.frames()) {
    const name =
      frame === page.mainFrame()
        ? 'page'
        : await frame.frameElement().then((element) => element.getAttribute('data-plugin'));
    for (const problem of await scanFrame(frame, frame !== page.mainFrame())) {
      for (const node of problem.nodes) {
        const summary = node.failureSummary?.split('\n')[1]?.trim() ?? '';
        lines.push(
          `${where}, ${name}: ${problem.id} (${problem.impact}) at ${node.target.join(' ')}: ${summary}`,
        );
      }
    }
  }
  return lines;
}

const button = (name: string) => page.getByRole('button', { name, exact: true });

/** Opens a settings tab once the panel has stopped sliding, which can swallow a click. */
async function openTab(tab: string) {
  await page
    .locator('dialog.panel')
    .evaluate((panel) => Promise.all(panel.getAnimations().map(({ finished }) => finished)));
  await page.locator(`#settings-tab-${tab}`).click();
  await page.locator(`#settings-tab-${tab}[aria-selected=true]`).waitFor();
}

before(async () => {
  profile = await mkdtemp(join(tmpdir(), 'atria-accessibility-'));
  context = await launchWithExtension(profile, resolve('dist/e2e'), {
    viewport: { width: 1440, height: 900 },
    colorScheme: 'light',
    locale: 'en-US',
  });
  // Weather never reaches the real service; it shows what is stored below, with a forecast.
  await context.route(/^https:\/\/(api|geocoding-api)\.open-meteo\.com\//, (route) =>
    route.fulfill({ status: 503, body: 'Unavailable' }),
  );
  page = await context.newPage();
  await page.goto('chrome://newtab/');
  await page.waitForSelector('.background');
  await button('Settings').click();
  await page.getByRole('tab', { name: 'Plugins', exact: true }).click();
  for (const name of WIDGETS) {
    await button(`Add ${name}`).click();
    await button('Add plugin').click();
    await page.getByRole('switch', { name: `Turn on ${name}` }).waitFor();
  }
  // A list with something in it, done and not, so that all of it is scanned.
  await page.evaluate(async () => {
    const { plugins = [] } = (await chrome.storage.local.get('plugins')) as {
      plugins?: Array<Record<string, unknown>>;
    };
    await chrome.storage.local.set({
      // Give one widget a custom opacity so the reset button is scanned alongside the slider.
      plugins: plugins.map((plugin) =>
        plugin.id === 'quick-notes' ? { ...plugin, backgroundOpacity: 35 } : plugin,
      ),
      // Two places under the clock, one of them on another day most of the time.
      'plugin-config:clock': { place1: 'Pacific/Auckland', place2: 'Europe/London' },
      'plugin-config:calendar': { holidays: true },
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

const COMPACT = ['quick-notes', 'calendar', 'tasks', 'weather', 'focus-timer'];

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
}

for (const language of ['en', 'fa'] as const) {
  for (const theme of ['light', 'dark'] as const) {
    test(`no accessibility problems in ${language === 'en' ? 'English' : 'Persian'}, ${theme}`, async () => {
      await page.evaluate(
        async (changes) => {
          const { settings } = (await chrome.storage.local.get('settings')) as { settings: object };
          await chrome.storage.local.set({ settings: { ...settings, ...changes } });
        },
        { language, theme },
      );
      await page.reload();
      await page.waitForSelector(`html[lang=${language}][data-scheme=${theme}]`);
      for (const id of [
        'clock',
        'quick-notes',
        'calendar',
        'bookmarks',
        'tasks',
        'weather',
        'focus-timer',
      ]) {
        await page.locator(`iframe[data-plugin=${id}].is-visible`).waitFor();
      }
      const problems = await scan('page');

      // The compact views, and the widget menu that turns them off again.
      await setCompact(true);
      problems.push(...(await scan('page, compact')));
      await page.locator('.widget[data-widget=calendar] .widget-menu-button').click();
      await page.locator('.widget-menu').waitFor();
      problems.push(...(await scan('widget menu')));
      await page.keyboard.press('Escape');
      await setCompact(false);

      await page.locator('.settings-button').click();
      for (const tab of TABS) {
        await openTab(tab);
        // Options of plugins are folded; open them, so that they are scanned too.
        if (tab === 'plugins') {
          for (const summary of await page.locator('.plugin summary').all()) await summary.click();
        }
        problems.push(...(await scan(`settings ${tab}`)));
      }
      await page.keyboard.press('Escape');
      await page.locator('dialog.panel').waitFor({ state: 'detached' });

      await page.locator('.settings-button').click();
      await openTab('plugins');
      await page.locator('.arrange-button').click();
      await page.locator('dialog.panel').waitFor({ state: 'detached' });
      problems.push(...(await scan('arranging')));
      await page.keyboard.press('Escape');

      assert.deepEqual(problems, []);
    });
  }
}
