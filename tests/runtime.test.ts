import assert from 'node:assert/strict';
import { beforeEach, mock, test } from 'node:test';
import { stored } from './fake-chrome.ts';
import { PluginRuntime, withSurfaceOpacity, type PluginStatus } from '../src/plugins/runtime.ts';
import { parseManifest } from '../src/plugins/manifest.ts';
import type { InstalledPlugin } from '../src/plugins/registry.ts';

const THEME = {
  scheme: 'light',
  colors: {
    ink: '#000',
    inkSoft: '#000',
    surface: '#fff',
    line: '#000',
    accent: '#000',
    onAccent: '#fff',
  },
} as const;

const installed = (id: string, enabled = true): InstalledPlugin => {
  const result = parseManifest({
    id,
    name: id,
    version: '1.0.0',
    apiVersion: 1,
    entry: 'main.js',
  });
  assert.ok(result.ok);
  return {
    id,
    source: { type: 'folder' },
    enabled,
    manifest: result.manifest,
    granted: { permissions: [], hosts: [] },
  };
};

beforeEach(() => stored.clear());

test('a failed sync does not prevent later syncs', async () => {
  const error = mock.method(console, 'error', () => {});
  const calls: Array<[string, PluginStatus | null]> = [];
  let fail = true;
  const runtime = new PluginRuntime({
    slot: () => {
      throw new Error('The slot should not be used in this test.');
    },
    place: () => {},
    theme: () => THEME,
    onMenu: () => {},
    onStatus: (id, status) => {
      calls.push([id, status]);
      if (fail) {
        fail = false;
        throw new Error('status listener failed');
      }
    },
  });
  try {
    await runtime.sync([installed('first', false)]);
    await runtime.sync([installed('second', false)]);
  } finally {
    error.mock.restore();
  }
  assert.equal(error.mock.callCount(), 1);
  assert.deepEqual(calls, [
    ['first', null],
    ['second', null],
  ]);
});

test('uninstalling a plugin clears its status', async () => {
  const calls: Array<[string, PluginStatus | null]> = [];
  const runtime = new PluginRuntime({
    slot: () => {
      throw new Error('The slot should not be used in this test.');
    },
    place: () => {},
    theme: () => THEME,
    onMenu: () => {},
    onStatus: (id, status) => calls.push([id, status]),
  });

  await runtime.sync([installed('broken')]);
  assert.equal(calls.length, 1);
  assert.equal(calls[0]![0], 'broken');
  assert.equal(calls[0]![1]?.state, 'failed');

  calls.length = 0;
  await runtime.sync([]);
  assert.deepEqual(calls, [['broken', null]]);
});

test('surface opacity adjusts the alpha channel of rgb and rgba colors', () => {
  assert.equal(
    withSurfaceOpacity('rgba(255, 255, 255, 0.55)', undefined),
    'rgba(255, 255, 255, 0.55)',
  );
  assert.equal(withSurfaceOpacity('rgba(255, 255, 255, 0.55)', 0), 'rgb(255 255 255 / 0)');
  assert.equal(withSurfaceOpacity('rgba(255, 255, 255, 0.55)', 80), 'rgb(255 255 255 / 0.8)');
  assert.equal(withSurfaceOpacity('rgb(20 16 40 / 0.45)', 100), 'rgb(20 16 40 / 1)');
  assert.equal(withSurfaceOpacity('rgb(20 16 40 / 0.45)', 150), 'rgb(20 16 40 / 1)');
  assert.equal(withSurfaceOpacity('rgb(20 16 40 / 0.45)', -10), 'rgb(20 16 40 / 0)');
});
