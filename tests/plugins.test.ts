import assert from 'node:assert/strict';
import { beforeEach, mock, test } from 'node:test';
import { removedPermissions, stored } from './fake-chrome.ts';
import { handleRequest, isAllowedUrl, type Caller } from '../src/plugins/broker.ts';
import { parseManifest } from '../src/plugins/manifest.ts';
import {
  install,
  listInstalled,
  load,
  move,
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

beforeEach(() => {
  stored.clear();
  removedPermissions.length = 0;
  mock.restoreAll();
});

test('replacing a plugin keeps its settings, data and placement', async () => {
  await install(pkg('a'), FOLDER);
  await setPlacement('a', 'top-left');
  await setConfigValue('a', 'size', 3);
  await handleRequest(caller('a'), 'storage.set', ['note', 'hi']);
  await install(pkg('a', { version: '2.0.0' }, 'new code'), FOLDER);

  const [plugin, ...others] = await listInstalled();
  assert.equal(others.length, 0);
  assert.equal(plugin?.manifest.version, '2.0.0');
  assert.equal(plugin.placement, 'top-left');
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
