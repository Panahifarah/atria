import assert from 'node:assert/strict';
import { beforeEach, mock, test } from 'node:test';
import { stored } from './fake-chrome.ts';
import { createBackup, parseBackup } from '../src/backup.ts';
import { replaceAll } from '../src/core/storage.ts';
import { parseManifest } from '../src/plugins/manifest.ts';
import {
  install,
  setBackgroundOpacity,
  setCompact,
  setConfigValue,
  setPlacement,
  setPosition,
  setSize,
} from '../src/plugins/registry.ts';
import type { PluginPackage } from '../src/plugins/sources.ts';

const size = { key: 'size', type: 'number', label: 'Size', default: 1, min: 1, max: 9 };
function pkg(id: string, extra: object = {}): PluginPackage {
  const base = { id, name: id.toUpperCase(), version: '1.0.0', apiVersion: 1, entry: 'main.js' };
  const result = parseManifest({ ...base, settings: [size], ...extra });
  assert.ok(result.ok);
  return { manifest: result.manifest, code: `code of ${id}` };
}
const clock = pkg('clock');
const own = pkg('own', { permissions: ['network'], hosts: ['https://a.test'] });

async function example(): Promise<Record<string, any>> {
  await install(clock, { type: 'bundled' });
  await install(own, { type: 'development', url: 'http://localhost:1/' });
  await setConfigValue('clock', 'size', 3);
  await setPlacement('own', 'top-left');
  stored.set('plugin-data:own', { note: 'hi' });
  stored.set('settings', { theme: 'dark' });
  return JSON.parse(await (await createBackup()).text());
}
const parse = (content: unknown) => parseBackup(JSON.stringify(content), [clock]);

beforeEach(() => {
  stored.clear();
  mock.restoreAll();
});

test('a backup holds settings, plugins and their data, but no permissions', async () => {
  const content = await example();
  assert.doesNotMatch(JSON.stringify(content), /granted|localhost/);

  const { settings, plugins, skipped, image } = parse(content);
  assert.equal(settings.theme, 'dark');
  assert.equal(image, null);
  assert.deepEqual(skipped, []);
  assert.deepEqual(
    plugins.map(({ manifest, code, config, data, placement }) => [
      manifest.id,
      code,
      config,
      data,
      placement,
    ]),
    [
      ['clock', null, { size: 3 }, {}, undefined],
      ['own', 'code of own', {}, { note: 'hi' }, 'top-left'],
    ],
  );
});

test('files that are not a usable backup are refused', async () => {
  const content = await example();
  const [bundled, other] = content.plugins;
  const withOther = (extra: object) => ({ ...content, plugins: [{ ...other, ...extra }] });

  assert.throws(() => parseBackup('nonsense', []), /not an Atria backup/);
  for (const value of [null, [], {}, { ...content, format: 'x' }]) {
    assert.throws(() => parse(value), /not an Atria backup/);
  }
  assert.throws(() => parse({ ...content, version: 2 }), /newer version/);
  assert.throws(() => parse({ ...content, plugins: null }), /list of plugins is damaged/);
  assert.throws(() => parse({ ...content, plugins: [other, other] }), /list of plugins is damaged/);
  for (const extra of [
    { code: 5 },
    { code: 'x'.repeat(1024 * 1024 + 1) },
    { icon: 'https://a.test/icon.png' },
    { icon: 'data:text/html;base64,AAAA' },
    { id: 'different' },
    { manifest: { ...other.manifest, permissions: ['everything'] } },
    // A plugin must not take the place of one that comes with Atria.
    { id: 'clock', manifest: { ...other.manifest, id: 'clock' } },
  ]) {
    assert.throws(
      () => parse(withOther(extra)),
      /is damaged in this backup/,
      JSON.stringify(extra),
    );
  }
  assert.throws(() => parse(withOther({ data: { 'bad key': 1 } })), /data of OWN is damaged/);
  assert.throws(() => parse(withOther({ data: { a: 'x'.repeat(1024 * 1024) } })), /data of OWN/);
  for (const image of [
    5,
    'https://a.test/a.png',
    'data:text/html;base64,AAAA',
    'data:image/png;base64,*',
  ]) {
    assert.throws(() => parse({ ...content, image }), /background image is damaged/);
  }

  // Single values that do not fit only fall back.
  const { settings, plugins } = parse({
    ...content,
    settings: { theme: 'loud' },
    plugins: [{ ...bundled, config: { size: 99, other: 1 }, placement: 'nowhere' }],
  });
  assert.equal(settings.theme, 'system');
  assert.deepEqual(plugins[0]?.config, {});
  assert.equal(plugins[0]?.placement, undefined);
});

test('a plugin whose code is missing is left out of a new backup', async () => {
  await install(clock, { type: 'bundled' });
  await install(own, { type: 'development', url: 'http://localhost:1/' });
  stored.delete('plugin-code:own');
  const content = JSON.parse(await (await createBackup()).text());
  assert.deepEqual(
    content.plugins.map(({ id }: { id: string }) => id),
    ['clock'],
  );
  assert.deepEqual(
    parse(content).plugins.map(({ manifest }) => manifest.id),
    ['clock'],
  );
});

test('free positions are kept, and damaged ones are dropped', async () => {
  await install(clock, { type: 'bundled' });
  await setPosition('clock', { x: 0.5, y: 0 });
  const content = JSON.parse(await (await createBackup()).text());
  assert.deepEqual(parse(content).plugins[0]?.position, { x: 0.5, y: 0 });
  for (const position of [{ x: 2, y: 0 }, { x: '0', y: 0 }, { x: 0 }, [0, 0], null, 'free']) {
    content.plugins[0].position = position;
    assert.equal(parse(content).plugins[0]?.position, undefined, JSON.stringify(position));
  }
});

test('plugins this edition cannot run are named and left out', async () => {
  const content = await example();
  content.plugins.push({ id: 'gone', bundled: true });
  assert.deepEqual(parse(content).skipped, ['gone']);

  globalThis.STORE_EDITION = true;
  try {
    const { plugins, skipped } = parse(content);
    assert.deepEqual(
      plugins.map(({ manifest }) => manifest.id),
      ['clock'],
    );
    assert.deepEqual(skipped, ['OWN', 'gone']);
  } finally {
    globalThis.STORE_EDITION = undefined;
  }
});

test('replacing all values is undone when the new ones do not fit', async () => {
  await chrome.storage.local.set({ settings: 1, old: 2 });
  const { set } = chrome.storage.local;
  mock.method(chrome.storage.local, 'set', async (items: Record<string, unknown>) => {
    await set(items);
    if ('big' in items) throw new Error('quota');
  });
  await assert.rejects(replaceAll({ settings: 3, big: 4 }), /quota/);
  assert.deepEqual(Object.fromEntries(stored), { settings: 1, old: 2 });

  await replaceAll({ settings: 5 });
  assert.deepEqual(Object.fromEntries(stored), { settings: 5 });
});

test('a chosen widget size is backed up, and restored while the plugin still offers it', async () => {
  const sizes = [
    { name: 'small', label: 'Small', width: 200 },
    { name: 'large', label: 'Large', width: 400 },
  ];
  const sized = pkg('sized', { widget: { sizes } });
  await install(sized, { type: 'development', url: 'http://localhost:1/' });
  await setSize('sized', 'large');
  const content = JSON.parse(await (await createBackup()).text());
  assert.equal(parseBackup(JSON.stringify(content), [])!.plugins[0]?.size, 'large');

  // A size that the plugin no longer has is left out.
  content.plugins[0].size = 'huge';
  assert.equal(parseBackup(JSON.stringify(content), [])!.plugins[0]?.size, undefined);
});

test('images after the first come back with their size and focus; older files have none', async () => {
  const content = await example();
  assert.deepEqual(content.images, []);
  const png = 'data:image/png;base64,iVBORw0KGgo=';
  const parsed = parse({
    ...content,
    image: png,
    images: [
      { image: png, fit: 'tile', position: { x: 0, y: 100 } },
      { image: png, fit: 'nonsense', position: null },
    ],
  });
  assert.deepEqual(
    parsed.more.map(({ blob, fit, position }) => [blob.type, fit, position]),
    [
      ['image/png', 'tile', { x: 0, y: 100 }],
      ['image/png', 'cover', { x: 50, y: 50 }],
    ],
  );
  const { images: _, ...older } = content;
  assert.deepEqual(parse(older).more, []);
  for (const images of ['no', [{ image: 'data:text/html;base64,PGI+' }], [null]]) {
    assert.throws(() => parse({ ...content, images }), /image/i);
  }
});

test('a widget background opacity is backed up and validated on restore', async () => {
  await install(clock, { type: 'bundled' });
  await setBackgroundOpacity('clock', 25);
  const content = JSON.parse(await (await createBackup()).text());
  assert.equal(parse(content).plugins[0]?.backgroundOpacity, 25);

  for (const bad of [-5, 105, '50', null, NaN]) {
    content.plugins[0].backgroundOpacity = bad;
    assert.equal(parse(content).plugins[0]?.backgroundOpacity, undefined, String(bad));
  }
});

test('compact view is backed up only for plugins that offer it', async () => {
  const compactable = pkg('compactable', { widget: { compact: true } });
  await install(compactable, { type: 'development', url: 'http://localhost:1/' });
  await install(clock, { type: 'bundled' });
  await setCompact('compactable', true);
  await setCompact('clock', true);
  const content = JSON.parse(await (await createBackup()).text());
  const parsed = parseBackup(JSON.stringify(content), [clock]);
  assert.equal(parsed.plugins.find(({ manifest }) => manifest.id === 'compactable')?.compact, true);
  assert.equal(parsed.plugins.find(({ manifest }) => manifest.id === 'clock')?.compact, undefined);
});
