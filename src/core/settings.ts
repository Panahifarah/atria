import { LANGUAGE_SETTINGS, type LanguageSetting } from './i18n.ts';
import { ENGINE_IDS, isSearchTemplate, type EngineId } from './engines.ts';
import { TONES, type Tone } from './tone.ts';

export const THEMES = ['system', 'light', 'dark'] as const;
/** Defined in src/ui/tokens.css, where each is tested for contrast. The first is the default. */
export const ACCENTS = ['indigo', 'teal', 'green', 'amber', 'violet'] as const;
export const BACKGROUND_KINDS = ['default', 'color', 'image'] as const;
export const BACKGROUND_FITS = ['cover', 'contain', 'tile'] as const;
export const MAX_VEIL = 90;
/** How many of the user's own images Atria keeps at once. */
export const MAX_IMAGES = 5;
/** Which image a new tab shows: the first, one for each day, or one for each new tab. */
export const ROTATIONS = ['off', 'daily', 'tab'] as const;

/** How far the open sky's opening moves with the mouse, see src/core/parallax.ts. */
export const PARALLAX_STRENGTHS = ['subtle', 'medium', 'strong'] as const;

export type Theme = (typeof THEMES)[number];
export type Accent = (typeof ACCENTS)[number];
export type BackgroundKind = (typeof BACKGROUND_KINDS)[number];
export type BackgroundFit = (typeof BACKGROUND_FITS)[number];
export type Rotation = (typeof ROTATIONS)[number];
export type ParallaxStrength = (typeof PARALLAX_STRENGTHS)[number];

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
  /** The color of panels and widgets on an image or a color. The open sky is always violet. */
  tone: Tone;
  /** The hue of the custom tone, 0 to 359, kept while another tone is chosen. */
  toneHue: number;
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
  /** Depth for the open sky as the mouse moves. `follow` moves it with the mouse, not against. */
  parallax: { enabled: boolean; strength: ParallaxStrength; follow: boolean };
  /** Lets rain, snow and clouds in the open sky move. */
  animateSky: boolean;
}

export interface Settings {
  version: 1;
  language: LanguageSetting;
  theme: Theme;
  accent: Accent;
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
  accent: 'indigo',
  search: { engine: 'browser', customUrl: '', newTab: false },
  background: {
    kind: 'default',
    tone: 'violet',
    toneHue: 200,
    color: '#2e4a66',
    imageId: null,
    imageLuminance: 0.5,
    imageOpacity: 1,
    fit: 'cover',
    position: { x: 50, y: 50 },
    veil: 20,
    more: [],
    rotate: 'off',
    parallax: { enabled: false, strength: 'medium', follow: false },
    animateSky: false,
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
  const parallax = asObject(background.parallax);
  const ui = asObject(raw.interface);

  const customUrl = isSearchTemplate(search.customUrl) ? search.customUrl : '';
  const engine = oneOf(ENGINE_IDS, search.engine, d.search.engine);
  const imageId = typeof background.imageId === 'string' ? background.imageId : null;
  const kind = oneOf(BACKGROUND_KINDS, background.kind, d.background.kind);

  return {
    version: 1,
    language: oneOf(LANGUAGE_SETTINGS, raw.language, d.language),
    theme: oneOf(THEMES, raw.theme, d.theme),
    accent: oneOf(ACCENTS, raw.accent, d.accent),
    search: {
      engine: engine === 'custom' && !customUrl ? d.search.engine : engine,
      customUrl,
      newTab: asBoolean(search.newTab, d.search.newTab),
    },
    background: {
      kind: kind === 'image' && !imageId ? 'default' : kind,
      tone: oneOf(TONES, background.tone, d.background.tone),
      toneHue: inRange(background.toneHue, 0, 359, d.background.toneHue),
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
      animateSky: asBoolean(background.animateSky, d.background.animateSky),
      parallax: {
        enabled: asBoolean(parallax.enabled, d.background.parallax.enabled),
        strength: oneOf(PARALLAX_STRENGTHS, parallax.strength, d.background.parallax.strength),
        follow: asBoolean(parallax.follow, d.background.parallax.follow),
      },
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
