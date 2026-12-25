/** Plugin texts: `atria.text`, what plugin.json may hold, and the translations of the included plugins. */
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import type { PluginText } from '../src/plugin-api/types.ts';
import { parseManifest } from '../src/plugins/manifest.ts';
import { isolate, makeText } from '../src/sandbox/text.ts';

const english: Record<string, PluginText> = {
  hello: 'Hello, {name}',
  open: { zero: 'No open tasks', one: '{count} open task', other: '{count} open tasks' },
  only: 'Only in English.',
};
const textIn = (language: string, format: string, direction: 'ltr' | 'rtl', translated = {}) =>
  makeText({ texts: { english, translated }, locale: { language, format, direction } });

test('atria.text fills in values and chooses the plural form', () => {
  const text = textIn('en', 'en-US', 'ltr');
  assert.equal(text('hello', { name: 'Sara' }), 'Hello, Sara');
  assert.equal(text('open', { count: 0 }), 'No open tasks');
  assert.equal(text('open', { count: 1 }), '1 open task');
  assert.equal(text('open', { count: 1200 }), '1,200 open tasks');
  assert.equal(text('hello'), 'Hello, {name}');
  assert.equal(text('missing'), 'missing');
});

test('atria.text uses the translation, writes numbers as the language does, and keeps English whole', () => {
  const text = textIn('fa', 'fa-IR', 'rtl', {
    open: { zero: 'کار بازی نمانده', other: '{count} کار باز' },
  });
  assert.equal(text('open', { count: 3 }), '۳ کار باز');
  assert.equal(
    text('open', { count: 1 }),
    '۱ کار باز',
    'Persian has no form of its own for one here',
  );
  assert.equal(text('open', { count: 0 }), 'کار بازی نمانده');
  // Not translated: English, set apart so its full stop stays at its end in right-to-left text.
  assert.equal(text('only'), isolate('Only in English.'));
  assert.equal(textIn('azb', 'fa-IR', 'rtl')('open', { count: 2 }), isolate('۲ open tasks'));
});

const base = { id: 'x', name: 'X', version: '1.0.0', apiVersion: 1, entry: 'main.js' };

test('plugin.json texts are checked', () => {
  assert.ok(parseManifest({ ...base, texts: english }).ok);
  for (const texts of [
    { 'bad key': 'x' },
    { a: '' },
    { a: 'x'.repeat(301) },
    { a: { one: 'no other' } },
    { a: { other: 'x', several: 'x' } },
    { a: 5 },
    'text',
  ]) {
    assert.equal(parseManifest({ ...base, texts }).ok, false, JSON.stringify(texts));
  }
  const unknown = parseManifest({
    ...base,
    texts: english,
    locales: { fa: { texts: { nope: 'x' } } },
  });
  assert.ok(!unknown.ok && unknown.errors.some((error) => error.includes('nope')));
  const translated = parseManifest({
    ...base,
    texts: english,
    locales: { fa: { texts: { hello: 'سلام {name}' } } },
  });
  assert.ok(translated.ok && translated.manifest.locales?.fa?.texts?.hello === 'سلام {name}');
});

const placeholders = (text: PluginText) =>
  [
    ...new Set(
      (typeof text === 'string' ? [text] : Object.values(text)).flatMap(
        (each) => each.match(/\{\w+\}/g) ?? [],
      ),
    ),
  ]
    .filter((each) => each !== '{count}')
    .sort();

const plugins = readdirSync('plugins', { withFileTypes: true })
  .filter((entry) => entry.isDirectory())
  .map(
    ({ name }) => [name, JSON.parse(readFileSync(`plugins/${name}/plugin.json`, 'utf8'))] as const,
  );

for (const [name, manifest] of plugins) {
  test(`${name}: every translation of its texts fits the English`, () => {
    const result = parseManifest(manifest);
    assert.ok(result.ok, `${name}: ${!result.ok && result.errors.join(' ')}`);
    const texts: Record<string, PluginText> = manifest.texts ?? {};
    for (const [language, translation] of Object.entries<any>(manifest.locales ?? {})) {
      for (const [key, text] of Object.entries<PluginText>(translation.texts ?? {})) {
        assert.deepEqual(placeholders(text), placeholders(texts[key]!), `${language} ${key}`);
        // A text with a count in English needs one in every language.
        assert.equal(
          typeof text === 'string',
          typeof texts[key] === 'string',
          `${language} ${key}`,
        );
      }
    }
  });
}

/** Languages Atria ships complete: a new English text needs them too, or this test fails. */
const COMPLETE = ['fa', 'azb'];

test('Persian and Iranian Azerbaijani have every text, in Atria and in every included plugin', async () => {
  const { LOCALES } = await import('../src/locales/index.ts');
  const missing: string[] = [];
  for (const language of COMPLETE) {
    const messages: Record<string, string> = LOCALES[language as keyof typeof LOCALES];
    for (const key of Object.keys(LOCALES.en))
      if (!messages[key]) missing.push(`${language} ${key}`);
    for (const [name, manifest] of plugins) {
      const translation = manifest.locales?.[language] ?? {};
      if (!translation.name) missing.push(`${name} ${language} name`);
      if (!translation.description) missing.push(`${name} ${language} description`);
      for (const key of Object.keys(manifest.texts ?? {})) {
        if (!translation.texts?.[key]) missing.push(`${name} ${language} texts.${key}`);
      }
      for (const size of manifest.widget?.sizes ?? []) {
        if (!translation.sizes?.[size.name]) missing.push(`${name} ${language} sizes.${size.name}`);
      }
      for (const field of manifest.settings ?? []) {
        const setting = translation.settings?.[field.key];
        if (!setting?.label) missing.push(`${name} ${language} settings.${field.key}`);
        for (const option of field.options ?? []) {
          if (!setting?.options?.[option.value]) {
            missing.push(`${name} ${language} settings.${field.key}.${option.value || '(none)'}`);
          }
        }
      }
    }
  }
  assert.deepEqual(missing, []);
});
