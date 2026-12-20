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

async function withAtria(edition: string, run: (firefox: Firefox) => Promise<void>) {
  const firefox = await Firefox.start(FIREFOX_PATH);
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
