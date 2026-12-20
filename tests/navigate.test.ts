import assert from 'node:assert/strict';
import { after, beforeEach, test } from 'node:test';
import { openUrl, submitSearch } from '../src/core/navigate.ts';
import type { Settings } from '../src/core/settings.ts';

const assigned: string[] = [];
const created: { url: string }[] = [];
const queries: { text: string; disposition: 'CURRENT_TAB' | 'NEW_TAB' }[] = [];

const originalLocation = Object.getOwnPropertyDescriptor(globalThis, 'location');
const originalChrome = Object.getOwnPropertyDescriptor(globalThis, 'chrome');

Object.defineProperty(globalThis, 'location', {
  configurable: true,
  value: {
    assign: (url: string) => {
      assigned.push(url);
    },
  },
});
Object.assign(globalThis, {
  chrome: {
    tabs: {
      create: async (options: { url: string }) => {
        created.push(options);
      },
    },
    search: {
      query: async (options: { text: string; disposition: 'CURRENT_TAB' | 'NEW_TAB' }) => {
        queries.push(options);
      },
    },
  },
});

after(() => {
  if (originalLocation) Object.defineProperty(globalThis, 'location', originalLocation);
  else Reflect.deleteProperty(globalThis, 'location');
  if (originalChrome) Object.defineProperty(globalThis, 'chrome', originalChrome);
  else Reflect.deleteProperty(globalThis, 'chrome');
});

beforeEach(() => {
  assigned.length = 0;
  created.length = 0;
  queries.length = 0;
  Object.assign(globalThis, { STORE_EDITION: false });
});

function search(overrides: Partial<Settings['search']> = {}): Settings['search'] {
  return { engine: 'browser', customUrl: '', newTab: false, ...overrides };
}

test('openUrl opens in the current tab or a new tab', async () => {
  await openUrl('https://example.com/', false);
  assert.deepEqual(assigned, ['https://example.com/']);
  assert.deepEqual(created, []);

  await openUrl('https://example.com/new', true);
  assert.deepEqual(created, [{ url: 'https://example.com/new' }]);
  assert.deepEqual(assigned, ['https://example.com/']);
});

test('addresses open directly, in a new tab when asked', async () => {
  await submitSearch('example.com/path', search(), false);
  assert.deepEqual(assigned, ['https://example.com/path']);
  assert.deepEqual(created, []);
  assert.deepEqual(queries, []);

  await submitSearch('example.com/path', search({ newTab: true }), false);
  assert.deepEqual(created, [{ url: 'https://example.com/path' }]);

  await submitSearch('example.com/path', search(), true);
  assert.deepEqual(created, [
    { url: 'https://example.com/path' },
    { url: 'https://example.com/path' },
  ]);
});

test('the browser default engine passes the query to chrome.search.query', async () => {
  await submitSearch('weather tomorrow', search(), false);
  assert.deepEqual(queries, [{ text: 'weather tomorrow', disposition: 'CURRENT_TAB' }]);
  assert.deepEqual(assigned, []);
  assert.deepEqual(created, []);

  await submitSearch('weather tomorrow', search({ newTab: true }), false);
  assert.deepEqual(queries.at(-1), { text: 'weather tomorrow', disposition: 'NEW_TAB' });

  await submitSearch('weather tomorrow', search(), true);
  assert.deepEqual(queries.at(-1), { text: 'weather tomorrow', disposition: 'NEW_TAB' });
  assert.equal(queries.length, 3);
});

test('a chosen or custom engine opens its search URL', async () => {
  await submitSearch('two words', search({ engine: 'google' }), false);
  assert.deepEqual(assigned, ['https://www.google.com/search?q=two%20words']);
  assert.deepEqual(created, []);
  assert.deepEqual(queries, []);

  await submitSearch('a&b', search({ engine: 'custom', customUrl: 'https://x.test/?q=%s' }), false);
  assert.deepEqual(assigned.at(-1), 'https://x.test/?q=a%26b');

  await submitSearch('two words', search({ engine: 'duckduckgo', newTab: true }), false);
  assert.deepEqual(created.at(-1), { url: 'https://duckduckgo.com/?q=two%20words' });

  await submitSearch('two words', search({ engine: 'google' }), true);
  assert.deepEqual(created.at(-1), { url: 'https://www.google.com/search?q=two%20words' });
});

test('the store edition always uses the browser default engine', async () => {
  Object.assign(globalThis, { STORE_EDITION: true });
  for (const engine of ['google', 'custom'] as const) {
    await submitSearch(
      'weather',
      search({ engine, customUrl: 'https://x.test/?q=%s', newTab: false }),
      false,
    );
  }
  assert.deepEqual(queries, [
    { text: 'weather', disposition: 'CURRENT_TAB' },
    { text: 'weather', disposition: 'CURRENT_TAB' },
  ]);
  assert.deepEqual(assigned, []);
  assert.deepEqual(created, []);

  await submitSearch('weather', search({ engine: 'google', newTab: true }), false);
  assert.deepEqual(queries.at(-1), { text: 'weather', disposition: 'NEW_TAB' });
});

test('empty input does nothing', async () => {
  for (const text of ['', '   ', '?']) {
    await submitSearch(text, search({ engine: 'google' }), true);
    await submitSearch(
      text,
      search({ engine: 'custom', customUrl: 'https://x.test/?q=%s' }),
      false,
    );
  }
  assert.deepEqual(assigned, []);
  assert.deepEqual(created, []);
  assert.deepEqual(queries, []);
});
