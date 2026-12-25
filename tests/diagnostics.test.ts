/** The details for a bug report: what they hold, what they never hold, and debug mode off. */
import assert from 'node:assert/strict';
import { mock, test } from 'node:test';
import './fake-chrome.ts';
import { debug, isDebug, traceError, traced, TRACE_LIMIT } from '../src/core/debug.ts';
import { normalizeSettings } from '../src/core/settings.ts';
import { formatDetails, type DetailsInput } from '../src/diagnostics.ts';
import { parseManifest } from '../src/plugins/manifest.ts';
import type { InstalledPlugin } from '../src/plugins/registry.ts';

const plugin = (id: string, values: Partial<InstalledPlugin> = {}): InstalledPlugin => {
  const result = parseManifest({ id, name: id, version: '1.2.0', apiVersion: 1, entry: 'main.js' });
  assert.ok(result.ok);
  return {
    id,
    source: { type: 'folder' },
    enabled: true,
    manifest: result.manifest,
    granted: { permissions: [], hosts: [] },
    ...values,
  };
};

const PRIVATE = [
  'https://private.example/find?q=%s',
  'http://192.168.1.20:5173/',
  'image-secret-id',
] as const;

const input = (): DetailsInput => ({
  version: '0.4.2',
  edition: 'Firefox',
  store: false,
  userAgent: 'Mozilla/5.0 Firefox/162.0',
  settings: normalizeSettings({
    language: 'fa',
    theme: 'dark',
    search: { engine: 'custom', customUrl: PRIVATE[0], newTab: true },
    background: { kind: 'image', imageId: PRIVATE[2] },
  }),
  locale: { language: 'fa', format: 'fa-IR', direction: 'rtl' },
  window: { width: 1440, height: 900, ratio: 1.25 },
  media: ['reduced motion'],
  plugins: [
    plugin('notes', { compact: true, backgroundOpacity: 60 }),
    plugin('dev', { source: { type: 'development', url: PRIVATE[1] } }),
    plugin('off', { enabled: false }),
  ],
  status: { notes: { state: 'running' }, dev: { state: 'failed', message: 'Took too long' } },
  starts: new Map([['notes', 84]]),
  traces: [{ time: Date.UTC(2026, 11, 25, 9, 30, 5), source: 'page', text: 'TypeError: x' }],
  usage: { settings: 2048, image: 0, code: 10240, data: 4096, stored: 16384, quota: 10485760 },
});

test('the details hold the state Atria was in', () => {
  const text = formatDetails(input());
  for (const expected of [
    'Atria 0.4.2 (Firefox)',
    'Browser: Mozilla/5.0 Firefox/162.0',
    'Language: fa, showing fa rtl, formats fa-IR',
    'Theme: dark, accent indigo, background image',
    'Search: custom, in a new tab',
    'Window: 1440 × 900, zoom 125 %',
    'System asks for: reduced motion',
    '- notes 1.2.0, folder, running, above-search, opacity 60, started in 84 ms',
    '- dev 1.2.0, development, failed: Took too long, above-search',
    '- off 1.2.0, folder, off',
    '- 09:30:05 UTC page: TypeError: x',
    'plugin code 10 kB, plugin data 4 kB; 16 kB of 10240 kB',
  ]) {
    assert.ok(text.includes(expected), `missing: ${expected}\n${text}`);
  }
});

test('the details never hold private data', () => {
  const text = formatDetails(input());
  for (const secret of PRIVATE) assert.ok(!text.includes(secret), `holds ${secret}`);
  // Only the fields named in DetailsInput are read: plugin data is not even among them.
  assert.ok(!Object.keys(input()).some((key) => /data|config|note|bookmark/i.test(key)));
});

test('the details read the same in every language', () => {
  // Latin digits and English words, whatever language Atria shows.
  assert.doesNotMatch(formatDetails(input()), /[\u0600-\u06ff]/);
});

test('debug mode is off outside a page and then logs nothing', () => {
  const logged = mock.method(console, 'debug', () => {});
  assert.equal(isDebug(), false);
  debug('anything');
  assert.equal(logged.mock.callCount(), 0);
  logged.mock.restore();
});

test('only the latest errors are kept, each one short', () => {
  for (let index = 0; index < TRACE_LIMIT + 5; index += 1) traceError('page', `error ${index}`);
  traceError('page', 'x'.repeat(1000));
  assert.equal(traced().length, TRACE_LIMIT);
  assert.equal(traced()[0]!.text, 'error 6');
  assert.equal(traced().at(-1)!.text.length, 300);
});
