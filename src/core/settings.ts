import { LANGUAGE_SETTINGS, type LanguageSetting } from './i18n.ts';
import { ENGINE_IDS, isSearchTemplate, type EngineId } from './engines.ts';

export const THEMES = ['system', 'light', 'dark'] as const;
export const BACKGROUND_KINDS = ['default', 'color', 'image'] as const;
export const BACKGROUND_FITS = ['cover', 'contain', 'tile'] as const;
export const MAX_VEIL = 90;

export type Theme = (typeof THEMES)[number];
export type BackgroundKind = (typeof BACKGROUND_KINDS)[number];
export type BackgroundFit = (typeof BACKGROUND_FITS)[number];

export interface BackgroundSettings {
  kind: BackgroundKind;
  /** Used for `color`, and behind an image that does not fill the page. */
  color: string;
  /** Key of the stored image. It changes on every upload so other tabs notice. */
  imageId: string | null;
  /** Average brightness of the image as if it lay on black, 0 to 1. See `measureBrightness`. */
  imageLuminance: number;
  /** How much of the image is opaque, 0 to 1. The color shows through the rest. */
  imageOpacity: number;
  fit: BackgroundFit;
  /** Focal point in percent, as in CSS `background-position`. */
  position: { x: number; y: number };
  /** Strength of the overlay on top of an image, 0 to MAX_VEIL percent. */
  veil: number;
}

export interface Settings {
  version: 1;
  language: LanguageSetting;
  theme: Theme;
  search: { engine: EngineId; customUrl: string; newTab: boolean };
  background: BackgroundSettings;
  interface: { quietSettingsButton: boolean };
}

export const DEFAULT_SETTINGS: Settings = {
  version: 1,
  language: 'auto',
  theme: 'system',
  search: { engine: 'browser', customUrl: '', newTab: false },
  background: {
    kind: 'default',
    color: '#2e4a66',
    imageId: null,
    imageLuminance: 0.5,
    imageOpacity: 1,
    fit: 'cover',
    position: { x: 50, y: 50 },
    veil: 20,
  },
  interface: { quietSettingsButton: false },
};

type Raw = Record<string, unknown>;

const asObject = (value: unknown): Raw =>
  typeof value === 'object' && value !== null && !Array.isArray(value) ? (value as Raw) : {};

const oneOf = <T extends string>(allowed: readonly T[], value: unknown, fallback: T): T =>
  allowed.includes(value as T) ? (value as T) : fallback;

const asBoolean = (value: unknown, fallback: boolean) =>
  typeof value === 'boolean' ? value : fallback;

const inRange = (value: unknown, min: number, max: number, fallback: number) =>
  typeof value === 'number' && Number.isFinite(value)
    ? Math.min(max, Math.max(min, value))
    : fallback;

export const isHexColor = (value: unknown): value is string =>
  typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value);

/**
 * Turns whatever was stored into valid settings. Anything missing or damaged falls back to its
 * default on its own, so one bad field never costs the user the rest of their setup.
 */
export function normalizeSettings(stored: unknown): Settings {
  const d = DEFAULT_SETTINGS;
  const raw = asObject(stored);
  const search = asObject(raw.search);
  const background = asObject(raw.background);
  const position = asObject(background.position);
  const ui = asObject(raw.interface);

  const customUrl = isSearchTemplate(search.customUrl) ? search.customUrl : '';
  const engine = oneOf(ENGINE_IDS, search.engine, d.search.engine);
  const imageId = typeof background.imageId === 'string' ? background.imageId : null;
  const kind = oneOf(BACKGROUND_KINDS, background.kind, d.background.kind);

  return {
    version: 1,
    language: oneOf(LANGUAGE_SETTINGS, raw.language, d.language),
    theme: oneOf(THEMES, raw.theme, d.theme),
    search: {
      engine: engine === 'custom' && !customUrl ? d.search.engine : engine,
      customUrl,
      newTab: asBoolean(search.newTab, d.search.newTab),
    },
    background: {
      kind: kind === 'image' && !imageId ? 'default' : kind,
      color: isHexColor(background.color) ? background.color : d.background.color,
      imageId,
      imageLuminance: inRange(background.imageLuminance, 0, 1, d.background.imageLuminance),
      // Images from before this was measured count as opaque, as they did then.
      imageOpacity: inRange(background.imageOpacity, 0, 1, d.background.imageOpacity),
      fit: oneOf(BACKGROUND_FITS, background.fit, d.background.fit),
      position: {
        x: inRange(position.x, 0, 100, d.background.position.x),
        y: inRange(position.y, 0, 100, d.background.position.y),
      },
      veil: inRange(background.veil, 0, MAX_VEIL, d.background.veil),
    },
    interface: {
      quietSettingsButton: asBoolean(ui.quietSettingsButton, d.interface.quietSettingsButton),
    },
  };
}
