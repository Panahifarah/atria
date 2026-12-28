import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import {
  clampToRange,
  localizeManifest,
  parseManifest,
  resolveConfig,
  sizeOf,
} from '../src/plugins/manifest.ts';
import { isCovered } from '../src/plugins/permissions.ts';
import { parseDevelopmentUrl } from '../src/plugins/sources.ts';

const BASE = { id: 'demo', name: 'Demo', version: '1.0.0', apiVersion: 1, entry: 'main.js' };

function parse(extra: object = {}) {
  const result = parseManifest({ ...BASE, ...extra });
  assert.ok(result.ok, JSON.stringify(result));
  return result.manifest;
}
function rejects(extra: object, pattern: RegExp) {
  const result = parseManifest({ ...BASE, ...extra });
  assert.ok(!result.ok, `${JSON.stringify(extra)} should be rejected`);
  assert.match(result.errors.join('\n'), pattern);
}

test('a minimal manifest is enough', () => {
  assert.deepEqual(parse(), {
    ...BASE,
    description: '',
    author: '',
    permissions: [],
    hosts: [],
    settings: [],
  });
});

test('every bundled plugin has a valid manifest', () => {
  const folders = readdirSync('plugins', { withFileTypes: true }).filter((entry) =>
    entry.isDirectory(),
  );
  for (const { name: folder } of folders) {
    const result = parseManifest(JSON.parse(readFileSync(`plugins/${folder}/plugin.json`, 'utf8')));
    assert.ok(result.ok, folder);
  }
  // The welcome adds these without asking, so they must need nothing the user has to allow.
  const starters: string[] = JSON.parse(readFileSync('plugins/starters.json', 'utf8'));
  for (const id of starters) {
    const { permissions = [], hosts = [] } = JSON.parse(
      readFileSync(`plugins/${id}/plugin.json`, 'utf8'),
    );
    assert.deepEqual([...permissions, ...hosts], [], id);
  }
});

test('invalid fields are reported', () => {
  rejects({ id: 'Bad Id' }, /"id"/);
  rejects({ id: 'a:b' }, /"id"/);
  rejects({ version: '1' }, /"version"/);
  rejects({ apiVersion: 2 }, /Update Atria/);
  rejects({ apiVersion: '1' }, /"apiVersion"/);
  for (const entry of ['../main.js', '/main.js', 'a/../../b.js', 'https://x.test/a.js', './a.js']) {
    rejects({ entry }, /"entry"/);
  }
  rejects({ icon: 'icon.html' }, /"icon"/);
  rejects({ homepage: 'javascript:alert(1)' }, /"homepage"/);
  rejects({ permissions: ['tabs'] }, /Unknown permission "tabs"/);
  rejects({ widget: { placement: 'middle' } }, /placement/);
  rejects({ widget: { width: 5000 } }, /width/);
  rejects({ widget: { compact: 'yes' } }, /compact/);
  assert.equal(parse({ widget: { compact: true } }).widget?.compact, true);
  assert.equal(parse({ widget: { compact: false } }).widget?.compact, undefined);
  assert.ok(!parseManifest([]).ok);
});

test('network access needs exact hosts', () => {
  const network = { permissions: ['network'] };
  rejects(network, /"hosts"/);
  rejects({ hosts: ['https://api.example.com'] }, /"network"/);
  for (const host of [
    '*',
    'https://*',
    'https://*.com/',
    'http://example.com',
    'https://a.com/x',
  ]) {
    rejects({ ...network, hosts: [host] }, /Host/);
  }
  const hosts = ['https://api.example.com', 'https://*.example.org', 'http://localhost:8000'];
  assert.deepEqual(parse({ ...network, hosts }).hosts, hosts);
});

test('a plugin says which personal data it sends', () => {
  const network = { permissions: ['network'], hosts: ['https://api.example.com'] };
  assert.equal(parse(network).sends, undefined);
  assert.equal(parse({ ...network, sends: [] }).sends, undefined);
  assert.deepEqual(parse({ ...network, sends: ['locationInfo'] }).sends, ['locationInfo']);
  rejects({ sends: ['locationInfo'] }, /"network"/);
  rejects({ ...network, sends: ['healthInfo'] }, /"sends"/);
  rejects({ ...network, sends: 'locationInfo' }, /"sends"/);
});

test('settings are validated and merged with stored values', () => {
  const { settings } = parse({
    settings: [
      { key: 'size', type: 'number', label: 'Size', default: 3, min: 1, max: 5 },
      { key: 'on', type: 'boolean', label: 'On', default: true },
    ],
  });
  assert.deepEqual(resolveConfig(settings, { size: 9, on: false, old: 1 }), { size: 3, on: false });
  assert.deepEqual(resolveConfig(settings, undefined), { size: 3, on: true });

  rejects({ settings: [{ key: 'a', type: 'boolean', label: 'A', default: 'yes' }] }, /Setting 1/);
  rejects({ settings: [{ key: '__proto__', type: 'text', label: 'A', default: '' }] }, /Setting 1/);
  const twice = { key: 'a', type: 'text', label: 'A', default: '' };
  rejects({ settings: [twice, twice] }, /Setting 2/);
});

test('a number out of range becomes the nearest allowed one', () => {
  const range = { min: 1, max: 30 };
  assert.equal(clampToRange(range, 50), 30);
  assert.equal(clampToRange(range, -4), 1);
  assert.equal(clampToRange(range, 12), 12);
  assert.equal(clampToRange({ max: 5 }, -40), -40);
  assert.equal(clampToRange({}, 1e9), 1e9);
});

test('a manifest that asks for more than was granted is not covered', () => {
  const manifest = parse({ permissions: ['links'] });
  assert.ok(isCovered(manifest, { permissions: ['links', 'bookmarks'], hosts: [] }));
  assert.ok(!isCovered(manifest, { permissions: [], hosts: [] }));
});

test('development plugins only load from this computer', () => {
  assert.equal(parseDevelopmentUrl('http://localhost:4321'), 'http://localhost:4321/');
  assert.equal(parseDevelopmentUrl('http://127.0.0.1/a/plugin.json?x#y'), 'http://127.0.0.1/a/');
  for (const bad of ['https://example.com/', 'http://localhost.evil.com/', 'file:///a', 'x']) {
    assert.equal(parseDevelopmentUrl(bad), null, bad);
  }
});

const SIZES = [
  { name: 'small', label: 'Small', width: 200 },
  { name: 'large', label: 'Large', width: 400, default: true },
];

test('a widget can offer sizes, and its width is that of the default one', () => {
  const { widget } = parse({ widget: { sizes: SIZES } });
  assert.equal(widget!.width, 400);
  assert.equal(widget!.defaultSize, 'large');
  assert.deepEqual(
    widget!.sizes!.map(({ name }) => name),
    ['small', 'large'],
  );
  // Without one marked as the default, the first one is.
  const first = parse({
    widget: { sizes: SIZES.map(({ name, label, width }) => ({ name, label, width })) },
  });
  assert.equal(first.widget!.defaultSize, 'small');
});

test('sizes that cannot work are refused with a clear message', () => {
  const sizes = (list: unknown) => ({ widget: { sizes: list } });
  rejects(sizes([SIZES[0]]), /two to four/);
  rejects(sizes('large'), /two to four/);
  rejects(
    sizes([...SIZES, ...SIZES.map((size) => ({ ...size, name: `${size.name}-2` })), SIZES[0]]),
    /two to four/,
  );
  rejects(sizes([{ ...SIZES[0], name: 'Small' }, SIZES[1]]), /"name" of lowercase/);
  rejects(sizes([SIZES[0], { ...SIZES[1], name: 'small' }]), /repeats "small"/);
  rejects(sizes([{ ...SIZES[0], label: '' }, SIZES[1]]), /"label"/);
  rejects(sizes([{ ...SIZES[0], width: 100 }, SIZES[1]]), /"width" from 120 to 640/);
  rejects(sizes([{ ...SIZES[0], default: true }, SIZES[1]]), /Only one/);
});

test("the size is the user's choice while the plugin still offers it", () => {
  const manifest = parse({ widget: { sizes: SIZES } });
  assert.equal(sizeOf(manifest, 'small')!.width, 200);
  assert.equal(sizeOf(manifest, 'gone')!.name, 'large');
  assert.equal(sizeOf(manifest, undefined)!.name, 'large');
  assert.equal(sizeOf(parse({ widget: {} }), 'small'), null);
});

test('size labels are translated', () => {
  const manifest = parse({
    widget: { sizes: SIZES },
    locales: { fa: { sizes: { small: 'کوچک' } } },
  });
  const labels = localizeManifest(manifest, 'fa').widget!.sizes!.map(({ label }) => label);
  assert.deepEqual(labels, ['کوچک', 'Large']);
  rejects(
    { widget: { sizes: SIZES }, locales: { fa: { sizes: { small: 'x'.repeat(31) } } } },
    /locales/,
  );
});
