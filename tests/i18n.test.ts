import assert from 'node:assert/strict';
import { readdir, readFile } from 'node:fs/promises';
import { test } from 'node:test';
import {
  directionOf,
  firstLetter,
  formatOf,
  matchLanguage,
  nativeName,
  resolveLocale,
  setLanguage,
  t,
} from '../src/core/i18n.ts';
import { normalizeSettings } from '../src/core/settings.ts';
import { LOCALES } from '../src/locales/index.ts';
import { localizeManifest, parseManifest } from '../src/plugins/manifest.ts';

const placeholders = (text: string) => (text.match(/\{\w+\}|%s/g) ?? []).sort();

test('every locale file is listed in index.ts', async () => {
  const files = (await readdir('src/locales')).filter((name) => name.endsWith('.json'));
  assert.deepEqual(
    files.map((name) => name.replace('.json', '')).sort(),
    Object.keys(LOCALES).sort(),
  );
});

for (const [language, messages] of Object.entries(LOCALES)) {
  test(`${language}.json fits the English texts`, (context) => {
    const english: Record<string, string> = LOCALES.en;
    for (const [key, text] of Object.entries(messages)) {
      assert.ok(Object.hasOwn(english, key), `"${key}" does not exist in en.json`);
      assert.ok(typeof text === 'string' && text.trim(), `"${key}" is empty`);
      assert.deepEqual(
        placeholders(text),
        placeholders(english[key]!),
        `"${key}" needs the same placeholders as in en.json`,
      );
    }
    const missing = Object.keys(english).filter((key) => !Object.hasOwn(messages, key));
    if (missing.length) context.diagnostic(`${language} still needs: ${missing.join(', ')}`);
  });
}

test('translations of the included plugins match their settings', async () => {
  const folders = (await readdir('plugins', { withFileTypes: true })).filter((entry) =>
    entry.isDirectory(),
  );
  for (const { name: id } of folders) {
    const result = parseManifest(JSON.parse(await readFile(`plugins/${id}/plugin.json`, 'utf8')));
    assert.ok(result.ok, `${id}: ${!result.ok && result.errors.join(' ')}`);
    const { settings, locales = {} } = result.manifest;
    for (const [language, translation] of Object.entries(locales)) {
      for (const [key, { options = {} }] of Object.entries(translation.settings ?? {})) {
        const field = settings.find((each) => each.key === key);
        assert.ok(field, `${id}, ${language}: there is no setting "${key}"`);
        const values = field.type === 'select' ? field.options.map(({ value }) => value) : [];
        for (const value of Object.keys(options))
          assert.ok(values.includes(value), `${id}: ${value}`);
      }
    }
  }
});

test('the language follows the browser unless the user chose one', () => {
  const fields = (...args: Parameters<typeof resolveLocale>) =>
    Object.values(resolveLocale(...args));
  assert.deepEqual(fields('auto', ['fa-IR']), ['fa', 'fa-IR', 'rtl']);
  assert.deepEqual(fields('auto', ['en-GB', 'fa']), ['en', 'en-GB', 'ltr']);
  // Atria is in English then, but dates are still in the user's language.
  assert.deepEqual(fields('auto', ['xx-XX', 'fa']), ['en', 'xx-XX', 'ltr']);
  assert.deepEqual(fields('fa', ['en-US']), ['fa', 'fa', 'rtl']);
  assert.deepEqual(fields('en', ['fa', 'en-GB']), ['en', 'en-GB', 'ltr']);

  assert.equal(matchLanguage('pt-PT', ['en', 'pt-BR']), 'pt-BR');
  assert.equal(matchLanguage('pt-PT', ['pt-BR', 'pt-PT']), 'pt-PT');
  assert.equal(matchLanguage('de', ['en']), null);

  assert.equal(normalizeSettings({ language: 'fa' }).language, 'fa');
  assert.equal(normalizeSettings({ language: 'klingon' }).language, 'auto');
});

test('placeholders are filled in once and as plain text', () => {
  assert.equal(t('plugins.addNamed', { name: '{name} $& <b>' }), 'Add {name} $& <b>');
  assert.equal(t('plugin.moved', { name: 'A', place: 1, count: 2 }), 'A is now 1 of 2.');
});

test('the custom search address error matches the accepted schemes', () => {
  for (const [language, messages] of Object.entries(LOCALES)) {
    const message = messages['search.addressInvalid'] ?? '';
    assert.ok(
      message.includes('http://'),
      `${language}: search.addressInvalid should mention http://`,
    );
    assert.ok(
      message.includes('https://'),
      `${language}: search.addressInvalid should mention https://`,
    );
    assert.deepEqual(placeholders(message), ['%s'], `${language}: search.addressInvalid`);
  }
});

test('plugins can translate their manifest', () => {
  const base = {
    id: 'a',
    name: 'Plain',
    version: '1.0.0',
    apiVersion: 1,
    entry: 'main.js',
    settings: [
      { key: 'size', type: 'number', label: 'Size', default: 1 },
      {
        key: 'kind',
        type: 'select',
        label: 'Kind',
        default: 'x',
        options: [
          { value: 'x', label: 'X' },
          { value: 'y', label: 'Y' },
        ],
      },
    ],
  };
  const fa = { name: 'ساده', settings: { kind: { label: 'نوع', options: { x: 'ایکس' } } } };
  const result = parseManifest({ ...base, locales: { fa } });
  assert.ok(result.ok);
  const shown = localizeManifest(result.manifest, 'fa');
  assert.equal(shown.name, 'ساده');
  assert.equal(shown.settings[0]!.label, 'Size');
  assert.equal(shown.settings[1]!.label, 'نوع');
  assert.deepEqual(shown.settings[1]!.type === 'select' && shown.settings[1]!.options, [
    { value: 'x', label: 'ایکس' },
    { value: 'y', label: 'Y' },
  ]);
  assert.equal(localizeManifest(result.manifest, 'de').name, 'Plain');

  for (const locales of [
    [],
    { 'not a tag': {} },
    { fa: 'text' },
    { fa: { name: 5 } },
    { fa: { name: 'x'.repeat(61) } },
    { fa: { settings: { kind: { options: { x: {} } } } } },
  ]) {
    assert.equal(parseManifest({ ...base, locales }).ok, false, JSON.stringify(locales));
  }
});

test('the first letter of a name stays whole', () => {
  assert.equal(firstLetter('Clock'), 'C');
  assert.equal(firstLetter('ساعت'), 'س');
  assert.equal(firstLetter('🧭 Compass'), '🧭');
  assert.equal(firstLetter('👩‍💻 Code'), '👩‍💻');
  assert.equal(firstLetter('E\u0301clair'), 'E\u0301');
  assert.equal(firstLetter(''), '');
});

test('Iranian Azerbaijani reads right to left, with Persian dates and numbers', () => {
  assert.equal(directionOf('azb'), 'rtl');
  assert.equal(directionOf('az'), 'ltr');
  assert.equal(formatOf('azb'), 'fa-IR');
  assert.equal(formatOf('azb-IR'), 'fa-IR');
  assert.equal(formatOf('en-GB'), 'en-GB');
});

test('each language names itself', () => {
  assert.equal(nativeName('en'), 'English');
  assert.equal(nativeName('fa'), 'فارسی');
});

test('English without a translation stays whole in a right-to-left language', () => {
  const stubs = { document: { documentElement: {} }, localStorage: { setItem() {} } };
  Object.assign(globalThis, stubs);
  const persian: Record<string, string> = LOCALES.fa;
  const kept = persian['search.go']!;
  delete persian['search.go'];
  try {
    setLanguage('fa');
    assert.equal(t('search.go'), '\u2068Go\u2069');
    assert.equal(t('settings'), LOCALES.fa.settings, 'a translation is not marked');
    setLanguage('en');
    assert.equal(t('search.go'), 'Go', 'English in English is not marked');
  } finally {
    persian['search.go'] = kept;
    for (const name of Object.keys(stubs)) Reflect.deleteProperty(globalThis, name);
  }
});
