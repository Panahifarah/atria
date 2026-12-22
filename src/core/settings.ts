import { LANGUAGE_SETTINGS, type LanguageSetting } from './i18n.ts';
import { ENGINE_IDS, isSearchTemplate, type EngineId } from './engines.ts';
import {
  BUILTIN_PALETTES,
  normalizeCustomPalettes,
  type BuiltinPalette,
  type CustomPalette,
} from './palettes.ts';

export const THEMES = ['system', 'light', 'dark'] as const;
export const FONT_MODES = ['default', 'system', 'local'] as const;
/** Defined in src/ui/tokens.css, where each is tested for contrast. The first is the default. */
export const PALETTES = BUILTIN_PALETTES;
/** Defined in src/ui/tokens.css, where each is tested for contrast. The first is the default. */
export const ACCENTS = ['indigo', 'teal', 'green', 'amber', 'violet'] as const;
export const BACKGROUND_KINDS = ['default', 'color', 'image'] as const;
export const BACKGROUND_FITS = ['cover', 'contain', 'tile'] as const;
export const MAX_VEIL = 90;
/** How many of the user's own images Atria keeps at once. */
export const MAX_IMAGES = 5;
/** Which image a new tab shows: the first, one for each day, or one for each new tab. */
export const ROTATIONS = ['off', 'daily', 'tab'] as const;

export type Theme = (typeof THEMES)[number];
export type FontMode = (typeof FONT_MODES)[number];
export type Palette = BuiltinPalette | (string & {});
export type Accent = (typeof ACCENTS)[number];
export type BackgroundKind = (typeof BACKGROUND_KINDS)[number];
export type BackgroundFit = (typeof BACKGROUND_FITS)[number];
export type Rotation = (typeof ROTATIONS)[number];

/** One of the user's images, with its own brightness, size and focal point. */
export interface BackgroundImage {
  id: string;
  luminance: number;
  opacity: number;
  fit: BackgroundFit;
  position: { x: number; y: number };
}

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
  /**
   * The images after the first. The first stays in the fields above, as before there were several,
   * so that what older versions stored and read keeps its meaning. See `imagesOf`.
   */
  more: BackgroundImage[];
  rotate: Rotation;
}

export interface FontSettings {
  mode: FontMode;
  /** Name of a locally installed font family when `mode` is `local`. */
  family: string;
}

export interface Settings {
  version: 1;
  language: LanguageSetting;
  theme: Theme;
  palette: Palette;
  customPalettes: CustomPalette[];
  accent: Accent;
  font: FontSettings;
  search: { engine: EngineId; customUrl: string; newTab: boolean };
  background: BackgroundSettings;
  interface: { quietSettingsButton: boolean };
  /** Shown on a new install until it is closed or a plugin is added. Never after an update. */
  welcome: boolean;
  /**
   * The version whose notes were last closed, or the one first installed. Empty for an update from a
   * version before this was stored. See `newsFor`.
   */
  seenVersion: string;
}

export const DEFAULT_SETTINGS: Settings = {
  version: 1,
  language: 'auto',
  theme: 'system',
  palette: 'default',
  customPalettes: [],
  accent: 'indigo',
  font: { mode: 'default', family: '' },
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
    more: [],
    rotate: 'off',
  },
  interface: { quietSettingsButton: false },
  welcome: false,
  seenVersion: '',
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

/** A safe CSS font-family name: printable characters only, no quotes, braces or semicolons. */
export const isFontFamily = (value: unknown): value is string =>
  typeof value === 'string' &&
  value.trim().length > 0 &&
  value.trim().length <= 100 &&
  /^[^"'\\;{}<>()[\]\r\n\t]+$/.test(value.trim());

/**
 * Turns whatever was stored into valid settings. Anything missing or damaged falls back to its
 * default on its own, so one bad field never costs the user the rest of their setup.
 */
export function normalizeSettings(stored: unknown): Settings {
  const d = DEFAULT_SETTINGS;
  const raw = asObject(stored);
  const search = asObject(raw.search);
  const font = asObject(raw.font);
  const background = asObject(raw.background);
  const position = asObject(background.position);
  const ui = asObject(raw.interface);

  const customUrl = isSearchTemplate(search.customUrl) ? search.customUrl : '';
  const engine = oneOf(ENGINE_IDS, search.engine, d.search.engine);
  const imageId = typeof background.imageId === 'string' ? background.imageId : null;
  const kind = oneOf(BACKGROUND_KINDS, background.kind, d.background.kind);

  const customPalettes = normalizeCustomPalettes(raw.customPalettes);
  const rawPalette = typeof raw.palette === 'string' ? raw.palette : d.palette;
  const palette =
    (PALETTES as readonly string[]).includes(rawPalette) ||
    customPalettes.some(({ id }) => id === rawPalette)
      ? rawPalette
      : d.palette;
  const fontFamily = isFontFamily(font.family) ? font.family.trim() : '';
  const rawFontMode = oneOf(FONT_MODES, font.mode, d.font.mode);
  const fontMode = rawFontMode === 'local' && !fontFamily ? d.font.mode : rawFontMode;

  return {
    version: 1,
    language: oneOf(LANGUAGE_SETTINGS, raw.language, d.language),
    theme: oneOf(THEMES, raw.theme, d.theme),
    palette,
    customPalettes,
    accent: oneOf(ACCENTS, raw.accent, d.accent),
    font: { mode: fontMode, family: fontFamily },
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
      more: imageId ? moreImages(background.more, imageId) : [],
      rotate: oneOf(ROTATIONS, background.rotate, d.background.rotate),
    },
    interface: {
      quietSettingsButton: asBoolean(ui.quietSettingsButton, d.interface.quietSettingsButton),
    },
    welcome: asBoolean(raw.welcome, d.welcome),
    seenVersion: /^\d+\.\d+\.\d+$/.test(String(raw.seenVersion)) ? String(raw.seenVersion) : '',
  };
}

/** The images after the first, each checked, without repeats, and no more than the limit. */
function moreImages(value: unknown, first: string): BackgroundImage[] {
  if (!Array.isArray(value)) return [];
  const seen = new Set([first]);
  return value.flatMap((item): BackgroundImage[] => {
    const raw = asObject(item);
    const position = asObject(raw.position);
    if (typeof raw.id !== 'string' || !raw.id || seen.has(raw.id) || seen.size >= MAX_IMAGES) {
      return [];
    }
    seen.add(raw.id);
    return [
      {
        id: raw.id,
        luminance: inRange(raw.luminance, 0, 1, 0.5),
        opacity: inRange(raw.opacity, 0, 1, 1),
        fit: oneOf(BACKGROUND_FITS, raw.fit, 'cover'),
        position: { x: inRange(position.x, 0, 100, 50), y: inRange(position.y, 0, 100, 50) },
      },
    ];
  });
}
