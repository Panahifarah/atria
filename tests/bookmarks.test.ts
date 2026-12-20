import assert from 'node:assert/strict';
import { test } from 'node:test';
import { hueOf, initial } from '../plugins/bookmarks/main.js';

test('a bookmark tile gets the same color and letter every time', () => {
  assert.equal(hueOf('github.com'), hueOf('www.github.com'));
  assert.notEqual(hueOf('github.com'), hueOf('gitlab.com'));
  for (const host of ['a.b', 'example.org', 'xn--mgba3a4f16a.ir', 'localhost']) {
    const hue = hueOf(host);
    assert.ok(Number.isInteger(hue) && hue >= 0 && hue < 360, host);
  }
  assert.equal(initial('github'), 'G');
  assert.equal(initial('  ایمیل'), 'ا');
  assert.equal(initial('🗺️ Maps'), '🗺️');
  assert.equal(initial('e\u0301clair'), 'E\u0301');
  assert.equal(initial(''), '');
});
