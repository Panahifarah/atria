/**
 * The public plugin API, version 1. This file is the contract: plugins may rely on everything
 * here and on nothing else. See docs/plugin-api.md.
 */
export const API_VERSION = 1;

export const PLACEMENTS = [
  'above-search',
  'below-search',
  'top-left',
  'top-right',
  'bottom-left',
  'bottom-right',
] as const;
export type Placement = (typeof PLACEMENTS)[number];

export const PERMISSIONS = ['network', 'bookmarks', 'links'] as const;
export type Permission = (typeof PERMISSIONS)[number];

/** Personal data a plugin can say it sends, under the names Firefox uses for its own question. */
export const SENT_DATA = ['locationInfo'] as const;
export type SentData = (typeof SENT_DATA)[number];

/** What the open sky, the default background, can show. */
export const SKY_CONDITIONS = [
  'clear',
  'partly',
  'cloudy',
  'fog',
  'rain',
  'snow',
  'storm',
] as const;
export type SkyCondition = (typeof SKY_CONDITIONS)[number];
/** How hard it rains or snows. Other conditions look the same at every intensity. */
export const SKY_INTENSITIES = ['drizzle', 'light', 'moderate', 'heavy'] as const;
export type SkyIntensity = (typeof SKY_INTENSITIES)[number];

interface SettingBase<Type extends string, Value> {
  key: string;
  type: Type;
  label: string;
  description?: string;
  default: Value;
}
export type SettingField =
  | SettingBase<'boolean', boolean>
  | SettingBase<'text', string>
  | (SettingBase<'number', number> & { min?: number; max?: number })
  | (SettingBase<'select', string> & { options: { value: string; label: string }[] });

export type SettingValue = boolean | string | number;
export type SettingValues = Record<string, SettingValue>;

/** The validated contents of `plugin.json`. See docs/plugin-manifest.md. */
export interface PluginManifest {
  id: string;
  name: string;
  version: string;
  apiVersion: number;
  entry: string;
  description: string;
  author: string;
  homepage?: string;
  icon?: string;
  permissions: Permission[];
  /** Origins that `atria.network.fetch` may reach. Requires the `network` permission. */
  hosts: string[];
  /** Personal data the plugin sends to `hosts`. Firefox asks the user about it. */
  sends?: SentData[];
  widget?: {
    placement: Placement;
    /** With sizes, the width of the default one. */
    width: number;
    /** Sizes the user can choose from, in order. Absent or two to four. */
    sizes?: WidgetSize[];
    /** The name of the size a widget has until the user picks another. */
    defaultSize?: string;
    /** Whether the widget offers a compact summary view that the user can toggle. */
    compact?: boolean;
  };
  settings: SettingField[];
  /** The plugin's own texts in English, by key, for `atria.text`. */
  texts?: Record<string, PluginText>;
  /** Translations of the texts above, by language tag such as `fa` or `pt-BR`. */
  locales?: Record<string, ManifestTranslation>;
}

/** The forms that `Intl.PluralRules` chooses between. */
export const PLURAL_FORMS = ['zero', 'one', 'two', 'few', 'many', 'other'] as const;
export type PluralForm = (typeof PLURAL_FORMS)[number];

/**
 * A text, or one for each plural form when it depends on `{count}`. `other` is required, and `zero`
 * is used for 0 in every language. Anything in braces, such as `{name}`, is filled in by `atria.text`.
 */
export type PluginText = string | ({ other: string } & Partial<Record<PluralForm, string>>);

/** A width that a widget offers, under a name that the plugin knows and a label that people see. */
export interface WidgetSize {
  name: string;
  label: string;
  width: number;
}

/** Everything is optional. What is missing stays as it is in the manifest. */
export interface ManifestTranslation {
  name?: string;
  description?: string;
  /** Labels of the widget's sizes, by their name. */
  sizes?: Record<string, string>;
  /** By the key of the setting. `options` maps each value to its label. */
  settings?: Record<
    string,
    { label?: string; description?: string; options?: Record<string, string> }
  >;
  /** The plugin's own texts, by the same keys as `texts` in the manifest. */
  texts?: Record<string, PluginText>;
}

export interface PluginTheme {
  /** Whether the plugin sits on a light or a dark background. */
  scheme: 'light' | 'dark';
  colors: {
    ink: string;
    inkSoft: string;
    surface: string;
    line: string;
    accent: string;
    /** Text and marks on an area filled with `accent`. */
    onAccent: string;
  };
}

export interface Bookmark {
  title: string;
  url: string;
}

export interface NetworkRequest {
  method?: string;
  headers?: Record<string, string>;
  body?: string;
}
export interface NetworkResponse {
  ok: boolean;
  status: number;
  headers: Record<string, string>;
  body: string;
}

export interface AtriaEvents {
  /** The user changed this plugin's settings. Carries all current values. */
  settings: SettingValues;
  theme: PluginTheme;
  /** A stored value changed, in this tab or another one. `value` is undefined after removal. */
  storage: { key: string; value: unknown };
  /** The user chose another of the widget's sizes. Carries its name. */
  size: string;
  /** The user toggled the widget's compact view. */
  compact: boolean;
}

export interface AtriaApi {
  readonly apiVersion: number;
  readonly plugin: { readonly id: string; readonly name: string; readonly version: string };
  /**
   * The user's language as a tag such as `fa` or `en-GB`, for `Intl` and for choosing texts. It
   * stays the same while the plugin runs. Older versions of Atria do not have it.
   */
  readonly language: string;
  /**
   * One of the texts in the manifest's `texts`, in Atria's language, or in English where it has no
   * translation. `values` fill in `{placeholders}`, numbers as `language` writes them; `count` also
   * chooses the plural form. The plugin restarts when the language changes. Older versions of
   * Atria do not have it.
   */
  text(key: string, values?: Record<string, string | number>): string;
  readonly ui: {
    /** Shows the plugin's widget and returns the element to render into. */
    registerWidget(): HTMLElement;
  };
  readonly settings: { get(): SettingValues };
  readonly theme: { get(): PluginTheme };
  /**
   * The widget's current size (from `widget.sizes`, or null without sizes) and whether its compact
   * view is on. Older versions of Atria may not have these properties.
   */
  readonly widget: { readonly size: string | null; readonly compact: boolean };
  /** Private to this plugin. Values must be JSON-serializable. */
  readonly storage: {
    get(key: string): Promise<unknown>;
    set(key: string, value: unknown): Promise<void>;
    remove(key: string): Promise<void>;
    keys(): Promise<string[]>;
  };
  /** Needs the `network` permission. */
  readonly network: { fetch(url: string, request?: NetworkRequest): Promise<NetworkResponse> };
  /** Needs the `bookmarks` permission. */
  readonly bookmarks: { list(): Promise<Bookmark[]> };
  /** Needs the `links` permission, and only works in response to a click or key press. */
  readonly links: { open(url: string, options?: { newTab?: boolean }): Promise<void> };
  /**
   * Draws a condition in the open sky, or takes it away with null. It lasts while the plugin
   * runs and shows only on the default background. Older versions of Atria do not have it.
   */
  readonly sky?: {
    set(
      condition: SkyCondition | null,
      options?: { moving?: boolean; intensity?: SkyIntensity },
    ): Promise<void>;
  };
  /** Subscribes to an event and returns a function that unsubscribes. */
  on<K extends keyof AtriaEvents>(event: K, listener: (data: AtriaEvents[K]) => void): () => void;
}

/** The default export of a plugin's entry module. */
export interface AtriaPlugin {
  activate(atria: AtriaApi): void | Promise<void>;
  /** Called when the plugin is turned off or removed. Not called when the tab closes. */
  deactivate?(): void | Promise<void>;
}
