/**
 * Drives the built extension in a real Chromium, Chrome or Edge. Set CHROMIUM_PATH if it is not
 * /usr/bin/chromium, and SCREENSHOTS to a folder to keep pictures of each state.
 */
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { createServer, type Server } from 'node:http';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { after, afterEach, before, test } from 'node:test';
import type { BrowserContext, Page } from 'playwright-core';
import { launchWithExtension } from './chromium.ts';

const EXTENSION = resolve('dist/e2e');
const { SCREENSHOTS } = process.env;
const PORT = 4399;

let context: BrowserContext;
let profile: string;
let server: Server;
const serverHits: string[] = [];
/** Files of a plugin under development, as its local server would return them. */
const developed: Record<string, string> = {};

before(async () => {
  profile = await mkdtemp(join(tmpdir(), 'atria-e2e-'));
  context = await launchWithExtension(profile, EXTENSION, {
    viewport: { width: 1440, height: 900 },
    colorScheme: 'light',
  });
  server = createServer((request, response) => {
    const file = developed[request.url ?? ''];
    if (file) return response.end(file);
    serverHits.push(request.url ?? '');
    response.setHeader('content-type', 'text/html');
    response.end('<title>Local page</title>');
  });
  await new Promise<void>((done, fail) => {
    server.once('error', fail);
    server.listen(PORT, 'localhost', done);
  });
});

/**
 * A test that fails stops before it closes its tabs. Left open, they would go on running plugins and
 * count in the tests after it, which then fail too. The browser's own first tab stays.
 */
afterEach(async () => {
  for (const [index, page] of context.pages().slice(1).entries()) {
    // What the tab showed and logged, frames included, to tell why from a CI log.
    const lines = consoleOf.get(page) ?? [];
    if (lines.length) console.log(`Left open: ${page.url()}\n  ${lines.slice(-20).join('\n  ')}`);
    if (SCREENSHOTS) {
      await page
        .screenshot({ path: join(SCREENSHOTS, `left-open-${Date.now()}-${index}.png`) })
        .catch(() => {});
    }
    await page.close();
  }
});

after(async () => {
  await context?.close();
  server?.close();
  await rm(profile, { recursive: true, force: true });
});

const pageErrors: string[] = [];
/** Everything each tab logged, from every frame, for a test that fails. */
const consoleOf = new WeakMap<Page, string[]>();

async function openTab(): Promise<Page> {
  const page = await context.newPage();
  page.on('pageerror', (error) => pageErrors.push(String(error)));
  const lines: string[] = [];
  consoleOf.set(page, lines);
  page.on('console', (message) => {
    lines.push(`${message.type()}: ${message.text().slice(0, 200)} (${message.location().url})`);
    // Frames log their own blocked attempts. Only Atria's page has to stay silent.
    const fromPage = /newtab\.html|newtab\.js|boot\.js/.test(message.location().url);
    if (message.type() === 'error' && fromPage) pageErrors.push(message.text().slice(0, 300));
  });
  await page.goto('chrome://newtab/');
  await page.waitForSelector('.background');
  return page;
}
async function shoot(page: Page, name: string) {
  if (SCREENSHOTS) await page.screenshot({ path: join(SCREENSHOTS, `${name}.png`) });
}
const openSettings = async (page: Page, tab: string) => {
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  await page.getByRole('tab', { name: tab, exact: true }).click();
};
const closeSettings = (page: Page) => page.keyboard.press('Escape');
const stored = (page: Page, key: string) =>
  page.evaluate(async (k) => (await chrome.storage.local.get(k))[k], key);
/**
 * Waits until something in storage is true. Not `page.waitForFunction`, which takes the promise of
 * an async function for a yes and does not wait at all.
 */
async function waitForStored(page: Page, key: string, check: (value: any) => boolean) {
  for (const end = Date.now() + 10_000; !check(await stored(page, key));) {
    assert.ok(Date.now() < end, `${key} did not change in time`);
    await page.waitForTimeout(20);
  }
}
async function addBundled(page: Page, name: string) {
  await page.getByRole('button', { name: `Add ${name}` }).click();
  await page.getByRole('button', { name: 'Add plugin' }).click();
  await page.getByRole('switch', { name: `Turn on ${name}` }).waitFor();
}
async function addFolder(page: Page, folder: string) {
  await page.locator('input[webkitdirectory]').setInputFiles(resolve('e2e/fixtures', folder));
  await page.getByRole('button', { name: 'Add plugin' }).click();
}

test('replaces the new tab page and works without plugins', async () => {
  const page = await openTab();
  assert.equal(await page.locator('iframe').count(), 0);
  await shoot(page, '01-default');

  await page.locator('body').click({ position: { x: 5, y: 5 } });
  await page.keyboard.type('localhost:4399/page');
  assert.equal(await page.getByRole('textbox').inputValue(), 'localhost:4399/page');
  await page.keyboard.press('Enter');
  await page.waitForURL('http://localhost:4399/page');
  await page.close();
});

test('Enter works right after the text, before the page has redrawn', async () => {
  const page = await openTab();
  // Browsers ignore Enter in a form whose submit button is disabled.
  assert.equal(await page.locator('.search-submit').isDisabled(), false);
  await page.evaluate(() => {
    const input = document.querySelector<HTMLInputElement>('.search-input')!;
    input.value = 'localhost:4399/fast';
    input.dispatchEvent(new InputEvent('input', { bubbles: true }));
    input.form!.requestSubmit();
  });
  await page.waitForURL('http://localhost:4399/fast', { timeout: 5000 });
  await page.close();
});

test('searches with the chosen engine', async () => {
  const page = await openTab();
  await openSettings(page, 'Search');
  await page.getByLabel('Search engine').selectOption('custom');
  await page.getByLabel('Search address').fill('http://localhost:4399/find?q=%s');
  await shoot(page, '02-search-settings');
  await closeSettings(page);
  await page.getByRole('textbox').fill('two words');
  const popup = context.waitForEvent('page');
  await page.keyboard.press('Control+Enter');
  const opened = await popup;
  await opened.waitForURL('http://localhost:4399/find?q=two%20words');
  await opened.close();
  await page.keyboard.press('Enter');
  await page.waitForURL('http://localhost:4399/find?q=two%20words');
  await page.close();
});

test('an input method keeps its keys, and an address keeps its spaces', async () => {
  const page = await openTab();
  const field = page.getByRole('textbox');
  // Enter and Escape that end a composition belong to the input method.
  await field.fill('東京');
  const pages = context.pages().length;
  await field.dispatchEvent('keydown', { key: 'Enter', ctrlKey: true, isComposing: true });
  await field.dispatchEvent('keydown', { key: 'Escape', isComposing: true });
  await page.waitForTimeout(300);
  assert.equal(await field.inputValue(), '東京');
  assert.equal(context.pages().length, pages, 'nothing was opened');
  await field.press('Escape');
  assert.equal(await field.inputValue(), '');

  await field.fill('http://localhost:4399/two words');
  await field.press('Enter');
  await page.waitForURL('http://localhost:4399/two%20words');
  await page.close();
});

test('theme and background persist and reach other tabs', async () => {
  const [page, other] = [await openTab(), await openTab()];
  await page.bringToFront();
  await openSettings(page, 'Appearance');
  await page.getByRole('radio', { name: 'Dark', exact: true }).check();
  await shoot(page, '03-dark-settings');
  await other.waitForSelector('html[data-scheme="dark"]', { state: 'attached' });

  await page.getByRole('radio', { name: 'Image', exact: true }).check();
  const photo = await page.evaluate(async () => {
    const canvas = new OffscreenCanvas(4200, 2600);
    const context = canvas.getContext('2d')!;
    const gradient = context.createLinearGradient(0, 0, 4200, 2600);
    gradient.addColorStop(0, '#f6d365');
    gradient.addColorStop(1, '#2b5876');
    context.fillStyle = gradient;
    context.fillRect(0, 0, 4200, 2600);
    const blob = await canvas.convertToBlob({ type: 'image/jpeg', quality: 0.8 });
    return [...new Uint8Array(await blob.arrayBuffer())];
  });
  await page
    .locator('input[type=file]')
    .setInputFiles({ name: 'a.jpg', mimeType: 'image/jpeg', buffer: Buffer.from(photo) });
  await page.waitForSelector('.background-image');
  await page.getByRole('radio', { name: 'Top left' }).check();
  await shoot(page, '04-image-settings');
  const width = await page.evaluate(async () => {
    const style = document.querySelector<HTMLElement>('.background-image')!.style.backgroundImage;
    const image = new Image();
    image.src = style.slice(5, -2);
    await image.decode();
    return image.naturalWidth;
  });
  assert.equal(width, 3840, 'large photos are scaled down');

  // Drag the overlay through many steps: the last one has to be what is saved.
  const overlay = page.getByRole('slider');
  for (let veil = 0; veil <= 60; veil += 5) await overlay.fill(String(veil));
  await waitForStored(
    page,
    'settings',
    ({ background }) => background.veil === 60 && background.position.x === 0,
  );
  await other.close();
  await page.close();

  const fresh = await openTab();
  await fresh.waitForSelector('.background-image');
  assert.equal(await fresh.locator('html').getAttribute('data-scheme'), 'dark');
  assert.match(
    (await fresh.locator('.background-image').getAttribute('style')) ?? '',
    /background-position: (0% 0%|left top)/,
  );

  await openSettings(fresh, 'Appearance');
  await fresh.getByRole('radio', { name: 'Image', exact: true }).check();
  await fresh
    .locator('input[type=file]')
    .setInputFiles({ name: 'a.png', mimeType: 'image/png', buffer: Buffer.from('not an image') });
  await fresh.getByText('could not be read as an image').waitFor();
  await fresh.getByRole('radio', { name: 'Open sky', exact: true }).check();
  await fresh.getByRole('radio', { name: 'Light', exact: true }).check();
  await fresh.waitForSelector('.open-sky');
  // Closing the tab any earlier loses the change, and the tests after this one start in the dark.
  await waitForStored(fresh, 'settings', ({ theme }) => theme === 'light');
  await fresh.close();
});

test('the open sky fades to a new theme or time of day, unless motion is reduced', async () => {
  const page = await openTab();
  const fading = () =>
    page.evaluate(() => {
      const root = document.documentElement;
      root.dataset.scheme = root.dataset.scheme === 'dark' ? 'light' : 'dark';
      root.dataset.phase = root.dataset.phase === 'night' ? 'day' : 'night';
      getComputedStyle(root).getPropertyValue('--sky-high');
      return document
        .getAnimations()
        .filter((a) => a.effect?.getComputedTiming().iterations !== Infinity)
        .map((each) => (each as CSSTransition).transitionProperty);
    });
  const changed = await fading();
  for (const property of ['--wall-top', '--wall-left', '--sky-high', '--sky-low', '--spill']) {
    assert.ok(changed.includes(property), `${property} fades: ${changed.join()}`);
  }
  await page.emulateMedia({ reducedMotion: 'reduce' });
  assert.deepEqual(
    (await fading()).filter((property) => property?.startsWith('--')),
    [],
    'no fading with reduced motion',
  );
  await page.close();
});

test('the next background image takes the place of the old one without a gap', async () => {
  const page = await openTab();
  const upload = async (color: string) => {
    const bytes = await page.evaluate(async (fill) => {
      const canvas = new OffscreenCanvas(1600, 1000);
      const context = canvas.getContext('2d')!;
      context.fillStyle = fill;
      context.fillRect(0, 0, 1600, 1000);
      const blob = await canvas.convertToBlob({ type: 'image/png' });
      return [...new Uint8Array(await blob.arrayBuffer())];
    }, color);
    // Earlier tests may have left images, so this waits for one more than there were.
    const count = await page.locator('.thumbnail').count();
    await page
      .locator('input[type=file]')
      .setInputFiles({ name: 'a.png', mimeType: 'image/png', buffer: Buffer.from(bytes) });
    await page.locator('.thumbnail').nth(count).waitFor();
  };
  await openSettings(page, 'Appearance');
  await page.getByRole('radio', { name: 'Image', exact: true }).check();
  await upload('#c03030');
  const image = page.locator('.background-image');
  await image.waitFor();
  const before = await image.getAttribute('style');

  // Until the new image can be drawn, the old one stays. Taking it away would show the color.
  await page.evaluate(() => {
    const gaps = { count: 0 };
    Object.assign(window, { gaps });
    new MutationObserver((records) => {
      for (const { removedNodes } of records) {
        for (const node of removedNodes) {
          if ((node as Element).classList?.contains('background-image')) gaps.count += 1;
        }
      }
    }).observe(document.body, { childList: true, subtree: true });
  });
  // Another image comes after the first; removing the first shows the next one.
  await upload('#3060c0');
  await page.getByRole('button', { name: /^Image 1 of / }).click();
  await page.getByRole('button', { name: 'Remove image 1' }).click();
  await page.waitForFunction(
    (old) => document.querySelector('.background-image')?.getAttribute('style') !== old,
    before,
  );
  assert.equal(
    await page.evaluate(() => (window as unknown as { gaps: { count: number } }).gaps.count),
    0,
  );

  await page.getByRole('radio', { name: 'Open sky', exact: true }).check();
  await waitForStored(page, 'settings', ({ background }) => background.kind === 'default');
  await page.close();
});

test('a plugin can draw in the open sky, and it goes with the plugin', async () => {
  const page = await openTab();
  await openSettings(page, 'Plugins');
  await addFolder(page, 'sky');
  await page.locator('.sky-weather[data-sky=rain]').waitFor({ state: 'attached' });
  await shoot(page, 'sky-rain');
  // Appearance names the plugin, and the name leads to its options.
  await page.getByRole('tab', { name: 'Appearance', exact: true }).click();
  await page.getByRole('button', { name: 'Sky', exact: true }).click();
  await page.getByRole('button', { name: 'Remove Sky' }).waitFor();
  // Closed again, for the steps below.
  await page.getByLabel('Options for Sky').click();
  await page.getByRole('switch', { name: 'Turn on Sky' }).click();
  await page.locator('.sky-weather:not([data-sky])').waitFor({ state: 'attached' });
  await page.getByLabel('Options for Sky').click();
  await page.getByRole('button', { name: 'Remove Sky' }).click();
  await page.getByRole('button', { name: 'Remove and delete its data' }).click();
  await page.close();
});

test('bundled plugins run, keep data and can be removed', async () => {
  const page = await openTab();
  await page.evaluate(async () => {
    const [root] = await chrome.bookmarks.getTree();
    for (const title of ['Mail', 'Calendar', 'Repository']) {
      await chrome.bookmarks.create({
        parentId: root!.children![0]!.id,
        title,
        url: `http://localhost:4399/${title}`,
      });
    }
  });
  await openSettings(page, 'Plugins');
  await shoot(page, '05-plugins');
  await page.getByRole('button', { name: 'Add Bookmarks' }).click();
  await page.getByText('Read your bookmarks').waitFor();
  await shoot(page, '06-review');
  await page.getByRole('button', { name: 'Cancel' }).click();
  for (const name of ['Clock', 'Bookmarks', 'Quick Notes']) await addBundled(page, name);
  await page.getByLabel('Options for Clock').click();
  await page.getByLabel('Hours').selectOption('h23');
  await shoot(page, '07-plugin-options');
  await closeSettings(page);

  const clock = page.frameLocator('iframe[data-plugin=clock]');
  await clock.getByText(/^\d\d:\d\d$/).waitFor();
  const note = page.frameLocator('iframe[data-plugin=quick-notes]').getByRole('textbox');
  await note.fill('Buy milk');
  await waitForStored(page, 'plugin-data:quick-notes', (data) => data?.note === 'Buy milk');
  await shoot(page, '08-with-plugins');

  // Named for screen readers, without a tooltip over the widget.
  const frame = page.locator('iframe[data-plugin=clock]');
  assert.equal(await frame.getAttribute('aria-label'), 'Clock');
  assert.equal(await frame.getAttribute('title'), null);

  // Headings to move around by, with a screen reader: the page, then a widget each. Not shown.
  const title = page.getByRole('heading', { level: 1 });
  assert.equal(await title.textContent(), 'New tab');
  for (const name of ['Clock', 'Bookmarks', 'Quick Notes']) {
    const heading = page.locator('[data-widget]').getByRole('heading', { level: 2, name });
    assert.equal(await heading.count(), 1, name);
    assert.ok((await heading.boundingBox())!.width <= 1, `${name} is not shown`);
  }
  assert.ok((await title.boundingBox())!.width <= 1, 'the page title is not shown');

  // The search bar stays in the exact middle.
  const bar = (await page.locator('.search').boundingBox())!;
  assert.ok(Math.abs(bar.y + bar.height / 2 - 450) < 1, JSON.stringify(bar));

  const fresh = await openTab();
  const freshNote = fresh.frameLocator('iframe[data-plugin=quick-notes]').getByRole('textbox');
  await freshNote.waitFor();
  assert.equal(await freshNote.inputValue(), 'Buy milk');
  await fresh
    .frameLocator('iframe[data-plugin=bookmarks]')
    .getByRole('link', { name: 'Mail' })
    .click();
  await fresh.waitForURL('http://localhost:4399/Mail');
  await fresh.close();

  await page.bringToFront();
  await openSettings(page, 'Plugins');
  await page.getByRole('switch', { name: 'Turn on Clock' }).click();
  await page.locator('iframe[data-plugin=clock]').waitFor({ state: 'detached' });
  await page.getByLabel('Options for Quick Notes').click();
  await page
    .getByRole('listitem')
    .filter({ hasText: 'Quick Notes' })
    .getByLabel('Position')
    .selectOption('top-right');
  await page.waitForSelector('[data-slot=top-right] iframe', { state: 'attached' });
  await page.getByRole('button', { name: 'Remove Quick Notes' }).click();
  await page.getByRole('button', { name: 'Remove and delete its data' }).click();
  await page.locator('iframe[data-plugin=quick-notes]').waitFor({ state: 'detached' });
  await waitForStored(page, 'plugin-data:quick-notes', (data) => data === undefined);
  await page.close();
});

test('the clock catches up as soon as the page is seen again', async () => {
  const page = await openTab();
  await openSettings(page, 'Plugins');
  await page.getByRole('switch', { name: 'Turn on Clock' }).check();
  await closeSettings(page);
  const frame = await page.locator('iframe[data-plugin=clock].is-visible').elementHandle();
  const clock = (await frame!.contentFrame())!;
  await clock
    .locator('.time')
    .filter({ hasText: /\d:\d\d/ })
    .waitFor();

  // A page that stays visible while the computer sleeps is not told when it wakes up, so even
  // right after a minute has turned, the clock looks again within a few seconds.
  const wait = await clock.evaluate(() => {
    const { now } = Date;
    const schedule = window.setTimeout;
    let requested = Infinity;
    Date.now = () => new Date(2030, 0, 1, 12, 0, 0, 10).getTime();
    window.setTimeout = ((handler: TimerHandler, timeout?: number) => {
      requested = timeout ?? 0;
      return schedule(handler, timeout);
    }) as typeof setTimeout;
    document.dispatchEvent(new Event('visibilitychange'));
    Date.now = now;
    window.setTimeout = schedule;
    return requested;
  });
  assert.ok(wait <= 5000, `the clock waits ${wait} ms`);

  // Seven hours later and no timer has fired since, as after a night of sleep.
  const [before, after] = await clock.evaluate((offset) => {
    for (let id = 0; id < 1000; id++) clearTimeout(id);
    window.setTimeout = (() => 0) as unknown as typeof setTimeout;
    const now = Date.now;
    globalThis.Date = class extends Date {
      constructor() {
        super(now() + offset);
      }
      static now() {
        return now() + offset;
      }
    } as unknown as DateConstructor;
    const time = () => document.querySelector('.time')!.textContent;
    const shown = time();
    document.dispatchEvent(new Event('visibilitychange'));
    return [shown, time()];
  }, 7 * 3_600_000);
  assert.notEqual(after, before);

  await openSettings(page, 'Plugins');
  await page.getByRole('switch', { name: 'Turn on Clock' }).uncheck();
  await page.locator('iframe[data-plugin=clock]').waitFor({ state: 'detached' });
  await page.close();
});

test('the calendar shows this month and today in either calendar', async () => {
  const page = await openTab();
  await openSettings(page, 'Plugins');
  await addBundled(page, 'Calendar');
  await closeSettings(page);
  const frame = await page.locator('iframe[data-plugin=calendar].is-visible').elementHandle();
  const calendar = (await frame!.contentFrame())!;
  const heading = calendar.getByRole('heading');
  await calendar.getByRole('table').waitFor();
  // What the plugin should show, worked out with Intl in its own frame.
  const expect = (system: string) =>
    calendar.evaluate((name) => {
      const lang = document.documentElement.lang;
      const options = { calendar: name, month: 'long', year: 'numeric' } as const;
      return {
        title: new Date().toLocaleDateString(lang, options),
        day: new Date().toLocaleDateString(lang, { calendar: name, day: 'numeric' }),
      };
    }, system);
  const today = () => calendar.locator('td[aria-current=date]').textContent();

  const gregorian = await expect('gregory');
  assert.equal(await heading.textContent(), gregorian.title);
  assert.equal(await calendar.locator('td').count(), 42, 'six whole weeks');
  assert.equal(await today(), gregorian.day);
  assert.ok(await calendar.locator('td[aria-current=date]').getAttribute('title'));
  // The other calendar: the months this one spans, and today, without hovering.
  const other = await calendar.evaluate(() => {
    const lang = document.documentElement.lang;
    const now = new Date();
    const range = { calendar: 'persian', month: 'long', year: 'numeric' } as const;
    return {
      months: new Intl.DateTimeFormat(lang, range).formatRange(
        new Date(now.getFullYear(), now.getMonth(), 1, 12),
        new Date(now.getFullYear(), now.getMonth() + 1, 0, 12),
      ),
      today: new Date().toLocaleDateString(lang, { calendar: 'persian', dateStyle: 'long' }),
    };
  });
  assert.equal(await calendar.locator('hgroup p').textContent(), other.months);
  assert.equal(await calendar.locator('footer').textContent(), `Today: ${other.today}`);
  // The weekend of the region: Saturday and Sunday in English.
  const weekend = calendar.locator('th.weekend');
  const days = await weekend.evaluateAll((cells) => cells.map((cell) => cell.ariaLabel));
  assert.deepEqual(days.sort(), ['Saturday', 'Sunday']);
  assert.equal(await calendar.locator('td.weekend').count(), 12, 'two days in each of six weeks');
  await calendar.getByRole('button', { name: 'Next month' }).click();
  assert.notEqual(await heading.textContent(), gregorian.title);
  assert.equal(await calendar.locator('td[aria-current=date]').count(), 0);
  await calendar.getByRole('button', { name: 'Today' }).click();
  assert.equal(await heading.textContent(), gregorian.title);

  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  // The panel opens over the calendar. Chrome can pass a click on a panel that is still sliding in
  // to the calendar under it.
  await page.locator('dialog.panel').evaluate(async (panel) => {
    await Promise.all(panel.getAnimations().map(({ finished }) => finished));
  });
  await page.getByRole('tab', { name: 'Plugins', exact: true }).click();
  await page.getByLabel('Options for Calendar').click();
  await page.getByLabel('Calendar system').selectOption('persian');
  const persian = await expect('persian');
  await calendar.getByRole('heading', { name: persian.title }).waitFor();
  assert.equal(await today(), persian.day);
  assert.match((await calendar.locator('hgroup p').textContent())!, /20\d\d/);

  await page.getByRole('button', { name: 'Remove Calendar' }).click();
  await page.getByRole('button', { name: 'Remove and delete its data' }).click();
  await page.locator('iframe[data-plugin=calendar]').waitFor({ state: 'detached' });
  await page.close();
});

test('a hostile plugin stays inside its sandbox', async () => {
  const page = await openTab();
  await openSettings(page, 'Plugins');
  serverHits.length = 0;
  await addFolder(page, 'hostile');
  await page.locator('.plugin .error').getByText('tried to leave its frame').waitFor();
  // Its widget had appeared, so its place on the page says what happened too.
  await page.locator('[data-failed-plugin=hostile]').waitFor({ state: 'attached' });
  const { outcome } = (await stored(page, 'plugin-data:hostile')) as {
    outcome: Record<string, string>;
  };
  assert.equal(Object.keys(outcome).length, 11);
  assert.deepEqual(new Set(Object.values(outcome)), new Set(['blocked']), JSON.stringify(outcome));
  assert.deepEqual(serverHits, []);
  assert.match(page.url(), /newtab/);
  await page.close();
});

test('a number setting shows what is saved, also when typed out of range', async () => {
  const page = await openTab();
  await openSettings(page, 'Plugins');
  await page.getByLabel('Options for Bookmarks').click();
  const limit = page.getByLabel('Show at most');
  // Out of range becomes the nearest allowed number, and an empty field keeps the last one.
  const steps = [
    ['50', 30],
    ['', 30],
    ['0', 1],
    ['8', 8],
  ] as const;
  for (const [typed, saved] of steps) {
    await limit.fill(typed);
    await limit.press('Tab');
    assert.equal(await limit.inputValue(), String(saved), `typed ${JSON.stringify(typed)}`);
    await waitForStored(page, 'plugin-config:bookmarks', (config) => config?.limit === saved);
  }

  // The buttons beside it step by one, and stop at the limits without losing the focus.
  const field = page.locator('.field', { has: limit });
  const more = field.getByRole('button', { name: 'More' });
  const less = field.getByRole('button', { name: 'Less' });
  await more.click();
  assert.equal(await limit.inputValue(), '9');
  await less.click();
  await less.click();
  assert.equal(await limit.inputValue(), '7');
  await waitForStored(page, 'plugin-config:bookmarks', (config) => config?.limit === 7);
  await limit.fill('29');
  await limit.press('Tab');
  await more.click();
  assert.equal(await limit.inputValue(), '30');
  assert.equal(await more.getAttribute('aria-disabled'), 'true');
  assert.equal(await less.getAttribute('aria-disabled'), null);
  await more.press('Enter');
  assert.equal(await limit.inputValue(), '30');
  assert.ok(await more.evaluate((button) => button === document.activeElement));

  // Held, a button repeats until it is let go.
  await less.hover();
  await page.mouse.down();
  await page.waitForTimeout(1000);
  await page.mouse.up();
  const held = Number(await limit.inputValue());
  assert.ok(held <= 26, `held down to ${held}`);
  await page.waitForTimeout(300);
  assert.equal(await limit.inputValue(), String(held), 'it stops when let go');
  await waitForStored(page, 'plugin-config:bookmarks', (config) => config?.limit === held);

  await limit.fill('8');
  await limit.press('Tab');
  await waitForStored(page, 'plugin-config:bookmarks', (config) => config?.limit === 8);
  await page.close();
});

test('bookmarks can be shown as tiles', async () => {
  const page = await openTab();
  await openSettings(page, 'Plugins');
  await page.getByLabel('Options for Bookmarks').click();
  await page.getByLabel('Show as').selectOption('tiles');
  await closeSettings(page);
  const bookmarks = page.frameLocator('iframe[data-plugin=bookmarks]');
  // Still links named after the page. The letter on the tile is left out for screen readers.
  const mail = bookmarks.getByRole('link', { name: 'Mail', exact: true });
  await mail.locator('.mark').waitFor();
  assert.equal(await mail.locator('.mark').textContent(), 'M');
  assert.equal(await mail.locator('.mark').getAttribute('aria-hidden'), 'true');
  await mail.click();
  await page.waitForURL('http://localhost:4399/Mail');
  await page.close();

  const fresh = await openTab();
  await openSettings(fresh, 'Plugins');
  await fresh.getByLabel('Options for Bookmarks').click();
  await fresh.getByLabel('Show as').selectOption('links');
  await waitForStored(fresh, 'plugin-config:bookmarks', (config) => config?.style === 'links');
  await fresh.close();
});

test('a development plugin reloads with every tab and cannot widen its own access', async () => {
  const manifest = { id: 'dev', name: 'Dev', version: '0.0.1', apiVersion: 1, entry: 'main.js' };
  const widget = (text: string) =>
    `export default { activate: (a) => { a.ui.registerWidget().textContent = '${text}'; } }`;
  developed['/dev/plugin.json'] = JSON.stringify(manifest);
  developed['/dev/main.js'] = widget('first');

  const page = await openTab();
  await openSettings(page, 'Plugins');
  await page.getByText('Load a plugin you are developing').click();
  await page.getByLabel('Plugin address').fill('http://localhost:4399/dev');
  await page.getByRole('button', { name: 'Load' }).click();
  await page.getByRole('button', { name: 'Add plugin' }).click();
  await page.frameLocator('iframe[data-plugin=dev]').getByText('first').waitFor();
  await page.close();

  developed['/dev/main.js'] = widget('second');
  const changed = await openTab();
  await changed.frameLocator('iframe[data-plugin=dev]').getByText('second').waitFor();
  // Storage returns sorted keys; comparing carelessly would rewrite the list forever.
  const writes = await changed.evaluate(async () => {
    let count = 0;
    chrome.storage.onChanged.addListener(() => (count += 1));
    await new Promise((done) => setTimeout(done, 800));
    return count;
  });
  assert.equal(writes, 0);
  await changed.close();

  developed['/dev/plugin.json'] = JSON.stringify({ ...manifest, permissions: ['bookmarks'] });
  const wider = await openTab();
  await openSettings(wider, 'Plugins');
  await wider.getByText('This plugin asks for access you have not allowed yet.').waitFor();
  assert.equal(await wider.locator('iframe[data-plugin=dev]').count(), 0);
  await wider.getByRole('button', { name: 'Review' }).click();
  await wider.getByText('Read your bookmarks').waitFor();
  await wider.getByRole('button', { name: 'Replace plugin' }).click();
  await wider.frameLocator('iframe[data-plugin=dev]').getByText('second').waitFor();
  await wider.close();
});

test("a plugin's options show which sites it contacted", async () => {
  developed['/fetcher/plugin.json'] = JSON.stringify({
    id: 'fetcher',
    name: 'Fetcher',
    version: '1.0.0',
    apiVersion: 1,
    entry: 'main.js',
    permissions: ['network'],
    hosts: [`http://localhost:${PORT}`],
  });
  developed['/fetcher/main.js'] = `export default { async activate(atria) {
    const widget = atria.ui.registerWidget();
    await atria.network.fetch('http://localhost:${PORT}/today?city=Shiraz');
    await atria.network.fetch('https://other.test/').catch(() => {});
    widget.textContent = 'fetched';
  } }`;
  const page = await openTab();
  await openSettings(page, 'Plugins');
  await page.getByText('Load a plugin you are developing').click();
  await page.getByLabel('Plugin address').fill(`http://localhost:${PORT}/fetcher`);
  await page.getByRole('button', { name: 'Load' }).click();
  await page.getByRole('button', { name: 'Add plugin' }).click();
  await page.frameLocator('iframe[data-plugin=fetcher]').getByText('fetched').waitFor();
  assert.ok(serverHits.includes('/today?city=Shiraz'));

  await page.getByLabel('Options for Fetcher').click();
  const sites = page.getByRole('region', { name: 'Sites contacted in the last 7 days' });
  await sites.getByText(`localhost:${PORT}`).waitFor();
  await sites.getByText(/^Requests: 1\. Last: /).waitFor();
  await sites.getByText('other.test').waitFor();
  await sites.getByText(/^Not allowed: 1\. Last: /).waitFor();
  assert.doesNotMatch(JSON.stringify(await stored(page, 'plugin-network:fetcher')), /Shiraz/);
  await shoot(page, 'sites-contacted');

  await page.getByRole('button', { name: 'Remove Fetcher' }).click();
  await page.getByRole('button', { name: 'Remove and delete its data' }).click();
  await waitForStored(page, 'plugin-network:fetcher', (value) => value === undefined);
  await page.close();
});

test('a new tab reads each plugin once and repaints plugins only for a new look', async () => {
  const page = await context.newPage();
  page.on('pageerror', (error) => pageErrors.push(String(error)));
  const reads: string[] = [];
  page.on('request', (request) => {
    const { pathname } = new URL(request.url());
    if (pathname.endsWith('/plugin.json')) reads.push(pathname);
  });
  // Counts the messages that tell a plugin about a new look.
  await page.addInitScript(() => {
    const post = MessagePort.prototype.postMessage;
    const counter = { themes: 0 };
    Object.assign(window, { counter });
    MessagePort.prototype.postMessage = function (this: MessagePort, ...args: unknown[]) {
      if ((args[0] as { name?: unknown } | null)?.name === 'theme') counter.themes += 1;
      return Reflect.apply(post, this, args);
    };
  });
  const themes = () =>
    page.evaluate(() => (window as unknown as { counter: { themes: number } }).counter.themes);

  await page.goto('chrome://newtab/');
  await page.frameLocator('iframe[data-plugin=dev]').getByText('second').waitFor();
  await page.frameLocator('iframe[data-plugin=bookmarks]').getByRole('link').first().waitFor();
  await page.waitForTimeout(500);
  assert.ok(reads.includes('/plugins/bookmarks/plugin.json') && reads.includes('/dev/plugin.json'));
  assert.deepEqual(reads, [...new Set(reads)], 'each plugin is read once');

  // A setting that does not change the look sends nothing to the plugins.
  const before = await themes();
  await openSettings(page, 'Search');
  const newTab = page.getByRole('switch', { name: 'Open in a new tab' });
  await newTab.click();
  await newTab.click();
  await page.waitForTimeout(300);
  assert.equal(await themes(), before);
  await closeSettings(page);

  // A new look reaches every running plugin once.
  await page.locator('iframe[data-plugin=hostile]').waitFor({ state: 'detached' });
  const running = await page.locator('iframe.plugin-frame').count();
  assert.ok(running >= 2);
  await openSettings(page, 'Appearance');
  await page.getByRole('radio', { name: 'Dark', exact: true }).check();
  await page.waitForSelector('html[data-scheme="dark"]', { state: 'attached' });
  assert.equal(await themes(), before + running);
  await page.getByRole('radio', { name: 'Light', exact: true }).check();
  // Closing the tab any earlier would lose the change, as in the theme test above.
  await waitForStored(page, 'settings', ({ theme, search }) => theme === 'light' && !search.newTab);
  await page.close();
});

test('a broken plugin is reported and harms nothing else', async () => {
  const page = await openTab();
  await openSettings(page, 'Plugins');
  await addFolder(page, 'broken');
  await page.getByText('Broken stopped: Broken on purpose').waitFor();
  await shoot(page, '09-broken');
  await closeSettings(page);
  await page.frameLocator('iframe[data-plugin=bookmarks]').getByRole('link').first().waitFor();
  await page.close();
});

test('a plugin that never starts is stopped, and its place says so', async () => {
  const page = await openTab();
  await openSettings(page, 'Plugins');
  await addFolder(page, 'never-ready');
  await closeSettings(page);
  const notice = page.locator('[data-failed-plugin="never-ready"]');
  // Five seconds to start, and some time to notice.
  await notice.waitFor({ timeout: 10_000 });
  assert.equal(await notice.getAttribute('role'), 'status');
  await notice.getByText('Never Ready stopped').waitFor();
  await notice.getByText('The plugin did not start in time.').waitFor();
  assert.equal(await page.locator('iframe[data-plugin=never-ready]').count(), 0);
  await shoot(page, 'never-ready');

  // Everything else still works.
  await page.frameLocator('iframe[data-plugin=bookmarks]').getByRole('link').first().waitFor();
  await page.keyboard.type('still here');
  assert.equal(await page.locator('.search-input').inputValue(), 'still here');
  await page.locator('.search-input').fill('');

  await openSettings(page, 'Plugins');
  await page.getByText('Never Ready stopped: The plugin did not start in time.').waitFor();
  await page.getByLabel('Options for Never Ready').click();
  await page.getByRole('button', { name: 'Remove Never Ready' }).click();
  await page.getByRole('button', { name: 'Remove and delete its data' }).click();
  await notice.waitFor({ state: 'detached' });
  await page.close();
});

test('Try again restarts only the widget that failed', async () => {
  const page = await openTab();
  await openSettings(page, 'Plugins');
  await addFolder(page, 'fails-once');
  await closeSettings(page);
  const notice = page.locator('[data-failed-plugin="fails-once"]');
  await notice.getByText('Failed on its first start').waitFor();
  // A failure message is text, whatever it contains.
  assert.equal(await notice.locator('p').evaluate((node) => node.children.length), 0);

  const bookmarks = page.locator('iframe[data-plugin=bookmarks]');
  const before = await bookmarks.elementHandle();
  await notice.getByRole('button', { name: 'Try again' }).click();
  await page
    .frameLocator('iframe[data-plugin="fails-once"]')
    .getByText('Started on try 2')
    .waitFor();
  await notice.waitFor({ state: 'detached' });
  // The other widgets were not restarted.
  assert.ok(await before!.evaluate((frame, now) => frame === now, await bookmarks.elementHandle()));

  await openSettings(page, 'Plugins');
  await page.getByLabel('Options for Fails Once').click();
  await page.getByRole('button', { name: 'Remove Fails Once' }).click();
  await page.getByRole('button', { name: 'Remove and delete its data' }).click();
  await page.close();
});

test('settings sections are tabs that keep their place and follow the arrow keys', async () => {
  const page = await openTab();
  await openSettings(page, 'Appearance');
  await page
    .locator('dialog.panel')
    .evaluate((panel) => Promise.all(panel.getAnimations().map(({ finished }) => finished)));
  const places = () =>
    page
      .getByRole('tab')
      .evaluateAll((tabs) => tabs.map((tab) => tab.getBoundingClientRect().left));
  const before = await places();

  await page.getByRole('tab', { name: 'Appearance', selected: true }).focus();
  const steps = [
    ['ArrowRight', 'Search'],
    ['End', 'Backup'],
    ['ArrowRight', 'Appearance'],
    ['ArrowLeft', 'Backup'],
    ['Home', 'Appearance'],
    ['ArrowRight', 'Search'],
    ['ArrowRight', 'Plugins'],
  ] as const;
  for (const [key, name] of steps) {
    await page.keyboard.press(key);
    await page.getByRole('tab', { name, exact: true, selected: true }).waitFor();
    assert.equal(await page.evaluate(() => document.activeElement?.textContent), name, key);
    assert.deepEqual(await places(), before, `no tab moves when ${name} is selected`);
  }
  await page.getByRole('tabpanel', { name: 'Plugins' }).getByText('Comes with Atria').waitFor();

  // With a modifier held, the arrows are left to the browser, such as Alt+Left for Back. A real
  // Alt+Left would leave the page, so the keys are sent to the tab directly.
  for (const modifier of ['altKey', 'ctrlKey', 'metaKey', 'shiftKey'] as const) {
    const prevented = await page.getByRole('tab', { selected: true }).evaluate((tab, key) => {
      const event = new KeyboardEvent('keydown', {
        key: 'ArrowLeft',
        [key]: true,
        bubbles: true,
        cancelable: true,
      });
      tab.dispatchEvent(event);
      return event.defaultPrevented;
    }, modifier);
    assert.equal(prevented, false, modifier);
    await page.getByRole('tab', { name: 'Plugins', exact: true, selected: true }).waitFor();
  }
  await closeSettings(page);
  await page.close();
});

test('small windows use one column', async () => {
  const page = await openTab();
  await page.setViewportSize({ width: 390, height: 780 });
  await shoot(page, '10-small');
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  assert.equal(overflow, 0);
  await page.close();
});

test('settings close for a click beside the panel and for nothing else', async () => {
  const page = await openTab();
  const panel = page.locator('dialog.panel');
  await openSettings(page, 'Search');
  // A short section leaves the end of the panel empty, but that is still the panel.
  const box = (await panel.boundingBox())!;
  await page.mouse.click(box.x + box.width / 2, box.y + box.height - 20);
  assert.ok(await panel.isVisible(), 'a click on the empty end of the panel');
  await closeSettings(page);

  // Selecting text in a field often ends beside the panel.
  await openSettings(page, 'Plugins');
  await page.getByText('Load a plugin you are developing').click();
  const field = page.getByLabel('Plugin address');
  await field.fill('http://localhost:4399/selected');
  const { x, y, width, height } = (await field.boundingBox())!;
  await page.mouse.move(x + width - 4, y + height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x - 120, y + height / 2, { steps: 6 });
  await page.mouse.up();
  assert.ok(await panel.isVisible(), 'a selection that ends beside the panel');

  await page.mouse.click(box.x / 2, box.height / 2);
  await panel.waitFor({ state: 'detached' });
  await page.close();
});

test('widgets are reordered by dragging and with the keyboard', async () => {
  const page = await openTab();
  await page.evaluate(() => chrome.storage.local.clear());
  await openSettings(page, 'Plugins');
  for (const name of ['Clock', 'Bookmarks', 'Quick Notes']) await addBundled(page, name);
  const names = () => page.locator('.plugin-list').first().locator('strong').allInnerTexts();
  const handle = (name: string) => page.getByRole('button', { name: `Move ${name}`, exact: true });
  const top = async (id: string) =>
    (await page.locator(`iframe[data-plugin=${id}].is-visible`).boundingBox())!.y;
  await page.getByLabel('Options for Quick Notes').click();
  const notes = page.getByRole('listitem').filter({ hasText: 'Quick Notes' });
  await notes.getByLabel('Position').selectOption('above-search');
  await page.getByLabel('Options for Quick Notes').click();
  await page.locator('[data-slot=above-search] [data-plugin=quick-notes].is-visible').waitFor();
  assert.ok((await top('clock')) < (await top('quick-notes')));
  // A reloaded frame would lose this.
  await page.evaluate(() => {
    for (const frame of document.querySelectorAll('iframe')) {
      frame.addEventListener('load', () => (document.body.dataset.reloaded = ''));
    }
  });

  // Open options make the items differ in height.
  await page.getByLabel('Options for Bookmarks').click();
  const from = (await handle('Quick Notes').boundingBox())!;
  const to = (await handle('Clock').boundingBox())!;
  await page.mouse.move(from.x + 10, from.y + 20);
  await page.mouse.down();
  await page.mouse.move(to.x + 10, to.y + 60, { steps: 8 });
  await page.mouse.move(to.x + 10, to.y + 5, { steps: 8 });
  await page.waitForTimeout(200);
  await shoot(page, '12-dragging');
  assert.deepEqual(await names(), ['Clock', 'Bookmarks', 'Quick Notes'], 'saved only when dropped');
  await page.mouse.up();
  await waitForStored(
    page,
    'plugins',
    (plugins: { id: string }[]) =>
      plugins.map(({ id }) => id).join() === 'quick-notes,clock,bookmarks',
  );
  assert.deepEqual(await names(), ['Quick Notes', 'Clock', 'Bookmarks']);
  await page.waitForFunction(
    () => document.querySelector<HTMLElement>('[data-widget=clock]')!.style.order === '1',
  );
  assert.ok((await top('quick-notes')) < (await top('clock')));

  await handle('Quick Notes').focus();
  for (let press = 0; press < 3; press++) await page.keyboard.press('ArrowDown');
  await page.getByText('Quick Notes is now 3 of 3.').waitFor();
  assert.deepEqual(await names(), ['Clock', 'Bookmarks', 'Quick Notes']);
  await page.keyboard.press('ArrowUp');
  await page.getByText('Quick Notes is now 2 of 3.').waitFor();
  // With a modifier held, the arrows are left to the browser.
  for (const modifier of ['altKey', 'ctrlKey', 'metaKey', 'shiftKey'] as const) {
    const prevented = await handle('Quick Notes').evaluate((button, key) => {
      const event = new KeyboardEvent('keydown', {
        key: 'ArrowUp',
        [key]: true,
        bubbles: true,
        cancelable: true,
      });
      button.dispatchEvent(event);
      return event.defaultPrevented;
    }, modifier);
    assert.equal(prevented, false, modifier);
  }
  await page.waitForTimeout(300);
  assert.deepEqual(await names(), ['Clock', 'Quick Notes', 'Bookmarks']);
  assert.equal(await page.evaluate(() => document.body.dataset.reloaded), undefined);
  await shoot(page, '13-reordered');
  await page.close();

  const fresh = await openTab();
  await openSettings(fresh, 'Plugins');
  await fresh.getByRole('switch', { name: 'Turn on Clock' }).waitFor();
  assert.deepEqual(await fresh.locator('.plugin-list').first().locator('strong').allInnerTexts(), [
    'Clock',
    'Quick Notes',
    'Bookmarks',
  ]);
  await fresh.close();
});

test('widgets can be put anywhere and stay clear of the search bar', async () => {
  const page = await openTab();
  await page.evaluate(() => chrome.storage.local.clear());
  await openSettings(page, 'Plugins');
  assert.equal(await page.getByRole('button', { name: 'Arrange widgets' }).count(), 0);
  for (const name of ['Clock', 'Quick Notes']) await addBundled(page, name);
  await page.getByRole('button', { name: 'Arrange widgets' }).click();
  await page.locator('dialog.panel').waitFor({ state: 'detached' });

  const frame = (id: string) =>
    page.locator(`[data-slot=free] iframe[data-plugin=${id}].is-visible`);
  const handle = (name: string) => page.getByRole('button', { name: `Move ${name}`, exact: true });
  const rect = async (locator: ReturnType<Page['locator']>) => (await locator.boundingBox())!;
  const near = (a: number, b: number, what: string) =>
    assert.ok(Math.abs(a - b) < 2, `${what}: ${a} instead of ${b}`);
  const drag = async (name: string, left: number, top: number) => {
    const from = await rect(handle(name));
    await page.mouse.move(from.x + 20, from.y + 20);
    await page.mouse.down();
    await page.mouse.move(left + 60, top + 60, { steps: 6 });
    await page.mouse.move(left + 20, top + 20, { steps: 4 });
  };

  await handle('Quick Notes').waitFor();
  await page.frameLocator('iframe[data-plugin=quick-notes]').getByRole('textbox').waitFor();
  await drag('Quick Notes', 1000, 120);
  await shoot(page, '18-arranging');
  // A widget can grow at any time, also while it is being dragged.
  const tall = { minHeight: '200px' };
  await page
    .frameLocator('iframe[data-plugin=quick-notes]')
    .getByRole('textbox')
    .evaluate((field, style) => Object.assign(field.style, style), tall);
  await page.waitForFunction(
    () => document.querySelector<HTMLElement>('[data-plugin=quick-notes]')!.offsetHeight > 200,
  );
  await page.mouse.up();
  await waitForStored(page, 'plugins', (plugins) => plugins[1]?.position);
  const { position } = ((await stored(page, 'plugins')) as { position: { y: number } }[])[1]!;
  near(position.y * (900 - 206), 120, 'saved with the height it has now');
  await frame('quick-notes').waitFor();
  await page.waitForFunction(
    () => document.querySelector<HTMLElement>('[data-slot=free] iframe')!.offsetHeight > 50,
  );
  await page.waitForTimeout(100);
  const notes = await rect(frame('quick-notes'));
  near(notes.x, 1000, 'left');
  near(notes.y, 120, 'top');

  // Dropped on the search bar, so it goes to the nearer side of it.
  await drag('Quick Notes', 600, 430);
  await page.mouse.up();
  const bar = await rect(page.locator('.search'));
  near((await rect(handle('Quick Notes'))).y, bar.y + bar.height + 16, 'below the search bar');

  // The arrow keys move it too, and past the search bar.
  await handle('Quick Notes').focus();
  await page.keyboard.press('ArrowUp');
  await page.waitForFunction(
    (top) =>
      document.querySelector('[data-plugin=quick-notes]')!.getBoundingClientRect().bottom < top,
    bar.y,
  );
  await page.keyboard.press('Shift+ArrowLeft');
  await page.keyboard.press('ArrowLeft');
  await waitForStored(page, 'plugins', (plugins) => plugins[1]?.position?.x < 0.5);
  await page.waitForTimeout(300);
  const placed = await rect(frame('quick-notes'));
  near(placed.x, 600 - 72, 'after the arrow keys');
  assert.equal(await page.evaluate(() => document.activeElement?.ariaLabel), 'Move Quick Notes');
  await page.getByRole('button', { name: 'Done' }).click();
  await page.locator('dialog.arrange').waitFor({ state: 'detached' });
  assert.deepEqual(await rect(frame('quick-notes')), placed, 'nothing jumps at the end');
  // The widget can be used where it is now.
  const note = page.frameLocator('iframe[data-plugin=quick-notes]').getByRole('textbox');
  await note.click();
  await note.fill('Moved');
  await shoot(page, '19-arranged');

  // A window of another size keeps it inside and off the search bar.
  for (const [width, height] of [
    [1000, 560],
    [800, 1000],
    [1900, 1000],
  ] as const) {
    await page.setViewportSize({ width, height });
    await page.waitForTimeout(150);
    const [widget, search] = [
      await rect(frame('quick-notes')),
      await rect(page.locator('.search')),
    ];
    assert.ok(widget.x >= 0 && widget.x + widget.width <= width, `${width}: inside`);
    assert.ok(widget.y >= 0 && widget.y + widget.height <= height, `${height}: inside`);
    assert.ok(
      widget.y + widget.height <= search.y ||
        widget.y >= search.y + search.height ||
        widget.x + widget.width <= search.x ||
        widget.x >= search.x + search.width,
      `${width}x${height}: off the search bar`,
    );
  }
  // Small windows put it in their one column.
  await page.setViewportSize({ width: 390, height: 780 });
  await page.waitForTimeout(150);
  const column = await rect(frame('quick-notes'));
  near(column.x + column.width / 2, 195, 'centered in the column');
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.close();

  const fresh = await openTab();
  const again = fresh.locator('[data-slot=free] iframe[data-plugin=quick-notes].is-visible');
  await again.waitFor();
  await fresh.waitForTimeout(200);
  near((await rect(again)).x, placed.x, 'in a new tab');
  // One of the fixed places takes it back.
  await openSettings(fresh, 'Plugins');
  await fresh.getByLabel('Options for Quick Notes').click();
  const select = fresh
    .getByRole('listitem')
    .filter({ hasText: 'Quick Notes' })
    .getByLabel('Position');
  assert.equal(await select.inputValue(), 'free');
  await select.selectOption('top-left');
  await fresh.locator('[data-slot=top-left] iframe[data-plugin=quick-notes]').waitFor();
  await fresh.evaluate(() => chrome.storage.local.clear());
  await fresh.close();
});

test('a dragged widget lines up with the middle of the page, unless Ctrl is held', async () => {
  const page = await openTab();
  await page.evaluate(() => chrome.storage.local.clear());
  await openSettings(page, 'Plugins');
  await addBundled(page, 'Quick Notes');
  await page.getByRole('button', { name: 'Arrange widgets' }).click();
  const handle = page.getByRole('button', { name: 'Move Quick Notes', exact: true });
  await handle.waitFor();
  await page.frameLocator('iframe[data-plugin=quick-notes]').getByRole('textbox').waitFor();
  const near = (a: number, b: number, what: string) =>
    assert.ok(Math.abs(a - b) < 1, `${what}: ${a} instead of ${b}`);

  // Dropped 4 pixels to the right of the middle of the page, which is at 720.
  const from = (await handle.boundingBox())!;
  const left = 720 - from.width / 2 + 4;
  await page.mouse.move(from.x + 20, from.y + 20);
  await page.mouse.down();
  await page.mouse.move(left + 20, 140, { steps: 8 });
  const guide = page.locator('.arrange-guide-x');
  await guide.waitFor();
  assert.equal(await guide.evaluate((line) => line.style.left), '720px');
  const snapped = (await handle.boundingBox())!;
  near(snapped.x + snapped.width / 2, 720, 'centered');

  await page.keyboard.down('Control');
  await page.mouse.move(left + 21, 140, { steps: 2 });
  await guide.waitFor({ state: 'detached' });
  near((await handle.boundingBox())!.x, left + 1, 'placed freely');
  await page.mouse.up();
  await page.keyboard.up('Control');
  await page.getByRole('button', { name: 'Done' }).click();
  await page.locator('dialog.arrange').waitFor({ state: 'detached' });
  await page.evaluate(() => chrome.storage.local.clear());
  await page.close();
});

test('the language can be changed and turns the interface around', async () => {
  const page = await openTab();
  await page.evaluate(() => chrome.storage.local.clear());
  assert.equal(await page.locator('html').getAttribute('lang'), 'en');
  assert.match(
    await page.evaluate(() => chrome.runtime.getManifest().description!),
    /^A minimal, extensible/,
  );
  await openSettings(page, 'Plugins');
  for (const name of ['Clock', 'Bookmarks', 'Quick Notes']) await addBundled(page, name);
  const place = async (selector: string) => {
    const { x, y, width } = (await page.locator(selector).boundingBox())!;
    return [x, y, width].map(Math.round);
  };
  const PLACES = ['.search', '.settings-button', 'iframe[data-plugin=quick-notes].is-visible'];
  // Widgets tell the page their height after they appear, and the corners are laid out by height,
  // so the places are read once they stop moving.
  const settled = async () => {
    let last = JSON.stringify(await Promise.all(PLACES.map(place)));
    for (let i = 0; i < 50; i++) {
      await page.waitForTimeout(100);
      const now = JSON.stringify(await Promise.all(PLACES.map(place)));
      if (now === last) return JSON.parse(now) as number[][];
      last = now;
    }
    throw new Error(`the page kept moving: ${last}`);
  };
  await page.locator(PLACES[2]!).waitFor();
  // Quick Notes shows its frame before it has read the note and added the text box, so the frame is
  // a few pixels tall at first.
  await page.frameLocator('iframe[data-plugin=quick-notes]').locator('textarea').waitFor();
  const before = await settled();

  await page.getByRole('tab', { name: 'Appearance', exact: true }).click();
  await page.getByLabel('Language').selectOption({ label: 'فارسی' });
  await page.getByRole('heading', { name: 'پس‌زمینه' }).waitFor();
  assert.equal(await page.locator('html').getAttribute('dir'), 'rtl');
  assert.equal(await page.title(), 'برگهٔ جدید');
  const clock = page.frameLocator('iframe[data-plugin=clock]');
  await clock.getByText(/[۰-۹]:[۰-۹]{2}/).waitFor();
  await page.frameLocator('iframe[data-plugin=quick-notes]').getByPlaceholder('یادداشتی').waitFor();
  assert.deepEqual(await settled(), before, 'the page keeps its layout');

  const open = (name: string) => page.getByRole('tab', { name, exact: true }).click();
  await shoot(page, '14-fa-appearance');
  await open('افزونه‌ها');
  await page.getByLabel('گزینه‌ها برای ساعت').click();
  await page.getByLabel('نمایش ساعت').selectOption({ label: '۲۴ ساعته' });
  await shoot(page, '15-fa-plugins');
  // Nothing may stick out of the panel, whatever the direction.
  const overflow = await page
    .locator('.panel')
    .evaluate((panel) => panel.scrollWidth - panel.clientWidth);
  assert.equal(overflow, 0);
  await open('پشتیبان');
  await shoot(page, '16-fa-backup');
  await closeSettings(page);
  await shoot(page, '17-fa-page');
  await page.close();

  // Right from the first text, which is drawn before the settings are read.
  const fresh = await openTab();
  assert.equal(await fresh.locator('html').getAttribute('lang'), 'fa');
  await fresh.getByPlaceholder('جستجو کنید').waitFor();
  await fresh.evaluate(() => chrome.storage.local.clear());
  await fresh.evaluate(() => localStorage.clear());
  await fresh.close();
});

test('a backup brings everything back', async () => {
  const page = await openTab();
  await page.evaluate(() => chrome.storage.local.clear());
  await openSettings(page, 'Appearance');
  await page.getByRole('radio', { name: 'Dark', exact: true }).check();
  await page.getByRole('radio', { name: 'Image', exact: true }).check();
  await page.locator('input[type=file]').setInputFiles('docs/screenshot.png');
  await page.waitForSelector('.background-image');
  await page.getByRole('tab', { name: 'Plugins', exact: true }).click();
  for (const name of ['Bookmarks', 'Quick Notes']) await addBundled(page, name);
  await addFolder(page, 'saver');
  await page.getByRole('switch', { name: 'Turn on Saver' }).waitFor();
  await closeSettings(page);
  const note = page.frameLocator('iframe[data-plugin=quick-notes]').getByRole('textbox');
  await note.fill('Keep me');
  await waitForStored(page, 'plugin-data:quick-notes', (data) => data?.note === 'Keep me');

  await openSettings(page, 'Backup');
  const downloading = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download backup' }).click();
  const download = await downloading;
  assert.match(download.suggestedFilename(), /^atria-backup-\d{4}-\d\d-\d\d\.json$/);
  const file = join(profile, 'backup.json');
  await download.saveAs(file);

  // Change everything the backup covers. The note is still unsaved when the restore begins.
  await page.getByRole('tab', { name: 'Appearance', exact: true }).click();
  await page.getByRole('radio', { name: 'Light', exact: true }).check();
  await page.getByRole('radio', { name: 'Open sky', exact: true }).check();
  await page.getByRole('tab', { name: 'Plugins', exact: true }).click();
  await page.getByLabel('Options for Saver').click();
  await page.getByRole('button', { name: 'Remove Saver' }).click();
  await page.getByRole('button', { name: 'Remove and delete its data' }).click();
  await addBundled(page, 'Clock');

  await page.getByRole('tab', { name: 'Backup', exact: true }).click();
  const picker = page.locator('input[type=file]');
  await picker.setInputFiles({
    name: 'other.json',
    mimeType: 'application/json',
    buffer: Buffer.from('{}'),
  });
  await page.getByText('This file is not an Atria backup.').waitFor();
  await shoot(page, '09-backup');
  await picker.setInputFiles(file);
  await page.getByText('Atria has not checked Saver.').waitFor();
  await shoot(page, '10-restore');
  await note.evaluate((field: HTMLTextAreaElement) => {
    field.value = 'Too late';
    field.dispatchEvent(new Event('input'));
  });
  await page.getByRole('button', { name: 'Replace everything' }).click();
  await page.getByText('Your backup is restored.').waitFor();
  await page.getByText('allow what Bookmarks asked for').waitFor();
  await shoot(page, '11-restored');

  assert.equal(await page.locator('html').getAttribute('data-scheme'), 'dark');
  await page.waitForSelector('.background-image');
  await page.frameLocator('iframe[data-plugin=saver]').getByText('Started 2 times').waitFor();
  assert.equal(await note.inputValue(), 'Keep me');
  assert.equal(await page.locator('iframe[data-plugin=clock]').count(), 0);
  // Its permission is not part of the backup.
  assert.equal(await page.locator('iframe[data-plugin=bookmarks]').count(), 0);
  await page.getByRole('tab', { name: 'Plugins', exact: true }).click();
  await page.getByRole('button', { name: 'Review' }).click();
  await page.getByRole('button', { name: 'Replace plugin' }).click();
  await page.locator('iframe[data-plugin=bookmarks]').waitFor();

  const fresh = await openTab();
  await fresh.waitForSelector('.background-image');
  await fresh.evaluate(() => chrome.storage.local.clear());
  await fresh.close();
  await page.close();
});

test('the page logged no errors', () => assert.deepEqual(pageErrors, []));
