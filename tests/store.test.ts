import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { NOT_IN_BROWSERS } from '../scripts/locale-folder.mjs';

const TARGETS = ['chromium', 'firefox'] as const;
type Target = (typeof TARGETS)[number];

const packageVersion = JSON.parse(readFileSync('package.json', 'utf8')).version as string;
const pluginFolders = readdirSync('plugins', { withFileTypes: true })
  .filter((entry) => entry.isDirectory())
  .map(({ name }) => name)
  .sort();
/** The Firefox store edition reaches no host, so it leaves out the included plugins that need one. */
const offlineFolders = pluginFolders.filter(
  (folder) =>
    !(JSON.parse(readFileSync(`plugins/${folder}/plugin.json`, 'utf8')).permissions ?? []).includes(
      'network',
    ),
);
/** The hosts the included plugins declare, which only the Chromium store edition may reach. */
const includedHosts = pluginFolders.flatMap(
  (folder) =>
    (JSON.parse(readFileSync(`plugins/${folder}/plugin.json`, 'utf8')).hosts ?? []) as string[],
);
const localeFiles = readdirSync('src/locales').filter((file) => file.endsWith('.json'));

const outRoot = await mkdtemp(join(tmpdir(), 'atria-store-test-'));
after(() => rm(outRoot, { recursive: true, force: true }));

function build(target: Target, store: boolean): string {
  execFileSync(
    process.execPath,
    ['scripts/build.mjs', `--target=${target}`, ...(store ? ['--store'] : []), `--out=${outRoot}`],
    { stdio: 'ignore' },
  );
  return join(outRoot, `${target}${store ? '-store' : ''}`);
}

// Build every edition once up front so the assertions below stay fast.
const built = new Map<string, string>();
for (const target of TARGETS) {
  for (const store of [true, false]) built.set(`${target}:${store}`, build(target, store));
}
const dirOf = (target: Target, store: boolean) => built.get(`${target}:${store}`)!;

function pluginEntry(folder: string): string {
  const manifest = JSON.parse(readFileSync(`plugins/${folder}/plugin.json`, 'utf8'));
  return manifest.entry;
}

function checkLocales(read: (file: string) => string, exists: (file: string) => boolean) {
  for (const locale of localeFiles) {
    const language = locale.replace('.json', '');
    if (NOT_IN_BROWSERS.has(language)) {
      assert.equal(exists(`_locales/${language}`), false, `${language} has no browser folder`);
      continue;
    }
    const messages = JSON.parse(read(`_locales/${language}/messages.json`));
    const source = JSON.parse(readFileSync(`src/locales/${locale}`, 'utf8'));
    assert.deepEqual(messages, { description: { message: source['extension.description'] } });
  }
}

function checkTargetManifest(manifest: Record<string, any>, target: Target) {
  if (target === 'firefox') {
    assert.deepEqual(manifest.browser_specific_settings, {
      gecko: {
        id: 'atria@panahifarah.github.io',
        strict_min_version: '154.0',
        data_collection_permissions: { required: ['none'] },
      },
    });
    assert.ok(!('minimum_chrome_version' in manifest));
  } else {
    assert.equal(manifest.minimum_chrome_version, '126');
    assert.ok(!('browser_specific_settings' in manifest));
  }
}

for (const target of TARGETS) {
  const name =
    target === 'firefox'
      ? `the ${target} store edition has no outside code and no site access`
      : `the ${target} store edition has no outside code and reaches only its plugins' hosts`;
  test(name, () => {
    const dir = dirOf(target, true);
    const read = (file: string) => readFileSync(`${dir}/${file}`, 'utf8');
    const manifest = JSON.parse(read('manifest.json'));

    assert.equal(manifest.version, packageVersion);
    assert.equal(manifest.default_locale, 'en');
    assert.equal(manifest.description, '__MSG_description__');
    assert.deepEqual(manifest.permissions, ['storage', 'search']);
    assert.deepEqual(manifest.optional_permissions, ['bookmarks']);
    assert.ok(!('host_permissions' in manifest));
    // Chrome and Edge allow only the included plugins' own hosts, and ask when such a plugin is added.
    const hosts = target === 'firefox' ? [] : includedHosts;
    assert.ok(target === 'firefox' || hosts.length > 0, 'Weather declares its hosts');
    if (hosts.length) {
      assert.deepEqual(
        manifest.optional_host_permissions,
        hosts.map((host) => `${host}/*`),
      );
    } else assert.ok(!('optional_host_permissions' in manifest));
    assert.match(
      manifest.content_security_policy.extension_pages,
      new RegExp(`connect-src ${["'self'", ...hosts].join(' ')};`),
    );
    checkTargetManifest(manifest, target);
    checkLocales(read, (file) => existsSync(`${dir}/${file}`));

    const page = read('newtab.js');
    assert.match(page, /default search engine/);
    for (const leftover of [
      'webkitdirectory',
      'localhost:4321',
      'Custom search',
      'STORE_EDITION',
    ]) {
      assert.ok(!page.includes(leftover), leftover);
    }

    // The plugins are part of the sandbox, so it needs neither blob: scripts nor import().
    const sandbox = read('sandbox.js');
    assert.doesNotMatch(sandbox, /\bimport\(|createObjectURL/);
    assert.match(sandbox, /Quick notes|textarea/);
    const policy = manifest.content_security_policy.sandbox;
    assert.match(policy, /script-src 'self';/);
    assert.ok(read('sandbox.html').includes(policy.replace(/^sandbox [^;]+; /, '')));

    const kept = target === 'firefox' ? offlineFolders : pluginFolders;
    if (target === 'firefox') {
      assert.ok(offlineFolders.length < pluginFolders.length, 'Weather is left out');
      assert.ok(!sandbox.includes('open-meteo'), 'Weather is not in sandbox.js');
    } else assert.ok(sandbox.includes('open-meteo'), 'Weather is in sandbox.js');
    assert.deepEqual(JSON.parse(read('plugins/index.json')).sort(), kept);
    for (const folder of pluginFolders.filter((folder) => !kept.includes(folder))) {
      assert.ok(!existsSync(`${dir}/plugins/${folder}`), `${folder} is left out`);
    }
    for (const folder of kept) {
      assert.ok(existsSync(`${dir}/plugins/${folder}/plugin.json`), `${folder}/plugin.json`);
      const entry = pluginEntry(folder);
      assert.ok(!existsSync(`${dir}/plugins/${folder}/${entry}`), `${folder}/${entry}`);
    }
  });

  test(`the ${target} edition keeps host permissions and bundled plugin code`, () => {
    const dir = dirOf(target, false);
    const read = (file: string) => readFileSync(`${dir}/${file}`, 'utf8');
    const manifest = JSON.parse(read('manifest.json'));

    assert.equal(manifest.version, packageVersion);
    assert.equal(manifest.default_locale, 'en');
    assert.equal(manifest.description, '__MSG_description__');
    assert.deepEqual(manifest.permissions, ['storage', 'search']);
    assert.deepEqual(manifest.optional_permissions, ['bookmarks']);
    assert.deepEqual(manifest.optional_host_permissions, [
      'https://*/*',
      'http://localhost/*',
      'http://127.0.0.1/*',
    ]);
    assert.ok(!('host_permissions' in manifest));
    assert.match(manifest.content_security_policy.extension_pages, /connect-src 'self' https:/);
    checkTargetManifest(manifest, target);
    checkLocales(read, (file) => existsSync(`${dir}/${file}`));

    assert.deepEqual(JSON.parse(read('plugins/index.json')).sort(), pluginFolders);
    for (const folder of pluginFolders) {
      assert.ok(existsSync(`${dir}/plugins/${folder}/plugin.json`), `${folder}/plugin.json`);
      const entry = pluginEntry(folder);
      assert.ok(existsSync(`${dir}/plugins/${folder}/${entry}`), `${folder}/${entry}`);
    }
  });
}
