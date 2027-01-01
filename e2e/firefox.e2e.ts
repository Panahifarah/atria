/**
 * Drives both editions in a real Firefox. Set FIREFOX_PATH if it is not `firefox`.
 * Firefox needs its own run: it has ignored the manifest's sandbox policy before.
 */
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { createServer, type Server } from 'node:http';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { after, before, test } from 'node:test';
import { Firefox, retry } from './marionette.ts';

const { FIREFOX_PATH = 'firefox' } = process.env;
const PORT = 4399;
const ENTER = '\uE007';

let folder: string;
let server: Server;
const serverHits: string[] = [];

before(async () => {
  folder = await mkdtemp(join(tmpdir(), 'atria-files-'));
  server = createServer((request, response) => {
    serverHits.push(request.url ?? '');
    response.setHeader('content-type', 'text/html');
    response.end('<title>Local page</title>');
  });
  await new Promise<void>((done, fail) => {
    server.once('error', fail);
    server.listen(PORT, 'localhost', done);
  });
});

after(async () => {
  server.close();
  await rm(folder, { recursive: true, force: true });
});

async function withAtria(
  edition: string,
  run: (firefox: Firefox) => Promise<void>,
  prefs: Record<string, string | number | boolean> = {},
) {
  const firefox = await Firefox.start(FIREFOX_PATH, prefs);
  try {
    await firefox.send('Addon:Install', { path: resolve('dist', edition), temporary: true });
    await openTab(firefox);
    await run(firefox);
  } finally {
    await firefox.close();
  }
}

/** Uses the browser's own button, so this also shows that Atria is the new tab page. */
async function openTab(firefox: Firefox): Promise<void> {
  const before: string[] = await firefox.send('WebDriver:GetWindowHandles');
  await firefox.runInBrowser('document.getElementById("tabs-newtab-button").click();');
  const handle = await retry(async () => {
    const handles: string[] = await firefox.send('WebDriver:GetWindowHandles');
    const added = handles.find((each) => !before.includes(each));
    assert.ok(added, 'no new tab');
    return added;
  });
  await firefox.send('WebDriver:SwitchToWindow', { handle });
  await firefox.find('.background');
  assert.match(await address(firefox), /^moz-extension:.*\/newtab\.html$/);
}

const address = async (firefox: Firefox): Promise<string> =>
  (await firefox.send('WebDriver:GetCurrentURL')).value;
const frame = (id: string) => `iframe[data-plugin="${id}"].is-visible`;
const stored = (firefox: Firefox, key: string) =>
  firefox.run<any>('return (await chrome.storage.local.get(args[0]))[args[0]] ?? null;', key);

/** Drags the first element that matches 140 pixels down. */
async function dragDown(firefox: Firefox, selector: string): Promise<void> {
  const id = await firefox.find(selector);
  const origin = { 'element-6066-11e4-a52e-4f735466cecf': id };
  const move = (y: number) => ({ type: 'pointerMove', origin, x: 0, y, duration: 100 });
  await firefox.send('WebDriver:PerformActions', {
    actions: [
      {
        type: 'pointer',
        id: 'mouse',
        parameters: { pointerType: 'mouse' },
        actions: [
          move(0),
          { type: 'pointerDown', button: 0 },
          move(60),
          move(140),
          { type: 'pointerUp', button: 0 },
        ],
      },
    ],
  });
}

for (const edition of ['firefox', 'firefox-store']) {
  test(`${edition}: the page opens addresses and its plugins run`, () =>
    withAtria(edition, async (firefox) => {
      await firefox.click('Settings');
      await firefox.click('Plugins');
      for (const name of ['Clock', 'Quick Notes']) {
        await firefox.click(`Add ${name}`);
        await firefox.click('Add plugin');
      }
      // The plugin before it slides down to make room for the hint about the order, as a person sees.
      await firefox.run(
        'await Promise.all(document.getAnimations().filter((a) => a.effect?.getComputedTiming().iterations !== Infinity).map((each) => each.finished));',
      );
      await dragDown(firefox, '.drag-handle');
      await retry(async () => {
        const plugins: { id: string }[] = await stored(firefox, 'plugins');
        assert.deepEqual(
          plugins.map(({ id }) => id),
          ['quick-notes', 'clock'],
        );
      });
      // Arranging moves the widget out of its fixed place, which starts it again.
      await firefox.click('Arrange widgets');
      await dragDown(firefox, '.arrange-box[aria-label="Move Clock"]');
      await retry(async () => {
        const plugins: { id: string; position?: object }[] = await stored(firefox, 'plugins');
        assert.ok(plugins.find(({ id }) => id === 'clock')?.position);
      });
      await firefox.click('Done');
      await firefox.find(`[data-slot="free"] ${frame('clock')}`);

      await firefox.inFrame(frame('clock'), () =>
        retry(async () => {
          assert.match(await firefox.run('return document.body.innerText;'), /\d:\d\d/);
        }),
      );
      await firefox.inFrame(frame('quick-notes'), () => firefox.type('textarea', 'Buy milk'));
      await retry(async () => {
        assert.equal((await stored(firefox, 'plugin-data:quick-notes'))?.note, 'Buy milk');
      });

      // Storage is measured the same way as in Chromium.
      await firefox.click('Settings');
      await firefox.click('Plugins');
      const options = await firefox.find('summary[aria-label="Options for Quick Notes"]');
      await firefox.send('WebDriver:ElementClick', { id: options });
      const text = (selector: string) =>
        firefox.run<string>('return document.querySelector(args[0])?.innerText ?? "";', selector);
      await retry(async () =>
        assert.equal(await text('.plugin-storage'), 'Saved data: 1 kB of 1 MB.'),
      );
      await firefox.click('Backup');
      await retry(async () => assert.match(await text('.usage'), /Plugin data\s+1 kB/));

      await openTab(firefox);
      await firefox.inFrame(frame('quick-notes'), async () => {
        await firefox.find('textarea');
        const note = await firefox.run('return document.querySelector("textarea").value;');
        assert.equal(note, 'Buy milk');
      });

      await firefox.run(`await chrome.storage.local.set({ settings: { language: 'fa' } });`);
      await retry(async () => {
        assert.equal(await firefox.run('return document.documentElement.dir;'), 'rtl');
      });
      await retry(() =>
        firefox.inFrame(frame('clock'), async () => {
          assert.match(await firefox.run('return document.body.innerText;'), /[۰-۹]:[۰-۹]{2}/);
        }),
      );
      // Persian digits reach beyond their line, which must not give the clock a scrollbar.
      await firefox.inFrame(frame('clock'), async () => {
        const scrollsBy = `const { scrollHeight, clientHeight } = document.documentElement;
          return scrollHeight - clientHeight;`;
        await retry(async () => assert.equal(await firefox.run(scrollsBy), 0));
        // A widget that is taller than any frame can be still scrolls.
        const grow = `const tall = document.createElement('div');
          tall.style.height = '900px';
          document.getElementById('root').append(tall);`;
        await firefox.run(grow);
        await retry(async () => assert.ok((await firefox.run<number>(scrollsBy)) > 400));
      });

      await firefox.type('.search-input', `localhost:${PORT}/page${ENTER}`);
      await retry(async () => {
        assert.equal(await address(firefox), `http://localhost:${PORT}/page`);
      });
    }));
}
test('firefox: settings tabs follow the arrow keys and Escape returns to search', () =>
  withAtria('firefox', async (firefox) => {
    await firefox.click('Settings');
    await firefox.run(`document.getElementById('settings-tab-appearance').focus();`);
    const selected = () =>
      firefox.run<{ selected: string; active: string }>(
        `const tab = document.querySelector('[role="tab"][aria-selected="true"]');
         return { selected: tab?.id ?? '', active: document.activeElement?.id ?? '' };`,
      );
    const press = async (key: string) => {
      const id = await firefox.find('[role="tab"][aria-selected="true"]');
      await firefox.send('WebDriver:ElementSendKeys', { id, text: key });
    };
    await retry(async () => {
      assert.deepEqual(await selected(), {
        selected: 'settings-tab-appearance',
        active: 'settings-tab-appearance',
      });
    });
    for (const [key, expected] of [
      ['\uE014', 'settings-tab-search'],
      ['\uE010', 'settings-tab-backup'],
      ['\uE014', 'settings-tab-appearance'],
      ['\uE012', 'settings-tab-backup'],
    ] as const) {
      await press(key);
      await retry(async () => {
        assert.deepEqual(await selected(), { selected: expected, active: expected });
      });
    }
    await press('\uE00C');
    await retry(async () => {
      const state = await firefox.run<{ open: boolean; focused: boolean }>(
        `return { open: !!document.querySelector('dialog.panel'), focused: document.activeElement === document.querySelector('.search-input') };`,
      );
      assert.deepEqual(state, { open: false, focused: true });
    });
  }));

test('a hostile plugin stays inside its sandbox', () =>
  withAtria('firefox', async (firefox) => {
    // WebDriver cannot choose a folder, so the plugin arrives in a backup.
    const source = 'e2e/fixtures/hostile';
    const plugin = {
      id: 'hostile',
      bundled: false,
      enabled: true,
      manifest: JSON.parse(await readFile(`${source}/plugin.json`, 'utf8')),
      code: await readFile(`${source}/main.js`, 'utf8'),
    };
    const file = join(folder, 'backup.json');
    await writeFile(
      file,
      JSON.stringify({ format: 'atria-backup', version: 1, settings: {}, plugins: [plugin] }),
    );

    serverHits.length = 0;
    await firefox.click('Settings');
    await firefox.click('Backup');
    await firefox.type('input[type=file]', file);
    await firefox.click('Replace everything');
    const { outcome } = await retry(async () => {
      const data = await stored(firefox, 'plugin-data:hostile');
      assert.ok(data?.outcome, 'the plugin has not finished');
      return data;
    });
    assert.equal(Object.keys(outcome).length, 11);
    assert.deepEqual(
      new Set(Object.values(outcome)),
      new Set(['blocked']),
      JSON.stringify(outcome),
    );

    // After that it tries to navigate its own frame.
    await new Promise((done) => setTimeout(done, 1000));
    assert.deepEqual(serverHits, []);
    assert.match(await address(firefox), /newtab\.html$/);
  }));

// The keyboard and motion checks of accessibility-checks.e2e.ts, in Firefox.
const FIREFOX_WIDGETS = ['Clock', 'Quick Notes', 'Calendar', 'Tasks', 'Focus'];
const TAB = '\uE004';

async function addWidgets(firefox: Firefox) {
  await firefox.click('Settings');
  await firefox.click('Plugins');
  for (const name of FIREFOX_WIDGETS) {
    await firefox.click(`Add ${name}`);
    await firefox.click('Add plugin');
    await firefox.find(`[role=switch][aria-label="Turn on ${name}"]`);
  }
  await firefox.send('WebDriver:ElementSendKeys', {
    id: await firefox.find('dialog.panel'),
    text: '\uE00C',
  });
  await retry(async () =>
    assert.equal(await firefox.run('return !!document.querySelector("dialog.panel");'), false),
  );
  // Each widget has drawn its controls, and nothing moves any more.
  for (const [name, control] of [
    ['clock', 'body'],
    ['quick-notes', 'textarea'],
    ['calendar', 'button.today'],
    ['tasks', 'form input'],
    ['focus-timer', 'button'],
  ]) {
    await firefox.inFrame(frame(name!), () => firefox.find(control!));
  }
  await firefox.run(
    'await Promise.all(document.getAnimations().filter((a) => a.effect?.getComputedTiming().iterations !== Infinity).map((each) => each.finished));',
  );
  // Tab starts at the top of the page, before every control. Headless, Firefox has no toolbar to
  // go round through, and comes back in after the search bar, past the widgets above it.
  await firefox.run('document.activeElement?.blur(); getSelection().collapse(document.body, 0);');
}

/**
 * What has the focus, as in accessibility-checks.e2e.ts: its name, and whether it is in a dialog.
 * Not whether it shows a focus ring: headless, Firefox's window never has the focus, so not even
 * :focus matches. Chromium checks the rings, which come from the same styles.
 */
const DESCRIBE = `
  const element = document.activeElement;
  if (!element || element === document.body) return null;
  if (element.tagName === 'IFRAME') return { frame: element.dataset.plugin ?? '' };
  const ids = (window.stops ??= new WeakMap());
  if (!ids.has(element)) ids.set(element, Math.random().toString(36).slice(2));
  // Not ariaLabel, which the script's view of the page may not have.
  const name = (element.getAttribute('aria-label') || element.labels?.[0]?.innerText ||
    element.textContent || element.tagName).trim().slice(0, 40);
  return {
    id: ids.get(element),
    name: element.tagName.toLowerCase() + ' "' + name + '"',
    dialog: !!element.closest('dialog[open]'),
  };`;

interface FirefoxStop {
  id: string;
  name: string;
  dialog: boolean;
}

async function focusedIn(firefox: Firefox): Promise<FirefoxStop | null> {
  const top = await firefox.run<FirefoxStop | { frame: string } | null>(DESCRIBE);
  if (!top || !('frame' in top)) return top;
  return firefox
    .inFrame(frame(top.frame), () =>
      retry(async () => {
        const inside = await firefox.run<FirefoxStop | null>(DESCRIBE);
        assert.ok(inside && 'id' in inside, 'the frame has not taken the focus yet');
        return { ...inside, name: `${top.frame}: ${inside.name}`, id: `${top.frame}#${inside.id}` };
      }, 1000),
    )
    .catch(() => null);
}

/**
 * Presses Tab `presses` times and lists the controls it stopped on, once each. Not until it comes
 * back round, as in Chromium: under WebDriver, Firefox can report the last control again after the
 * browser's toolbar, so a trap shows instead as controls that are never reached.
 */
async function tabThrough(firefox: Firefox, presses: number): Promise<FirefoxStop[]> {
  const stops = new Map<string, FirefoxStop>();
  for (let i = 0; i < presses; i++) {
    await firefox.send('WebDriver:PerformActions', {
      actions: [
        {
          type: 'key',
          id: 'keyboard',
          actions: [
            { type: 'keyDown', value: TAB },
            { type: 'keyUp', value: TAB },
          ],
        },
      ],
    });
    const stop = await focusedIn(firefox);
    if (stop && !stops.has(stop.id)) stops.set(stop.id, stop);
  }
  return [...stops.values()];
}

/** How many controls Tab should reach in the open dialog, or on the page. A radio group is one. */
const CONTROLS = `
  const root = document.querySelector('dialog[open]') ?? document;
  const groups = new Set();
  return [...root.querySelectorAll('button, a[href], input:not([type=hidden]), select, textarea, summary, [tabindex]')]
    .filter((element) => {
      if (element.tabIndex < 0 || element.disabled) return false;
      const box = element.getBoundingClientRect();
      if (!box.width || !box.height || element.closest('[inert], [hidden], [popover]')) return false;
      if (element.type === 'radio') {
        if (groups.has(element.name)) return false;
        groups.add(element.name);
      }
      return getComputedStyle(element).visibility !== 'hidden';
    }).length;`;

/** Anything in the page or a widget that moves, or would move when it changes. */
async function movingIn(firefox: Firefox): Promise<string[]> {
  const script = `
    const label = (element) => element?.tagName.toLowerCase() + '.' + String(element?.className).split(' ')[0];
    const lines = document.getAnimations().filter((each) => each.playState === 'running')
      .map((each) => 'an animation runs on ' + label(each.effect?.target));
    for (const element of document.querySelectorAll('*')) {
      const style = getComputedStyle(element);
      const takesTime = (value) => value.split(',').some((each) => parseFloat(each) > 0);
      if (takesTime(style.transitionDuration) && style.transitionProperty !== 'none')
        lines.push(label(element) + ' has a transition');
      if (style.animationName !== 'none') lines.push(label(element) + ' has an animation');
    }
    return lines;`;
  const lines = (await firefox.run<string[]>(script)).map((line) => `page: ${line}`);
  for (const name of ['clock', 'quick-notes', 'calendar', 'tasks', 'focus-timer']) {
    const inside = await firefox.inFrame(frame(name), () => firefox.run<string[]>(script));
    lines.push(...inside.map((line) => `${name}: ${line}`));
  }
  return lines;
}

test('firefox: the keyboard reaches the widgets and stays in the settings', () =>
  withAtria('firefox', async (firefox) => {
    await addWidgets(firefox);
    const onPage = await firefox.run<number>(CONTROLS);
    // Enough presses for the controls in the widgets too, and the toolbar between rounds.
    let inWidgets = 0;
    for (const name of ['clock', 'quick-notes', 'calendar', 'tasks', 'focus-timer']) {
      inWidgets += await firefox.inFrame(frame(name), () => firefox.run<number>(CONTROLS));
    }
    const page = await tabThrough(firefox, (onPage + inWidgets) * 2 + 6);
    const problems: string[] = [];
    // The page's own controls, and into every widget that has some.
    const own = page.filter(({ name }) => !name.includes(': ')).length;
    if (own < onPage) problems.push(`Tab reaches ${own} of the page's ${onPage} controls`);
    for (const widget of ['quick-notes', 'calendar', 'tasks', 'focus-timer']) {
      if (!page.some(({ name }) => name.startsWith(`${widget}: `))) {
        problems.push(`Tab never goes into ${widget}`);
      }
    }

    await firefox.click('Settings');
    await firefox.find('dialog.panel[open]');
    // Without reduced motion, the check of the next test sees the panel's transitions.
    assert.notDeepEqual(
      await movingIn(firefox),
      [],
      'without reduced motion, transitions are found',
    );
    const inPanel = await firefox.run<number>(CONTROLS);
    const panel = await tabThrough(firefox, inPanel * 2 + 6);
    for (const stop of panel) {
      if (!stop.dialog) problems.push(`the focus leaves the settings, to ${stop.name}`);
    }
    // The panel itself can be a stop too, as Firefox lets the keyboard scroll it.
    const controls = panel.filter(({ name }) => !name.startsWith('dialog ')).length;
    if (controls < inPanel)
      problems.push(`Tab reaches ${controls} of the ${inPanel} settings controls`);
    assert.deepEqual(problems, []);
  }));

test('firefox: nothing moves with reduced motion', () =>
  withAtria(
    'firefox',
    async (firefox) => {
      await addWidgets(firefox);
      assert.equal(
        await firefox.run('return matchMedia("(prefers-reduced-motion: reduce)").matches;'),
        true,
      );
      const problems = await movingIn(firefox);
      await firefox.click('Settings');
      await firefox.find('dialog.panel[open]');
      problems.push(...(await movingIn(firefox)).map((line) => `settings: ${line}`));
      assert.deepEqual(problems, []);
    },
    { 'ui.prefersReducedMotion': 1 },
  ));

for (const edition of ['firefox', 'firefox-store']) {
  test(`${edition}: the details for a bug report name Firefox and hold no notes`, () =>
    withAtria(edition, async (firefox) => {
      await firefox.click('Settings');
      await firefox.click('Plugins');
      await firefox.click('Add Quick Notes');
      await firefox.click('Add plugin');
      await firefox.find('[role="switch"][aria-label="Turn on Quick Notes"]');
      await firefox.run(
        "await browser.storage.local.set({ 'plugin-data:quick-notes': { note: 'a private note' } });",
      );
      await firefox.click('Backup');
      await firefox.click('Show details');
      await firefox.find('textarea.details');
      const text: string = await retry(async () => {
        const value: string = await firefox.run(
          'return document.querySelector("textarea.details").value;',
        );
        assert.match(value, /^- quick-notes \S+, bundled, running, /m);
        return value;
      });
      const store = edition === 'firefox-store' ? ', store edition' : '';
      assert.match(text, new RegExp(`^Atria \\d+\\.\\d+\\.\\d+ \\(Firefox${store}\\)$`, 'm'));
      assert.ok(!text.includes('a private note'), text);
    }));
}

/** Presses a button of the question that Firefox itself asks, once it shows. */
async function answerFirefox(firefox: Firefox, button: 'Allow' | 'Deny'): Promise<string> {
  return retry(() =>
    firefox.runInBrowser<string>(
      `const notice = document.getElementById('addon-webext-permissions-notification');
       if (!notice || PopupNotifications.panel.state !== 'open') throw new Error('no question');
       const text = PopupNotifications.panel.textContent + notice.textContent;
       notice[args[0]].click();
       return text;`,
      button === 'Allow' ? 'button' : 'secondaryButton',
    ),
  );
}

const consentIn = (firefox: Firefox) =>
  firefox.run<{ data_collection: string[]; origins: string[] }>(
    'return browser.permissions.getAll();',
  );

for (const edition of ['firefox', 'firefox-store']) {
  test(`${edition}: Weather asks to send a location, and stops when that is taken back`, () =>
    withAtria(
      edition,
      async (firefox) => {
        const asked = async () =>
          Object.keys((await stored(firefox, 'plugin-network:weather')) ?? {});
        await firefox.click('Settings');
        await firefox.click('Plugins');
        await firefox.click('Add Weather');
        assert.deepEqual((await consentIn(firefox)).data_collection, []);

        await firefox.click('Add plugin');
        const question = await answerFirefox(firefox, 'Deny');
        assert.match(question, /location/i);
        await firefox.find('.review [role=alert]');
        assert.equal(await stored(firefox, 'plugins'), null);
        assert.deepEqual((await consentIn(firefox)).data_collection, []);

        await firefox.click('Add plugin');
        await answerFirefox(firefox, 'Allow');
        await firefox.find(frame('weather'));
        const allowed = await consentIn(firefox);
        assert.deepEqual(allowed.data_collection, ['locationInfo']);
        assert.deepEqual(allowed.origins.sort(), [
          'https://api.open-meteo.com/*',
          'https://geocoding-api.open-meteo.com/*',
        ]);
        await firefox.inFrame(frame('weather'), () => firefox.type('input', 'Shiraz'));
        await retry(async () => assert.notDeepEqual(await asked(), []));

        // As the switch in about:addons does it.
        await firefox.runInBrowser(
          `const { ExtensionPermissions } = ChromeUtils.importESModule(
             'resource://gre/modules/ExtensionPermissions.sys.mjs');
           const { extension } = WebExtensionPolicy.getByID(args[0]);
           await ExtensionPermissions.remove(args[0],
             { permissions: [], origins: [], data_collection: ['locationInfo'] }, extension);`,
          'atria@panahifarah.github.io',
        );
        await retry(async () =>
          assert.equal(
            await firefox.run('return document.querySelectorAll("[data-plugin=weather]").length;'),
            0,
          ),
        );
        // Settings says why, and the review asks again.
        await firefox.click('Review');
        await firefox.click('Replace plugin');
        await answerFirefox(firefox, 'Allow');
        await firefox.find(frame('weather'));

        await firefox.run('await chrome.storage.local.set({ plugins: [] });');
      },
      // Nothing here reaches the real service.
      { 'network.dns.localDomains': 'api.open-meteo.com,geocoding-api.open-meteo.com' },
    ));
}
