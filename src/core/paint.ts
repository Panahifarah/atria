import { imagesOf, shownIndex, tabSeed } from './backgrounds.ts';
import {
  CUSTOM_PALETTE_PROPS,
  hexAlpha,
  normalizeCustomPalette,
  type CustomPalette,
} from './palettes.ts';
import {
  ACCENTS,
  BACKGROUND_KINDS,
  FONT_MODES,
  isFontFamily,
  isHexColor,
  MAX_IMAGES,
  PALETTES,
  ROTATIONS,
  THEMES,
  type FontSettings,
  type Settings,
} from './settings.ts';

export type Scheme = 'light' | 'dark';
export type Phase = 'dawn' | 'day' | 'dusk' | 'night';

/** The few facts that decide how the page looks, small enough to apply before the first paint. */
export interface Paint {
  theme: Settings['theme'];
  /** Missing in what an older version cached, which means the first palette. */
  palette?: Settings['palette'];
  /** Present only when `palette` is a user-imported custom palette, for first-paint rendering. */
  customPalette?: CustomPalette;
  /** Missing in what an older version cached, which means the first accent. */
  accent?: Settings['accent'];
  /** Missing in what an older version cached, which means the bundled default font. */
  font?: FontSettings;
  kind: Settings['background']['kind'];
  color: string;
  /** Brightness of the background on its own, or null when it follows the theme. */
  luminance: number | null;
  veil: number;
  /**
   * With several images, the brightness of each and how one is chosen, so that a new tab knows the
   * ink of the image it is about to show. `luminance` is then that of the first. Missing otherwise.
   */
  images?: number[];
  rotate?: Settings['background']['rotate'];
}

const CACHE_KEY = 'atria:paint';

export function paintFrom({
  theme,
  palette,
  customPalettes,
  accent,
  font,
  background,
}: Settings): Paint {
  const { kind, color } = background;
  // The color shows through where an image is transparent, so a new color changes the ink too.
  const images = imagesOf(background).map(
    ({ luminance, opacity }) => luminance + (1 - opacity) * hexLuminance(color),
  );
  const luminance =
    kind === 'image' ? (images[0] ?? null) : kind === 'color' ? hexLuminance(color) : null;
  const customPalette = customPalettes.find(({ id }) => id === palette);
  return {
    theme,
    palette,
    ...(customPalette && { customPalette }),
    accent,
    ...(font.mode !== 'default' && { font }),
    kind,
    color,
    luminance,
    veil: kind === 'image' ? background.veil / 100 : 0,
    ...(kind === 'image' && images.length > 1 && { images, rotate: background.rotate }),
  };
}

/** CSS `--atria-font` value for a chosen font setting, or null for the bundled default. */
export function fontStack(font: FontSettings | undefined): string | null {
  if (!font || font.mode === 'default') return null;
  if (font.mode === 'system') return 'system-ui, sans-serif';
  if (font.mode === 'local' && isFontFamily(font.family)) {
    return `"${font.family.trim()}", 'Jost', 'Vazirmatn', system-ui, sans-serif`;
  }
  return null;
}

export function hexLuminance(hex: string): number {
  const channel = (start: number) => parseInt(hex.slice(start, start + 2), 16) / 255;
  return 0.2126 * channel(1) + 0.7152 * channel(3) + 0.0722 * channel(5);
}

export const resolveScheme = (theme: Settings['theme'], systemDark: boolean): Scheme =>
  theme === 'system' ? (systemDark ? 'dark' : 'light') : theme;

/**
 * Whether the background, with its overlay, reads as light or dark. Anything placed directly on
 * it takes its ink from this and not from the theme. The overlay is black in dark, white in light.
 */
export function resolveGround(paint: Paint, scheme: Scheme): Scheme {
  if (paint.luminance === null) return scheme;
  const veiled = paint.luminance * (1 - paint.veil) + (scheme === 'light' ? paint.veil : 0);
  return veiled > 0.5 ? 'light' : 'dark';
}

export function phaseAt(hour: number): Phase {
  if (hour >= 5 && hour < 8) return 'dawn';
  if (hour >= 8 && hour < 17) return 'day';
  if (hour >= 17 && hour < 21) return 'dusk';
  return 'night';
}

export function applyPaint(paint: Paint): void {
  const root = document.documentElement;
  const scheme = resolveScheme(paint.theme, matchMedia('(prefers-color-scheme: dark)').matches);
  const ground = resolveGround({ ...paint, luminance: shownLuminance(paint) }, scheme);
  const phase = phaseAt(new Date().getHours());
  root.dataset.scheme = scheme;
  root.dataset.ground = ground;
  root.dataset.background = paint.kind;
  root.dataset.accent = paint.accent ?? ACCENTS[0];
  root.dataset.phase = phase;
  root.style.setProperty('--background-color', paint.color);

  const stack = fontStack(paint.font);
  if (stack) root.style.setProperty('--atria-font', stack);
  else root.style.removeProperty('--atria-font');

  if (paint.customPalette && paint.customPalette.id === paint.palette) {
    root.dataset.palette = paint.palette;
    applyCustomPalette(root.style, paint.customPalette, scheme, ground, phase);
  } else {
    for (const prop of CUSTOM_PALETTE_PROPS) root.style.removeProperty(prop);
    root.dataset.palette = (PALETTES as readonly string[]).includes(paint.palette ?? '')
      ? paint.palette!
      : PALETTES[0];
  }
}

function applyCustomPalette(
  style: CSSStyleDeclaration,
  palette: CustomPalette,
  scheme: Scheme,
  ground: Scheme,
  phase: Phase,
): void {
  const s = palette[scheme];
  const g = palette[ground];
  const [skyHigh, skyLow] = s.sky[phase];
  style.setProperty('--ink', s.ink);
  style.setProperty('--ink-soft', s.inkSoft);
  style.setProperty('--surface', s.surface);
  style.setProperty('--surface-sunk', s.surfaceSunk);
  style.setProperty('--line', s.line);
  style.setProperty('--on-accent', s.onAccent);
  style.setProperty('--wall-top', s.walls.top);
  style.setProperty('--wall-right', s.walls.right);
  style.setProperty('--wall-bottom', s.walls.bottom);
  style.setProperty('--wall-left', s.walls.left);
  style.setProperty('--sky-high', skyHigh);
  style.setProperty('--sky-low', skyLow);
  style.setProperty('--ground-ink', g.groundInk);
  style.setProperty('--ground-ink-soft', g.groundInkSoft);
  style.setProperty('--ground-surface', hexAlpha(g.surface, ground === 'dark' ? 0.5 : 0.62));
  style.setProperty('--ground-line', hexAlpha(g.groundInk, ground === 'dark' ? 0.24 : 0.22));
  style.setProperty('--ground-on-accent', g.groundOnAccent);
}

/** The brightness of the image this tab shows, which may change at midnight. */
function shownLuminance({ luminance, images, rotate }: Paint): number | null {
  if (!images || !rotate) return luminance;
  return images[shownIndex(rotate, images.length, Date.now(), tabSeed())] ?? luminance;
}

/** localStorage is the only store that can be read before the first paint. */
export function cachePaint(paint: Paint): void {
  localStorage.setItem(CACHE_KEY, JSON.stringify(paint));
}

/** The look of the last visit, or null when there is none or it is damaged. */
export function cachedPaint(): Paint | null {
  let cached: unknown;
  try {
    cached = JSON.parse(localStorage.getItem(CACHE_KEY) ?? 'null');
  } catch {
    return null;
  }
  return isPaint(cached) ? cached : null;
}

const isShare = (value: unknown) => typeof value === 'number' && value >= 0 && value <= 1;

function isValidPalettePaint(paint: Record<string, unknown>): boolean {
  if (paint.palette === undefined) return paint.customPalette === undefined;
  if (typeof paint.palette !== 'string') return false;
  if ((PALETTES as readonly string[]).includes(paint.palette)) {
    return paint.customPalette === undefined;
  }
  const custom = normalizeCustomPalette(paint.customPalette);
  return custom !== null && custom.id === paint.palette;
}

function isValidFontPaint(font: unknown): boolean {
  if (font === undefined) return true;
  if (typeof font !== 'object' || font === null || Array.isArray(font)) return false;
  const { mode, family } = font as Record<string, unknown>;
  if (!FONT_MODES.includes(mode as FontSettings['mode'])) return false;
  if (mode === 'local') return isFontFamily(family);
  return family === '' || family === undefined || isFontFamily(family);
}

/** Anyone can write to localStorage, an older version or a broken one included, so it is checked. */
function isPaint(value: unknown): value is Paint {
  if (typeof value !== 'object' || value === null) return false;
  const paint = value as Record<string, unknown>;
  return (
    THEMES.includes(paint.theme as Paint['theme']) &&
    isValidPalettePaint(paint) &&
    (paint.accent === undefined || ACCENTS.includes(paint.accent as Settings['accent'])) &&
    isValidFontPaint(paint.font) &&
    BACKGROUND_KINDS.includes(paint.kind as Paint['kind']) &&
    isHexColor(paint.color) &&
    (paint.luminance === null || isShare(paint.luminance)) &&
    isShare(paint.veil) &&
    (paint.images === undefined ||
      (Array.isArray(paint.images) &&
        paint.images.length <= MAX_IMAGES &&
        paint.images.every(isShare) &&
        ROTATIONS.includes(paint.rotate as Settings['background']['rotate'])))
  );
}
