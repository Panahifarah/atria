import type { InitMessage } from '../plugin-api/protocol.ts';
import type { PluginText } from '../plugin-api/types.ts';

/**
 * Keeps English that has no translation yet in its own direction inside right-to-left text, so its
 * full stop and brackets stay at its end. The marks are invisible, and screen readers skip them.
 */
export const isolate = (text: string): string => `\u2068${text}\u2069`;

/** `atria.text` for a plugin: its texts in Atria's language, or in English where there are none. */
export function makeText({ texts, locale }: Pick<InitMessage, 'texts' | 'locale'>) {
  const numbers = new Intl.NumberFormat(locale.format);
  const rules = new Map<string, Intl.PluralRules>();
  const formOf = (entry: Exclude<PluginText, string>, count: number, language: string) => {
    if (count === 0 && entry.zero) return entry.zero;
    let rule = rules.get(language);
    if (!rule) rules.set(language, (rule = new Intl.PluralRules(language)));
    return entry[rule.select(count)] ?? entry.other;
  };

  return (key: string, values: Record<string, string | number> = {}): string => {
    const translated = Object.hasOwn(texts.translated, key);
    const entry = translated
      ? texts.translated[key]!
      : Object.hasOwn(texts.english, key)
        ? texts.english[key]!
        : null;
    // A key the manifest does not have shows as itself, which is easy to spot and to search for.
    if (entry === null) return key;
    const language = translated ? locale.language : 'en';
    const chosen =
      typeof entry === 'string' ? entry : formOf(entry, Number(values.count), language);
    const text = chosen.replace(/\{(\w+)\}/g, (placeholder, name: string) => {
      if (!Object.hasOwn(values, name)) return placeholder;
      const value = values[name]!;
      return typeof value === 'number' ? numbers.format(value) : value;
    });
    return !translated && locale.direction === 'rtl' ? isolate(text) : text;
  };
}
