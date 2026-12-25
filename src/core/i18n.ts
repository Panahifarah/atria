import { LOCALES } from '../locales/index.ts';

export type MessageKey = keyof typeof LOCALES.en;
export type Language = keyof typeof LOCALES;
/** `auto` follows the browser. */
export type LanguageSetting = 'auto' | Language;

// Marked as pure so that boot.js, which needs no texts, does not carry all of them.
export const LANGUAGES = /* @__PURE__ */ Object.keys(LOCALES) as Language[];
export const LANGUAGE_SETTINGS = /* @__PURE__ */ (['auto'] as LanguageSetting[]).concat(LANGUAGES);

const RIGHT_TO_LEFT = ['ar', 'azb', 'ckb', 'dv', 'fa', 'he', 'ps', 'sd', 'ug', 'ur', 'yi'];
/**
 * Languages whose dates and numbers browsers do not know, and the ones they follow instead.
 * Iranian Azerbaijani is written in Persian letters, with Persian digits and month names.
 */
const FORMATS: Record<string, string> = { azb: 'fa-IR' };

export const directionOf = (tag: string): Locale['direction'] =>
  RIGHT_TO_LEFT.includes(baseOf(tag)) ? 'rtl' : 'ltr';

/** The tag that browsers have dates and numbers for. */
export const formatOf = (tag: string): string => FORMATS[baseOf(tag)] ?? tag;
const CACHE_KEY = 'atria:language';

export interface Locale {
  /** The language of Atria's own texts. */
  language: Language;
  /** What dates and numbers follow. It can name a region, or a language Atria does not have. */
  format: string;
  direction: 'ltr' | 'rtl';
}

const baseOf = (tag: string) => tag.toLowerCase().split('-')[0]!;

/** The exact language if it is there, or else another variant of it. */
export function matchLanguage<T extends string>(tag: string, available: readonly T[]): T | null {
  return (
    available.find((each) => each.toLowerCase() === tag.toLowerCase()) ??
    available.find((each) => baseOf(each) === baseOf(tag)) ??
    null
  );
}

/** `preferred` are the browser's languages, starting with the one it uses itself. */
export function resolveLocale(setting: LanguageSetting, preferred: readonly string[]): Locale {
  const browser = preferred[0] ?? 'en';
  const language = setting === 'auto' ? (matchLanguage(browser, LANGUAGES) ?? 'en') : setting;
  return {
    language,
    format: formatOf(setting === 'auto' ? browser : (matchLanguage(setting, preferred) ?? setting)),
    direction: directionOf(language),
  };
}

let current: Locale = /* @__PURE__ */ resolveLocale('en', []);
export const locale = (): Locale => current;
let applied: LanguageSetting | undefined;

/** Everything rendered after this uses the language. The same setting again changes nothing. */
export function setLanguage(setting: LanguageSetting): void {
  if (setting === applied) return;
  applied = setting;
  const browser = Intl.DateTimeFormat().resolvedOptions().locale;
  current = resolveLocale(setting, [browser, ...navigator.languages]);
  document.documentElement.lang = current.language;
  document.documentElement.dir = current.direction;
  document.title = t('page.title');
  localStorage.setItem(CACHE_KEY, setting);
}

/** The last choice, because stored settings arrive only after the first paint. */
export function cachedLanguage(): LanguageSetting {
  const cached = localStorage.getItem(CACHE_KEY) as LanguageSetting;
  return LANGUAGE_SETTINGS.includes(cached) ? cached : 'auto';
}

/** The text for a key, in English if it is not translated yet. Fills in `{placeholders}`. */
export function t(key: MessageKey, values: Record<string, string | number> = {}): string {
  const messages: Partial<Record<MessageKey, string>> = LOCALES[current.language];
  const own = messages[key];
  const text = (own || LOCALES.en[key]).replace(/\{(\w+)\}/g, (placeholder, name: string) => {
    const value = Object.hasOwn(values, name) ? values[name]! : placeholder;
    return typeof value === 'number' ? value.toLocaleString(formatOf(current.language)) : value;
  });
  // English in a right-to-left page keeps its full stop at its end. The marks are invisible.
  return !own && current.direction === 'rtl' ? `\u2068${text}\u2069` : text;
}

export const listNames = (names: string[]) =>
  new Intl.ListFormat(formatOf(current.language)).format(names);

/**
 * What a language calls itself: its own translation of `language.name` if it has one, for a language
 * that browsers cannot name, or else the browser's name for it.
 */
export const nativeName = (language: Language) =>
  (LOCALES[language] as Partial<Record<MessageKey, string>>)['language.name'] ||
  (new Intl.DisplayNames(language, { type: 'language' }).of(language) ?? language);

/** The first letter as a reader sees it, whole even when it is several characters, as emoji are. */
export const firstLetter = (text: string): string =>
  new Intl.Segmenter(current.language).segment(text)[Symbol.iterator]().next().value?.segment ?? '';
