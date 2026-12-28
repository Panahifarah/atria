import assert from 'node:assert/strict';
import { beforeEach, mock, test } from 'node:test';
import { consent, removedPermissions, stored } from './fake-chrome.ts';
import {
  ACTIVATION_WAIT,
  handleRequest,
  hasActivation,
  isAllowedUrl,
  type Caller,
} from '../src/plugins/broker.ts';
import { parseManifest } from '../src/plugins/manifest.ts';
import { requestBrowserPermissions } from '../src/plugins/permissions.ts';
import {
  install,
  listInstalled,
  load,
  move,
  setBackgroundOpacity,
  setCompact,
  setConfigValue,
  setEnabled,
  setPlacement,
  setPosition,
  uninstall,
} from '../src/plugins/registry.ts';
import { placementOf } from '../src/plugins/runtime.ts';
import { readPackage, type PluginPackage } from '../src/plugins/sources.ts';
import type { NetworkResponse } from '../src/plugin-api/types.ts';

const FOLDER = { type: 'folder' } as const;

function pkg(id: string, extra: object = {}, code = 'code'): PluginPackage {
  const result = parseManifest({
    id,
    name: id,
    version: '1.0.0',
    apiVersion: 1,
    entry: 'main.js',
    ...extra,
  });
  assert.ok(result.ok);
  return { manifest: result.manifest, code };
}
const caller = (id: string, granted: Partial<Caller['granted']> = {}): Caller => ({
  id,
  granted: { permissions: [], hosts: [], ...granted },
});

async function until(check: () => Promise<boolean> | boolean): Promise<void> {
  const deadline = Date.now() + 1000;
  while (!(await check())) {
    if (Date.now() > deadline) throw new Error('Timed out waiting for a condition.');
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
}

async function holdLock(name: string) {
  let acquired!: () => void;
  let release!: () => void;
  const ready = new Promise<void>((resolve) => (acquired = resolve));
  const held = new Promise<void>((resolve) => (release = resolve));
  const done = navigator.locks.request(name, async () => {
    acquired();
    await held;
  });
  await ready;
  return { release, done };
}

beforeEach(() => {
  stored.clear();
  removedPermissions.length = 0;
  Object.assign(consent, { declared: [], allowed: false, asked: [] });
  mock.restoreAll();
});

test('replacing a plugin keeps its settings, data and placement', async () => {
  await install(pkg('a'), FOLDER);
  await setPlacement('a', 'top-left');
  await setBackgroundOpacity('a', 30);
  await setCompact('a', true);
  await setConfigValue('a', 'size', 3);
  await handleRequest(caller('a'), 'storage.set', ['note', 'hi']);
  await install(pkg('a', { version: '2.0.0' }, 'new code'), FOLDER);

  const [plugin, ...others] = await listInstalled();
  assert.equal(others.length, 0);
  assert.equal(plugin?.manifest.version, '2.0.0');
  assert.equal(plugin.placement, 'top-left');
  assert.equal(plugin.backgroundOpacity, 30);
  await setBackgroundOpacity('a', undefined);
  assert.equal((await listInstalled())[0]?.backgroundOpacity, undefined);
  assert.equal(plugin.compact, true);
  await setCompact('a', false);
  assert.equal((await listInstalled())[0]?.compact, undefined);
  assert.deepEqual(stored.get('plugin-config:a'), { size: 3 });
  assert.equal(await handleRequest(caller('a'), 'storage.get', ['note']), 'hi');
  assert.equal((await load(plugin)).code, 'new code');
});

test('the order can be changed and survives an update', async () => {
  const ids = async () => (await listInstalled()).map(({ id }) => id).join('');
  for (const id of ['a', 'b', 'c']) await install(pkg(id), FOLDER);
  await move('c', 0);
  assert.equal(await ids(), 'cab');
  await move('c', 1);
  assert.equal(await ids(), 'acb');
  await install(pkg('c', { version: '2.0.0' }), FOLDER);
  await move('gone', 0);
  assert.equal(await ids(), 'acb');
});

test('a widget has either a free position or a fixed place', async () => {
  const plugin = async () => (await listInstalled())[0]!;
  await install(pkg('a'), FOLDER);
  await setPlacement('a', 'top-left');
  await setPosition('a', { x: 0.25, y: 1 });
  await install(pkg('a', { version: '2.0.0' }), FOLDER);
  assert.deepEqual((await plugin()).position, { x: 0.25, y: 1 });
  assert.equal(placementOf(await plugin()), 'free');
  // Versions of Atria that only know fixed places still find one.
  assert.equal((await plugin()).placement, 'top-left');
  await setPlacement('a', 'bottom-right');
  assert.equal('position' in (await plugin()), false);
  assert.equal(placementOf(await plugin()), 'bottom-right');
});

test('a failed install keeps the previous code, manifest and grant', async () => {
  await install(pkg('a', { permissions: ['bookmarks'] }, 'old code'), FOLDER);
  const originalSet = chrome.storage.local.set.bind(chrome.storage.local);
  const setMock = mock.method(chrome.storage.local, 'set', async (items: object) => {
    if ('plugins' in items) throw new Error('simulated quota failure');
    await originalSet(items as Record<string, unknown>);
  });
  try {
    await assert.rejects(
      install(pkg('a', { version: '2.0.0', permissions: [] }, 'NEW CODE'), FOLDER),
      /simulated quota failure/,
    );
  } finally {
    setMock.mock.restore();
  }
  assert.equal(stored.get('plugin-code:a'), 'old code');
  const [installed] = await listInstalled();
  assert.equal(installed!.manifest.version, '1.0.0');
  assert.deepEqual(installed!.granted, { permissions: ['bookmarks'], hosts: [] });
  assert.deepEqual(removedPermissions, []);
  const loaded = await load(installed!);
  assert.equal(loaded.code, 'old code');
  assert.equal(loaded.approved, true);
});

test('a failed install of a new plugin leaves no code behind', async () => {
  const originalSet = chrome.storage.local.set.bind(chrome.storage.local);
  const setMock = mock.method(chrome.storage.local, 'set', async (items: object) => {
    if ('plugins' in items) throw new Error('simulated quota failure');
    await originalSet(items as Record<string, unknown>);
  });
  try {
    await assert.rejects(install(pkg('new'), FOLDER), /simulated quota failure/);
  } finally {
    setMock.mock.restore();
  }
  assert.equal(stored.has('plugin-code:new'), false);
  assert.deepEqual(await listInstalled(), []);
  assert.deepEqual(removedPermissions, []);
});

test('removing a plugin deletes everything of its own and nothing else', async () => {
  const network = { permissions: ['network'], hosts: ['https://a.test', 'https://b.test'] };
  await install(pkg('a', network), FOLDER);
  await install(pkg('b', { permissions: ['network'], hosts: ['https://b.test'] }), FOLDER);
  stored.set('settings', { theme: 'dark' });
  await handleRequest(caller('a'), 'storage.set', ['k', 1]);
  await setConfigValue('a', 'x', 1);
  await uninstall('a');

  assert.deepEqual([...stored.keys()].sort(), ['plugin-code:b', 'plugins', 'settings']);
  assert.deepEqual(removedPermissions, [{ permissions: [], origins: ['https://a.test/*'] }]);
});

test('a plugin that is no longer installed cannot write or remove its data', async () => {
  await install(pkg('a'), FOLDER);
  await handleRequest(caller('a'), 'storage.set', ['k', 1]);
  await uninstall('a');

  await assert.rejects(
    handleRequest(caller('a'), 'storage.set', ['late', 'x']),
    /no longer installed/,
  );
  await assert.rejects(handleRequest(caller('a'), 'storage.remove', ['k']), /no longer installed/);
  await assert.rejects(
    handleRequest(caller('never'), 'storage.set', ['k', 1]),
    /no longer installed/,
  );
  assert.equal(stored.has('plugin-data:a'), false);
  assert.equal(stored.has('plugin-data:never'), false);
});

test('uninstall waits for pending config and data writes before deleting keys', async () => {
  await install(pkg('a'), FOLDER);
  await handleRequest(caller('a'), 'storage.set', ['k', 1]);
  await setConfigValue('a', 'x', 1);
  const configLock = await holdLock('atria:plugin-config:a');
  const dataLock = await holdLock('atria:plugin-data:a');
  const uninstalling = uninstall('a');
  try {
    await until(async () => (await listInstalled()).length === 0);
    assert.equal(stored.has('plugin-config:a'), true, 'waits for the config lock');
    assert.equal(stored.has('plugin-data:a'), true, 'waits for the data lock');
    configLock.release();
    await configLock.done;
    await new Promise((resolve) => setTimeout(resolve, 20));
    assert.equal(stored.has('plugin-config:a'), true, 'still waits for the data lock');
    assert.equal(stored.has('plugin-data:a'), true, 'still waits for the data lock');
  } finally {
    configLock.release();
    dataLock.release();
    await Promise.allSettled([configLock.done, dataLock.done, uninstalling]);
  }
  await uninstalling;
  assert.equal(stored.has('plugin-code:a'), false);
  assert.equal(stored.has('plugin-config:a'), false);
  assert.equal(stored.has('plugin-data:a'), false);
});

test('turning a plugin off keeps it installed', async () => {
  await install(pkg('a'), FOLDER);
  await setEnabled('a', false);
  assert.equal((await listInstalled())[0]?.enabled, false);
});

test('a development plugin that asks for more must be approved again', async () => {
  const source = { type: 'development', url: 'http://localhost:1/' } as const;
  await install(pkg('a'), source);
  const files: Record<string, string> = {
    '/plugin.json': JSON.stringify({
      ...{ id: 'a', name: 'a', version: '1.0.1', apiVersion: 1, entry: 'main.js' },
      permissions: ['bookmarks'],
    }),
    '/main.js': 'changed',
  };
  const fetchMock = mock.method(
    globalThis,
    'fetch',
    async (url: URL) => new Response(files[url.pathname]),
  );
  const changed = await load((await listInstalled())[0]!);
  assert.equal(changed.code, 'changed');
  assert.equal(changed.approved, false);

  fetchMock.mock.mockImplementation(async () => {
    throw new TypeError('Failed to fetch');
  });
  const offline = await load((await listInstalled())[0]!);
  assert.equal(offline.code, 'changed', 'the last version still works offline');
  assert.equal(offline.approved, false, 'and still needs approval');
});

test('dropping a permission or host from a development manifest narrows its grant', async () => {
  const source = { type: 'development', url: 'http://localhost:1/' } as const;
  await install(
    pkg(
      'dev',
      { permissions: ['bookmarks', 'network'], hosts: ['https://api.test', 'https://other.test'] },
      'v1',
    ),
    source,
  );
  const files: Record<string, string> = {
    '/plugin.json': JSON.stringify({
      id: 'dev',
      name: 'dev',
      version: '1.0.1',
      apiVersion: 1,
      entry: 'main.js',
      permissions: ['network'],
      hosts: ['https://api.test'],
    }),
    '/main.js': 'v2',
  };
  mock.method(globalThis, 'fetch', async (url: URL) => new Response(files[url.pathname]));
  const loaded = await load((await listInstalled())[0]!);
  assert.equal(loaded.approved, true);
  assert.deepEqual(loaded.granted, { permissions: ['network'], hosts: ['https://api.test'] });
  const [installed] = await listInstalled();
  assert.deepEqual(installed!.granted, { permissions: ['network'], hosts: ['https://api.test'] });
  assert.deepEqual(removedPermissions, [
    { permissions: ['bookmarks'], origins: ['https://other.test/*'] },
  ]);
  await assert.rejects(
    handleRequest(caller('dev', installed!.granted), 'bookmarks.list', []),
    /"bookmarks"/,
  );
  await assert.rejects(
    handleRequest(caller('dev', installed!.granted), 'network.fetch', ['https://other.test/']),
    /not listed under "hosts"/,
  );
});

test('load narrows a stale stored grant even when the manifest did not change', async () => {
  await install(pkg('a'), FOLDER);
  const [plugin] = await listInstalled();
  stored.set('plugins', [
    { ...plugin!, granted: { permissions: ['bookmarks'], hosts: ['https://old.test'] } },
  ]);
  const loaded = await load((await listInstalled())[0]!);
  assert.equal(loaded.approved, true);
  assert.deepEqual(loaded.granted, { permissions: [], hosts: [] });
  const [installed] = await listInstalled();
  assert.deepEqual(installed!.granted, { permissions: [], hosts: [] });
  assert.deepEqual(removedPermissions, [
    { permissions: ['bookmarks'], origins: ['https://old.test/*'] },
  ]);
  await assert.rejects(
    handleRequest(caller('a', installed!.granted), 'bookmarks.list', []),
    /"bookmarks"/,
  );
});
test('narrowing one plugin keeps browser permissions another plugin still uses', async () => {
  const source = { type: 'development', url: 'http://localhost:1/' } as const;
  await install(pkg('dev', { permissions: ['bookmarks'] }, 'v1'), source);
  await install(pkg('other', { permissions: ['bookmarks'] }), FOLDER);
  const files: Record<string, string> = {
    '/plugin.json': JSON.stringify({
      id: 'dev',
      name: 'dev',
      version: '1.0.1',
      apiVersion: 1,
      entry: 'main.js',
    }),
    '/main.js': 'v2',
  };
  mock.method(globalThis, 'fetch', async (url: URL) => new Response(files[url.pathname]));
  const loaded = await load((await listInstalled()).find(({ id }) => id === 'dev')!);
  assert.equal(loaded.approved, true);
  assert.deepEqual(loaded.granted, { permissions: [], hosts: [] });
  const installed = await listInstalled();
  assert.deepEqual(installed.find(({ id }) => id === 'dev')!.granted, {
    permissions: [],
    hosts: [],
  });
  assert.deepEqual(installed.find(({ id }) => id === 'other')!.granted, {
    permissions: ['bookmarks'],
    hosts: [],
  });
  assert.deepEqual(removedPermissions, []);
});

test('a new permission is not granted until the plugin is installed again', async () => {
  const source = { type: 'development', url: 'http://localhost:1/' } as const;
  await install(pkg('dev', {}, 'v1'), source);
  const files: Record<string, string> = {
    '/plugin.json': JSON.stringify({
      id: 'dev',
      name: 'dev',
      version: '1.0.1',
      apiVersion: 1,
      entry: 'main.js',
      permissions: ['bookmarks'],
    }),
    '/main.js': 'v2',
  };
  mock.method(globalThis, 'fetch', async (url: URL) => new Response(files[url.pathname]));
  const loaded = await load((await listInstalled())[0]!);
  assert.equal(loaded.approved, false);
  assert.deepEqual(loaded.granted, { permissions: [], hosts: [] });
  const [before] = await listInstalled();
  assert.deepEqual(before!.granted, { permissions: [], hosts: [] });
  assert.deepEqual(removedPermissions, []);
  await assert.rejects(
    handleRequest(caller('dev', before!.granted), 'bookmarks.list', []),
    /"bookmarks"/,
  );

  await install(pkg('dev', { version: '1.0.1', permissions: ['bookmarks'] }, 'v2'), source);
  const [after] = await listInstalled();
  assert.deepEqual(after!.granted, { permissions: ['bookmarks'], hosts: [] });
  const reloaded = await load(after!);
  assert.equal(reloaded.approved, true);
  assert.deepEqual(reloaded.granted, { permissions: ['bookmarks'], hosts: [] });
});

test('packages with missing or broken files are refused', async () => {
  const reader = (files: Record<string, string>) => async (path: string) =>
    path in files ? new Blob([files[path]!]) : null;
  const manifest = JSON.stringify(pkg('a').manifest);
  await assert.rejects(readPackage(reader({})), /No plugin.json/);
  await assert.rejects(readPackage(reader({ 'plugin.json': '{' })), /not valid JSON/);
  await assert.rejects(readPackage(reader({ 'plugin.json': manifest })), /main.js is missing/);
  const big = { 'plugin.json': manifest, 'main.js': 'x'.repeat(1024 * 1024 + 1) };
  await assert.rejects(readPackage(reader(big)), /larger than/);
});

test('plugin storage is separate, checked and limited', async () => {
  await install(pkg('a'), FOLDER);
  await install(pkg('b'), FOLDER);
  const set = (id: string, key: unknown, value: unknown) =>
    handleRequest(caller(id), 'storage.set', [key, value]);
  await set('a', 'k', { deep: [1] });
  await set('b', 'k', 2);
  assert.deepEqual(await handleRequest(caller('a'), 'storage.get', ['k']), { deep: [1] });
  assert.equal(await handleRequest(caller('a'), 'storage.get', ['toString']), undefined);
  assert.deepEqual(await handleRequest(caller('a'), 'storage.keys', []), ['k']);
  await handleRequest(caller('a'), 'storage.remove', ['k']);
  assert.deepEqual(await handleRequest(caller('a'), 'storage.keys', []), []);
  assert.equal(await handleRequest(caller('b'), 'storage.get', ['k']), 2);

  await assert.rejects(set('a', '__proto__', 1), /Storage keys/);
  await assert.rejects(set('a', 'k', undefined), /JSON/);
  await assert.rejects(set('a', 'k', 'x'.repeat(1024 * 1024)), /1 MB/);
});

test('simultaneous writes are all kept', async () => {
  await install(pkg('a'), FOLDER);
  await Promise.all(
    Array.from({ length: 20 }, (_, i) => handleRequest(caller('a'), 'storage.set', [`k${i}`, i])),
  );
  assert.equal(((await handleRequest(caller('a'), 'storage.keys', [])) as string[]).length, 20);
});

test('requests without permission are refused', async () => {
  const none = caller('a');
  await assert.rejects(handleRequest(none, 'network.fetch', ['https://a.test']), /"network"/);
  await assert.rejects(handleRequest(none, 'bookmarks.list', []), /"bookmarks"/);
  await assert.rejects(handleRequest(none, 'links.open', ['https://a.test']), /"links"/);
  await assert.rejects(handleRequest(none, 'constructor', []), /Unknown method/);
  await assert.rejects(handleRequest(none, 'storage.get', null), /Unknown method/);
  const links = caller('a', { permissions: ['links'] });
  await assert.rejects(handleRequest(links, 'links.open', ['javascript:alert(1)']), /http/);
});

test('network requests stay on listed hosts and never carry cookies', async () => {
  const hosts = ['https://api.test', 'https://*.example.com'];
  const allowed = (url: string) => isAllowedUrl(new URL(url), hosts);
  assert.ok(allowed('https://api.test/x'));
  assert.ok(allowed('https://a.b.example.com/'));
  for (const url of [
    'http://api.test/',
    'https://api.test:444/',
    'https://api.test.evil.com/',
    'https://example.com/',
    'https://badexample.com/',
  ]) {
    assert.ok(!allowed(url), url);
  }

  const respond = (url: string) => {
    const response = new Response('body', { status: 201 });
    Object.defineProperty(response, 'url', { value: url });
    return response;
  };
  const fetchMock = mock.method(globalThis, 'fetch', async () => respond('https://api.test/x'));
  const net = caller('a', { permissions: ['network'], hosts });
  const result = await handleRequest(net, 'network.fetch', ['https://api.test/x']);
  assert.deepEqual(result, {
    ok: true,
    status: 201,
    headers: { 'content-type': 'text/plain;charset=UTF-8' },
    body: 'body',
  });
  const [, init] = fetchMock.mock.calls[0]!.arguments as unknown as [URL, RequestInit];
  assert.equal(init.credentials, 'omit');

  fetchMock.mock.mockImplementation(async () => respond('https://evil.test/'));
  await assert.rejects(handleRequest(net, 'network.fetch', ['https://api.test/x']), /redirected/);
});

const SENDS = {
  permissions: ['network'],
  hosts: ['https://api.test'],
  sends: ['locationInfo'],
};

test('Firefox asks about the data a plugin sends together with its hosts', async () => {
  consent.declared = ['locationInfo'];
  assert.equal(await requestBrowserPermissions(pkg('a', SENDS).manifest), false);
  consent.allowed = true;
  assert.equal(await requestBrowserPermissions(pkg('a', SENDS).manifest), true);
  const wanted = {
    data_collection: ['locationInfo'],
    permissions: [],
    origins: ['https://api.test/*'],
  };
  assert.deepEqual(consent.asked, [wanted, wanted]);

  // It is given back with the last plugin that needs it.
  await install(pkg('a', SENDS), FOLDER);
  await install(pkg('b', SENDS), FOLDER);
  await uninstall('a');
  assert.deepEqual(removedPermissions, []);
  await uninstall('b');
  assert.deepEqual(removedPermissions, [wanted]);
});

test('a plugin neither starts nor sends once the user takes the consent back', async () => {
  consent.declared = ['locationInfo'];
  consent.allowed = true;
  await install(pkg('a', SENDS), FOLDER);
  const [installed] = await listInstalled();
  assert.equal((await load(installed!)).approved, true);

  consent.allowed = false;
  assert.equal((await load(installed!)).approved, false);
  const fetchMock = mock.method(globalThis, 'fetch', async () => new Response());
  const running: Caller = { ...caller('a', installed!.granted), sends: ['locationInfo'] };
  await assert.rejects(
    handleRequest(running, 'network.fetch', ['https://api.test/x']),
    /no longer allows/,
  );
  assert.equal(fetchMock.mock.callCount(), 0);
  assert.ok(![...stored.keys()].includes('plugin-network:a'), 'it is not counted as sent');
});

test('a browser without that question starts such a plugin as before', async () => {
  await install(pkg('a', SENDS), FOLDER);
  assert.equal((await load((await listInstalled())[0]!)).approved, true);
  await requestBrowserPermissions(pkg('a', SENDS).manifest);
  assert.deepEqual(consent.asked, [{ permissions: [], origins: ['https://api.test/*'] }]);
});

test('a response is read only up to the limit', async () => {
  const net = caller('a', { permissions: ['network'], hosts: ['https://api.test'] });
  const fetchMock = mock.method(globalThis, 'fetch', async () => new Response());
  const fetchFrom = (body: ReadableStream<Uint8Array>, headers: HeadersInit = {}) => {
    const response = new Response(body, { headers });
    Object.defineProperty(response, 'url', { value: 'https://api.test/x' });
    fetchMock.mock.mockImplementation(async () => response);
    return handleRequest(net, 'network.fetch', ['https://api.test/x']);
  };
  /** A body of this many megabytes that counts how many of them were read. */
  const megabytes = (count: number) => {
    let pulled = 0;
    const stream = new ReadableStream<Uint8Array>({
      pull(controller) {
        if (pulled++ < count) controller.enqueue(new Uint8Array(1024 * 1024));
        else controller.close();
      },
    });
    return { stream, pulled: () => pulled };
  };

  const flood = megabytes(64);
  await assert.rejects(fetchFrom(flood.stream), /larger than 5 MB/);
  assert.ok(flood.pulled() <= 7, `${flood.pulled()} MB were read`);

  const announced = megabytes(64);
  const length = { 'content-length': String(64 * 1024 * 1024) };
  await assert.rejects(fetchFrom(announced.stream, length), /larger than 5 MB/);
  assert.ok(announced.pulled() <= 1, `${announced.pulled()} MB were read`);

  // A character split between two chunks still comes out whole.
  const bytes = new TextEncoder().encode('سلام');
  const split = new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(bytes.slice(0, 3));
      controller.enqueue(bytes.slice(3));
      controller.close();
    },
  });
  assert.equal(((await fetchFrom(split)) as NetworkResponse).body, 'سلام');
});

test('a link waits a moment for the click in the plugin to reach the page', async () => {
  assert.equal(await hasActivation(() => true), true);

  // The click arrives shortly after the plugin's request.
  const clickedAt = performance.now() + 50;
  assert.equal(await hasActivation(() => performance.now() >= clickedAt), true);

  // No click at all: refused once the wait is over, and not long after.
  const started = performance.now();
  assert.equal(await hasActivation(() => false), false);
  const waited = performance.now() - started;
  assert.ok(waited >= ACTIVATION_WAIT && waited < ACTIVATION_WAIT + 200, String(waited));
});
