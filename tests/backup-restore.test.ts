/** Restore edge paths, with an in-memory image store and a stand-in canvas. */
import assert from 'node:assert/strict';
import { beforeEach, mock, test } from 'node:test';
import { stored } from './fake-chrome.ts';
import { restoreBackup } from '../src/backup.ts';
import { normalizeSettings } from '../src/core/settings.ts';

const images = new Map<string, unknown>();
let failClear = false;

const db = {
  close() {},
  createObjectStore() {},
  transaction() {
    const request = { result: undefined as unknown };
    const transaction = {
      oncomplete: null as (() => void) | null,
      onabort: null as (() => void) | null,
      error: null as unknown,
      objectStore() {
        const done = () => queueMicrotask(() => transaction.oncomplete?.());
        return {
          put(value: unknown, key: string) {
            images.set(key, value);
            request.result = key;
            done();
            return request;
          },
          delete(key: string) {
            images.delete(key);
            request.result = undefined;
            done();
            return request;
          },
          clear() {
            if (failClear) throw new Error('cleanup failed');
            images.clear();
            done();
            return request;
          },
        };
      },
    };
    return transaction;
  },
};

Object.assign(globalThis, {
  indexedDB: {
    open() {
      const request = {
        result: db,
        onsuccess: null as (() => void) | null,
        onerror: null as (() => void) | null,
        onupgradeneeded: null as (() => void) | null,
      };
      queueMicrotask(() => {
        request.onupgradeneeded?.();
        request.onsuccess?.();
      });
      return request;
    },
  },
  createImageBitmap: async () => ({ width: 8, height: 8, close() {} }),
  OffscreenCanvas: class {
    getContext() {
      return {
        drawImage() {},
        getImageData: (_x: number, _y: number, width: number, height: number) => ({
          data: new Uint8ClampedArray(width * height * 4),
        }),
      };
    }
  },
});

beforeEach(() => {
  stored.clear();
  images.clear();
  failClear = false;
  mock.restoreAll();
});

test('a failed restore removes the image it already stored', async () => {
  const { set } = chrome.storage.local;
  mock.method(chrome.storage.local, 'set', async (items: Record<string, unknown>) => {
    if ('settings' in items) throw new Error('quota');
    await set(items);
  });
  await assert.rejects(
    restoreBackup({
      created: null,
      settings: normalizeSettings({}),
      image: new Blob([new Uint8Array([1, 2, 3])], { type: 'image/png' }),
      plugins: [],
      skipped: [],
    }),
    /quota/,
  );
  assert.equal(stored.get('settings'), undefined);
  assert.equal(images.size, 0, 'the new image should not be left behind');
});

test('a cleanup failure after a committed restore is logged but not thrown', async () => {
  failClear = true;
  const warn = mock.method(console, 'warn', () => {});
  await restoreBackup({
    created: null,
    settings: normalizeSettings({ theme: 'dark' }),
    image: null,
    plugins: [],
    skipped: [],
  });
  assert.equal(warn.mock.callCount(), 1);
  assert.equal((stored.get('settings') as { theme?: string }).theme, 'dark');
});
