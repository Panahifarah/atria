import assert from 'node:assert/strict';
import { test } from 'node:test';
import { localeFolder, NOT_IN_BROWSERS } from '../scripts/locale-folder.mjs';

test('locale folders use underscores for every hyphen', () => {
  assert.equal(localeFolder('en.json'), 'en');
  assert.equal(localeFolder('fa.json'), 'fa');
  assert.equal(localeFolder('zh-Hans-CN.json'), 'zh_Hans_CN');
  assert.equal(localeFolder('pt-BR-x-private.json'), 'pt_BR_x_private');
});

test('the browser gets no folder for a language it does not offer', () => {
  assert.ok(NOT_IN_BROWSERS.has('azb'));
  assert.ok(!NOT_IN_BROWSERS.has('fa'));
});
