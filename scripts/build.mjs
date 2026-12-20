// Builds the extension into dist/<target>.
//   node scripts/build.mjs [--target=chromium|firefox|e2e] [--store] [--out=dist] [--watch]
// --store builds the edition for the extension stores, see src/edition.d.ts.
import { cp, mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { parseArgs } from 'node:util';
import * as esbuild from 'esbuild';
import { localeFolder } from './locale-folder.mjs';

const { values } = parseArgs({
  options: {
    target: { type: 'string', default: 'chromium' },
    store: { type: 'boolean', default: false },
    out: { type: 'string', default: 'dist' },
    watch: { type: 'boolean' },
  },
});
const { target, store, watch, out: outRoot } = values;
if (!['chromium', 'firefox', 'e2e'].includes(target)) throw new Error(`Unknown target ${target}`);

const out = `${outRoot}/${target}${store ? '-store' : ''}`;
const readJson = async (path) => JSON.parse(await readFile(path, 'utf8'));

// Bundled plugins are whatever folders exist, so the core never names one of them.
const plugins = (await readdir('plugins', { withFileTypes: true }))
  .filter((entry) => entry.isDirectory())
  .map(({ name }) => name);

async function writeStaticFiles() {
  const { version } = await readJson('package.json');
  const manifest = { ...(await readJson('src/manifest.json')), version };

  if (target === 'firefox') {
    manifest.browser_specific_settings = {
      gecko: {
        id: 'atria@panahifarah.github.io',
        strict_min_version: '154.0',
        data_collection_permissions: { required: ['none'] },
      },
    };
  } else {
    manifest.minimum_chrome_version = '126';
  }
  if (target === 'e2e') {
    // Automated browsers cannot click the browser's own permission prompts.
    manifest.permissions.push(...manifest.optional_permissions);
    manifest.optional_permissions = [];
    manifest.host_permissions = ['http://localhost/*', 'http://127.0.0.1/*'];
  }

  if (store) {
    // Only plugins from other places need to reach a host.
    delete manifest.optional_host_permissions;
    const policy = manifest.content_security_policy;
    policy.extension_pages = policy.extension_pages.replace(
      /connect-src [^;]+/,
      "connect-src 'self'",
    );
    policy.sandbox = withoutBlobScripts(policy.sandbox);
  }

  await writeFile(`${out}/manifest.json`, JSON.stringify(manifest, null, 2));
  await cp('src/newtab.html', `${out}/newtab.html`);
  const sandbox = await readFile('src/sandbox/sandbox.html', 'utf8');
  await writeFile(`${out}/sandbox.html`, store ? withoutBlobScripts(sandbox) : sandbox);
  await cp('assets/icons', `${out}/icons`, { recursive: true });
  for (const font of ['jost', 'vazirmatn']) {
    await cp(`node_modules/@fontsource-variable/${font}/LICENSE`, `${out}/fonts/LICENSE-${font}`);
  }
  await writeBrowserTexts();
  await cp('plugins', `${out}/plugins`, { recursive: true });

  for (const name of plugins) {
    const { id, entry } = await readJson(`plugins/${name}/plugin.json`);
    if (id !== name) throw new Error(`plugins/${name} must use its folder name as its id.`);
    if (store) await rm(`${out}/plugins/${name}/${entry}`);
  }
  await writeFile(`${out}/plugins/index.json`, JSON.stringify(plugins));
}

/** The few texts that the browser shows itself, in the format it asks for. */
async function writeBrowserTexts() {
  for (const file of await readdir('src/locales')) {
    if (!file.endsWith('.json')) continue;
    const message = (await readJson(`src/locales/${file}`))['extension.description'];
    if (!message) continue;
    const folder = `${out}/_locales/${localeFolder(file)}`;
    await mkdir(folder, { recursive: true });
    await writeFile(`${folder}/messages.json`, JSON.stringify({ description: { message } }));
  }
}

/** The store edition never runs code from a blob, because its plugins are part of the sandbox. */
function withoutBlobScripts(/** @type {string} */ text) {
  const result = text.replace("script-src 'self' blob:", "script-src 'self'");
  if (result === text) throw new Error('The sandbox policy has changed. Update this build step.');
  return result;
}

/** @type {esbuild.Plugin} */
const includedPlugins = {
  name: 'included-plugins',
  setup(build) {
    build.onResolve({ filter: /^atria:included-plugins$/ }, ({ path }) => ({
      path,
      namespace: 'atria',
    }));
    build.onLoad({ filter: /.*/, namespace: 'atria' }, async () => {
      const entries = await Promise.all(
        (store ? plugins : []).map(async (name) => {
          const { entry } = await readJson(`plugins/${name}/plugin.json`);
          return `${JSON.stringify(name)}: () => import('./plugins/${name}/${entry}')`;
        }),
      );
      return { contents: `export const included = { ${entries.join(', ')} };`, resolveDir: '.' };
    });
  },
};

await rm(out, { recursive: true, force: true });
await mkdir(out, { recursive: true });

/** @type {esbuild.BuildOptions} */
const options = {
  entryPoints: {
    boot: 'src/boot.ts',
    newtab: 'src/main.tsx',
    sandbox: 'src/sandbox/sandbox.ts',
  },
  outdir: out,
  bundle: true,
  // Classic scripts: sandboxed pages have an opaque origin and cannot load modules from here.
  format: 'iife',
  target: target === 'firefox' ? 'firefox154' : 'chrome126',
  jsx: 'automatic',
  jsxImportSource: 'preact',
  minify: !watch,
  define: { 'globalThis.STORE_EDITION': String(store) },
  plugins: [includedPlugins],
  logLevel: 'info',
};
/** @type {esbuild.BuildOptions} */
const pageStyles = {
  ...options,
  entryPoints: { newtab: 'src/ui/newtab.css' },
  loader: { '.woff2': 'file' },
  assetNames: 'fonts/[name]',
};
/** @type {esbuild.BuildOptions} */
const sandboxStyles = {
  ...options,
  entryPoints: { sandbox: 'src/sandbox/sandbox.css' },
  // The sandbox may not load files, so the font is part of the stylesheet.
  loader: { '.woff2': 'dataurl' },
};
const builds = [options, pageStyles, sandboxStyles];

await writeStaticFiles();
if (watch) {
  const contexts = await Promise.all(builds.map((build) => esbuild.context(build)));
  await Promise.all(contexts.map((context) => context.watch()));
  console.log(`Watching. Load ${out} as an unpacked extension and reload the tab after a change.`);
  console.log('Restart this command after changing the manifest, HTML files or bundled plugins.');
} else {
  await Promise.all(builds.map((build) => esbuild.build(build)));
}
