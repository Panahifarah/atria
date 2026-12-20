import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildSearchUrl, isSearchTemplate } from '../src/core/engines.ts';
import { resolveInput } from '../src/core/search.ts';

const ADDRESSES: Record<string, string> = {
  'https://example.com/a?b=c#d': 'https://example.com/a?b=c#d',
  'https://example.com/a b?q=c d': 'https://example.com/a%20b?q=c%20d',
  'HTTP://localhost:3000/two words': 'http://localhost:3000/two%20words',
  'example.com': 'https://example.com/',
  'Example.COM/Path': 'https://example.com/Path',
  ' docs.example.co.uk ': 'https://docs.example.co.uk/',
  'example.com:8443/x': 'https://example.com:8443/x',
  localhost: 'http://localhost/',
  'localhost:3000/app': 'http://localhost:3000/app',
  '192.168.1.1': 'http://192.168.1.1/',
  '[::1]:8080': 'http://[::1]:8080/',
  'nas:5000': 'http://nas:5000/',
  'ایران.ایران': 'https://xn--mgba3a4f16a.xn--mgba3a4f16a/',
};
const SEARCHES = [
  'weather',
  'what is example.com',
  'https://example.com is down',
  'example.com/a b',
  'node.js',
  'config.yaml',
  '3.14',
  '1.2.3.400',
  'and/or',
  'me@example.com',
  'define:atrium',
  '12:30',
  'javascript:alert(1)',
  'data:text/html,hi',
  'file:///etc/passwd',
  '-bad-.com',
  'a..b',
  'https://',
  '...',
];

test('addresses open directly', () => {
  for (const [input, url] of Object.entries(ADDRESSES)) {
    assert.deepEqual(resolveInput(input), { kind: 'url', url }, input);
  }
});

test('everything else is searched', () => {
  for (const query of SEARCHES) {
    assert.deepEqual(resolveInput(query), { kind: 'search', query }, query);
  }
});

test('a leading question mark forces a search', () => {
  assert.deepEqual(resolveInput('? example.com'), { kind: 'search', query: 'example.com' });
  assert.equal(resolveInput('?'), null);
  assert.equal(resolveInput('   '), null);
});

test('search URLs encode the query', () => {
  assert.equal(
    buildSearchUrl('google', '', 'a&b $& ü'),
    'https://www.google.com/search?q=a%26b%20%24%26%20%C3%BC',
  );
  assert.equal(buildSearchUrl('custom', 'https://x.test/%s', 'a/b'), 'https://x.test/a%2Fb');
  assert.equal(buildSearchUrl('browser', '', 'a'), null);
});

test('custom templates need http(s) and a placeholder', () => {
  assert.ok(isSearchTemplate('https://x.test/?q=%s'));
  for (const bad of ['https://x.test/', 'javascript:%s', '%s', '', null]) {
    assert.equal(isSearchTemplate(bad), false, String(bad));
  }
});
