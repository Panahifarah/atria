import { locale, matchLanguage } from '../core/i18n.ts';
import {
  API_VERSION,
  PERMISSIONS,
  PLACEMENTS,
  PLURAL_FORMS,
  SENT_DATA,
  type ManifestTranslation,
  type Permission,
  type Placement,
  type PluginManifest,
  type PluginText,
  type SentData,
  type SettingField,
  type SettingValues,
  type WidgetSize,
} from '../plugin-api/types.ts';

export type ManifestResult =
  { ok: true; manifest: PluginManifest } | { ok: false; errors: string[] };

const ID = /^[a-z0-9]+(?:[.-][a-z0-9]+)*$/;
const VERSION = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/;
const SETTING_KEY = /^[a-z][A-Za-z0-9]{0,39}$/;
const SIZE_NAME = /^[a-z][a-z0-9-]{0,19}$/;
const HOST = /^https:\/\/(?:\*\.)?[a-z0-9-]+(?:\.[a-z0-9-]+)+$/;
const TEXT_KEY = /^[A-Za-z][\w./-]{0,79}$/;
const MAX_TEXTS = 300;
const PLUGIN_TEXT_LIMIT = 300;
const LOCAL_HOST = /^http:\/\/(?:localhost|127\.0\.0\.1)(?::\d{1,5})?$/;

export const WIDGET_WIDTH = { min: 120, max: 640, default: 320 };

type Raw = Record<string, unknown>;
const isObject = (value: unknown): value is Raw =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** A path inside the package: relative, forward slashes, no way out of the folder. */
const isPackagePath = (value: string) =>
  /^[\w@.-]+(?:\/[\w@.-]+)*$/.test(value) && !value.split('/').some((part) => /^\.+$/.test(part));

/** Checks an untrusted `plugin.json`. Unknown fields are ignored so newer manifests still load. */
export function parseManifest(json: unknown): ManifestResult {
  if (!isObject(json)) return { ok: false, errors: ['plugin.json must contain a JSON object.'] };
  const errors: string[] = [];

  const text = (field: string, max: number, required: boolean): string => {
    const value = json[field];
    if (value === undefined && !required) return '';
    if (typeof value === 'string' && value.length <= max && (value.trim() || !required)) {
      return value.trim();
    }
    errors.push(`"${field}" must be text of at most ${max} characters.`);
    return '';
  };

  const id = text('id', 64, true);
  if (id && !ID.test(id)) {
    errors.push('"id" may only contain lowercase letters, digits, dots and hyphens.');
  }
  const version = text('version', 32, true);
  if (version && !VERSION.test(version)) errors.push('"version" must look like 1.2.3.');

  const { apiVersion } = json;
  if (typeof apiVersion !== 'number' || !Number.isInteger(apiVersion) || apiVersion < 1) {
    errors.push(`"apiVersion" must be a whole number. The current version is ${API_VERSION}.`);
  } else if (apiVersion > API_VERSION) {
    errors.push(`This plugin needs plugin API ${apiVersion}. Update Atria to use it.`);
  }

  const entry = text('entry', 200, true);
  if (entry && !isPackagePath(entry)) errors.push('"entry" must be a path inside the plugin.');
  const icon = text('icon', 200, false);
  if (icon && !(isPackagePath(icon) && /\.(svg|png|webp)$/.test(icon))) {
    errors.push('"icon" must be an SVG, PNG or WebP file inside the plugin.');
  }
  const homepage = text('homepage', 300, false);
  if (homepage && URL.parse(homepage)?.protocol !== 'https:') {
    errors.push('"homepage" must be an https address.');
  }

  const permissions = parsePermissions(json.permissions, errors);
  const hosts = parseHosts(json.hosts, permissions, errors);
  const sends = parseSends(json.sends, permissions, errors);
  const widget = parseWidget(json.widget, errors);
  const settings = parseSettings(json.settings, errors);
  const texts = parseTexts(json.texts, '"texts"', errors);
  const locales = parseLocales(json.locales, errors);
  for (const [tag, translation] of Object.entries(locales ?? {})) {
    const unknown = Object.keys(translation.texts ?? {}).filter((key) => !texts?.[key]);
    if (unknown.length) {
      errors.push(
        `The "locales" entry "${tag}" translates texts that "texts" does not have: ${unknown.join(', ')}.`,
      );
    }
  }
  const name = text('name', 60, true);
  const description = text('description', 200, false);
  const author = text('author', 100, false);

  if (errors.length) return { ok: false, errors };
  return {
    ok: true,
    manifest: {
      id,
      name,
      version,
      apiVersion: apiVersion as number,
      entry,
      description,
      author,
      permissions,
      hosts,
      settings,
      ...(homepage && { homepage }),
      ...(icon && { icon }),
      ...(sends && { sends }),
      ...(widget && { widget }),
      ...(texts && { texts }),
      ...(locales && { locales }),
    },
  };
}

function parsePermissions(value: unknown, errors: string[]): Permission[] {
  if (value === undefined) return [];
  if (!Array.isArray(value)) {
    errors.push('"permissions" must be a list.');
    return [];
  }
  for (const item of value) {
    if (!PERMISSIONS.includes(item)) errors.push(`Unknown permission ${JSON.stringify(item)}.`);
  }
  return [...new Set(value as Permission[])];
}

function parseHosts(value: unknown, permissions: Permission[], errors: string[]): string[] {
  const usesNetwork = permissions.includes('network');
  const isEmpty = value === undefined || (Array.isArray(value) && !value.length);
  if (isEmpty && !usesNetwork) return [];
  if (!Array.isArray(value) || isEmpty) {
    errors.push('"hosts" must list the addresses the plugin contacts.');
    return [];
  }
  if (!usesNetwork) errors.push('"hosts" needs the "network" permission.');
  for (const host of value) {
    if (typeof host !== 'string' || !(HOST.test(host) || LOCAL_HOST.test(host))) {
      errors.push(`Host ${JSON.stringify(host)} must look like https://api.example.com.`);
    }
  }
  return [...new Set(value as string[])];
}

function parseSends(
  value: unknown,
  permissions: Permission[],
  errors: string[],
): SentData[] | undefined {
  if (value === undefined) return undefined;
  if (!Array.isArray(value) || !value.every((item) => SENT_DATA.includes(item))) {
    errors.push(`"sends" must be a list of ${SENT_DATA.join(', ')}.`);
    return undefined;
  }
  if (value.length && !permissions.includes('network')) {
    errors.push('"sends" needs the "network" permission.');
  }
  return value.length ? [...new Set(value as SentData[])] : undefined;
}

function parseWidget(value: unknown, errors: string[]): PluginManifest['widget'] {
  if (value === undefined) return undefined;
  if (!isObject(value)) {
    errors.push('"widget" must be an object.');
    return undefined;
  }
  const { placement = 'above-search', width = WIDGET_WIDTH.default, compact } = value;
  if (!PLACEMENTS.includes(placement as Placement)) {
    errors.push(`"widget.placement" must be one of ${PLACEMENTS.join(', ')}.`);
  }
  if (compact !== undefined && typeof compact !== 'boolean') {
    errors.push('"widget.compact" must be true or false.');
  }
  const compactField = compact === true ? { compact: true } : {};
  const { min, max } = WIDGET_WIDTH;
  const sized = parseSizes(value.sizes, errors);
  if (sized) return { placement: placement as Placement, ...sized, ...compactField };
  if (typeof width !== 'number' || !(width >= min && width <= max)) {
    errors.push(`"widget.width" must be a number from ${min} to ${max}.`);
  }
  return { placement: placement as Placement, width: width as number, ...compactField };
}

/** Two to four sizes with names, labels and widths, of which at most one says it is the default. */
function parseSizes(value: unknown, errors: string[]) {
  if (value === undefined) return undefined;
  const { min, max } = WIDGET_WIDTH;
  const problem = (text: string) => {
    errors.push(text);
    return undefined;
  };
  if (!Array.isArray(value) || value.length < 2 || value.length > 4) {
    return problem('"widget.sizes" must be a list of two to four sizes.');
  }
  const sizes: WidgetSize[] = [];
  const defaults: string[] = [];
  for (const [index, raw] of value.entries()) {
    const at = `"widget.sizes" entry ${index + 1}`;
    if (!isObject(raw)) return problem(`${at} must be an object.`);
    const { name, label, width } = raw;
    if (typeof name !== 'string' || !SIZE_NAME.test(name)) {
      return problem(`${at} needs a "name" of lowercase letters, digits and hyphens, up to 20.`);
    }
    if (sizes.some((size) => size.name === name)) return problem(`${at} repeats "${name}".`);
    if (typeof label !== 'string' || !label.trim() || label.length > 30) {
      return problem(`${at} needs a "label" of up to 30 characters.`);
    }
    if (typeof width !== 'number' || !(width >= min && width <= max)) {
      return problem(`${at} needs a "width" from ${min} to ${max}.`);
    }
    if (raw.default === true) defaults.push(name);
    sizes.push({ name, label, width });
  }
  if (defaults.length > 1) return problem('Only one of "widget.sizes" can be the default.');
  const chosen = sizes.find(({ name }) => name === defaults[0]) ?? sizes[0]!;
  return { width: chosen.width, sizes, defaultSize: chosen.name };
}

/** The widget's current size: the user's choice while the manifest still offers it. */
export function sizeOf(manifest: PluginManifest, chosen: string | undefined): WidgetSize | null {
  const { sizes, defaultSize } = manifest.widget ?? {};
  if (!sizes) return null;
  return (
    sizes.find(({ name }) => name === chosen) ?? sizes.find(({ name }) => name === defaultSize)!
  );
}

function parseSettings(value: unknown, errors: string[]): SettingField[] {
  if (value === undefined) return [];
  if (!Array.isArray(value)) {
    errors.push('"settings" must be a list.');
    return [];
  }
  const seen = new Set<string>();
  return value.flatMap((raw, index) => {
    const field = parseSetting(raw);
    if (!field || seen.has(field.key)) {
      errors.push(
        `Setting ${index + 1} needs a unique "key", a "label", a known "type" and a matching "default".`,
      );
      return [];
    }
    seen.add(field.key);
    return [field];
  });
}

const LANGUAGE_TAG = /^[a-z]{2,3}(?:-[A-Za-z0-9]{2,8})*$/;

function parseLocales(value: unknown, errors: string[]): PluginManifest['locales'] {
  if (value === undefined) return undefined;
  if (!isObject(value)) {
    errors.push('"locales" must be an object with language tags such as "fa" as keys.');
    return undefined;
  }
  return Object.fromEntries(
    Object.entries(value).flatMap(([tag, raw]) => {
      const translation = LANGUAGE_TAG.test(tag) && parseTranslation(raw);
      if (translation) return [[tag, translation]];
      errors.push(
        `The "locales" entry ${JSON.stringify(tag)} needs a language tag and texts as in the manifest.`,
      );
      return [];
    }),
  );
}

/** One text, or its plural forms with `other` among them. Null if it is neither. */
function parseText(value: unknown): PluginText | null {
  const fits = (text: unknown) =>
    typeof text === 'string' && text.trim() !== '' && text.length <= PLUGIN_TEXT_LIMIT;
  if (fits(value)) return value as string;
  if (!isObject(value) || !fits(value.other)) return null;
  const forms = Object.entries(value);
  const known = forms.every(
    ([form, text]) => (PLURAL_FORMS as readonly string[]).includes(form) && fits(text),
  );
  return known ? (Object.fromEntries(forms) as PluginText) : null;
}

/** The texts of `atria.text`, by key. Undefined if there are none. */
function parseTexts(
  value: unknown,
  field: string,
  errors: string[],
): Record<string, PluginText> | undefined {
  if (value === undefined) return undefined;
  if (!isObject(value) || Object.keys(value).length > MAX_TEXTS) {
    errors.push(`${field} must be an object of at most ${MAX_TEXTS} texts by key.`);
    return undefined;
  }
  const result: Record<string, PluginText> = {};
  for (const [key, raw] of Object.entries(value)) {
    const text = TEXT_KEY.test(key) && parseText(raw);
    if (text) result[key] = text;
    else {
      errors.push(
        `${field} ${JSON.stringify(key)} must be text of at most ${PLUGIN_TEXT_LIMIT} characters, or plural forms with "other", under a key of letters, digits and . _ / -.`,
      );
    }
  }
  return result;
}

/** Null if a text is not a string or too long. The limits are those of the original texts. */
function parseTranslation(raw: unknown): ManifestTranslation | null {
  let valid = true;
  const object = (value: unknown): Raw => {
    if (value === undefined) return {};
    if (!isObject(value)) valid = false;
    return isObject(value) ? value : {};
  };
  const text = (value: unknown, limit: number): string | undefined => {
    if (value === undefined) return undefined;
    if (typeof value === 'string' && value.trim() && value.length <= limit) return value;
    valid = false;
    return undefined;
  };
  const texts = (value: Raw, limits: Record<string, number>) =>
    Object.fromEntries(
      Object.entries(limits).flatMap(([key, limit]) => {
        const found = text(value[key], limit);
        return found === undefined ? [] : [[key, found]];
      }),
    );

  if (!isObject(raw)) return null;
  const settings = Object.fromEntries(
    Object.entries(object(raw.settings)).map(([key, field]) => {
      const options = Object.entries(object(object(field).options)).map(([option, label]) => [
        option,
        text(label, 80) ?? '',
      ]);
      return [
        key,
        {
          ...texts(object(field), { label: 80, description: 200 }),
          ...(options.length && { options: Object.fromEntries(options) as Record<string, string> }),
        },
      ];
    }),
  );
  const sizes = Object.entries(object(raw.sizes)).map(([size, label]) => [
    size,
    text(label, 30) ?? '',
  ]);
  const ownErrors: string[] = [];
  const own = parseTexts(raw.texts, '"texts"', ownErrors);
  if (ownErrors.length) valid = false;
  const result = {
    ...texts(raw, { name: 60, description: 200 }),
    settings,
    ...(sizes.length && { sizes: Object.fromEntries(sizes) as Record<string, string> }),
    ...(own && { texts: own }),
  };
  return valid ? result : null;
}

/** The manifest with its texts in the language of Atria, only for showing it. */
export function localizeManifest(
  manifest: PluginManifest,
  language: string = locale().language,
): PluginManifest {
  const { locales = {} } = manifest;
  const tag = matchLanguage(language, Object.keys(locales));
  if (!tag) return manifest;
  const { name, description, settings = {}, sizes: labels = {} } = locales[tag]!;
  const { widget } = manifest;
  return {
    ...manifest,
    name: name ?? manifest.name,
    description: description ?? manifest.description,
    ...(widget?.sizes && {
      widget: {
        ...widget,
        sizes: widget.sizes.map((size) => ({
          ...size,
          label: Object.hasOwn(labels, size.name) ? labels[size.name]! : size.label,
        })),
      },
    }),
    settings: manifest.settings.map((field) => {
      const texts = Object.hasOwn(settings, field.key) ? settings[field.key]! : {};
      const { options: labels = {}, ...rest } = texts;
      if (field.type !== 'select') return { ...field, ...rest };
      const options = field.options.map(({ value, label }) => ({
        value,
        label: Object.hasOwn(labels, value) ? labels[value]! : label,
      }));
      return { ...field, ...rest, options };
    }),
  };
}

function parseSetting(raw: unknown): SettingField | null {
  if (!isObject(raw)) return null;
  const { key, type, label, description } = raw;
  if (typeof key !== 'string' || !SETTING_KEY.test(key)) return null;
  if (typeof label !== 'string' || !label.trim() || label.length > 80) return null;
  const base = {
    key,
    label,
    ...(typeof description === 'string' && { description: description.slice(0, 200) }),
  };

  const build = (): SettingField | null => {
    switch (type) {
      case 'boolean':
        return { ...base, type, default: raw.default as boolean };
      case 'text':
        return { ...base, type, default: raw.default as string };
      case 'number':
        return {
          ...base,
          type,
          default: raw.default as number,
          ...(typeof raw.min === 'number' && { min: raw.min }),
          ...(typeof raw.max === 'number' && { max: raw.max }),
        };
      case 'select': {
        if (!Array.isArray(raw.options)) return null;
        const options = raw.options.filter(
          (option): option is { value: string; label: string } =>
            isObject(option) &&
            typeof option.value === 'string' &&
            typeof option.label === 'string',
        );
        if (options.length !== raw.options.length) return null;
        return { ...base, type, options, default: raw.default as string };
      }
      default:
        return null;
    }
  };
  const field = build();
  return field && isValidValue(field, field.default) ? field : null;
}

/** The longest text a text setting holds. */
export const TEXT_LIMIT = 1000;

/** The number nearest to `value` that the setting allows. */
export const clampToRange = (
  { min = -Infinity, max = Infinity }: { min?: number; max?: number },
  value: number,
) => Math.min(max, Math.max(min, value));

export function isValidValue(field: SettingField, value: unknown): boolean {
  switch (field.type) {
    case 'boolean':
      return typeof value === 'boolean';
    case 'text':
      return typeof value === 'string' && value.length <= TEXT_LIMIT;
    case 'number':
      return (
        typeof value === 'number' &&
        Number.isFinite(value) &&
        value >= (field.min ?? -Infinity) &&
        value <= (field.max ?? Infinity)
      );
    case 'select':
      return field.options.some((option) => option.value === value);
  }
}

/**
 * Combines stored values with the manifest. A value the current manifest no longer accepts falls
 * back to its default, but stays in storage in case a later version accepts it again.
 */
export function resolveConfig(fields: SettingField[], stored: unknown): SettingValues {
  const values = isObject(stored) ? stored : {};
  return Object.fromEntries(
    fields.map((field) => {
      const value = Object.hasOwn(values, field.key) ? values[field.key] : undefined;
      return [field.key, isValidValue(field, value) ? (value as never) : field.default];
    }),
  );
}

/** What `atria.text` needs: the English texts, and those translated into `language`. */
export function textsFor(
  manifest: PluginManifest,
  language: string = locale().language,
): { english: Record<string, PluginText>; translated: Record<string, PluginText> } {
  const { texts = {}, locales = {} } = manifest;
  const tag = matchLanguage(language, Object.keys(locales));
  return { english: texts, translated: (tag && locales[tag]!.texts) || {} };
}
