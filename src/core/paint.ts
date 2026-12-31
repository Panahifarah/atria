import { imagesOf, shownIndex, tabSeed } from './backgrounds.ts';
import {
  ACCENTS,
  BACKGROUND_KINDS,
  isHexColor,
  MAX_IMAGES,
  ROTATIONS,
  THEMES,
  type Settings,
} from './settings.ts';
import { tinted, tintOf, type Tint } from './tone.ts';

export type Scheme = 'light' | 'dark';
export type Phase = 'dawn' | 'day' | 'dusk' | 'night';

/** The few facts that decide how the page looks, small enough to apply before the first paint. */
export interface Paint {
  theme: Settings['theme'];
  /** Missing in what an older version cached, which means the first accent. */
  accent?: Settings['accent'];
  kind: Settings['background']['kind'];
  color: string;
  /** The hue of panels and widgets, or missing for the violet of tokens.css. */
  tint?: Exclude<Tint, null>;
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

export function paintFrom({ theme, accent, background }: Settings): Paint {
  const { kind, color } = background;
  // The color shows through where an image is transparent, so a new color changes the ink too.
  const images = imagesOf(background).map(
    ({ luminance, opacity }) => luminance + (1 - opacity) * hexLuminance(color),
  );
  const luminance =
    kind === 'image' ? (images[0] ?? null) : kind === 'color' ? hexLuminance(color) : null;
  const tint = kind === 'default' ? null : tintOf(background.tone, background.toneHue);
  return {
    ...(tint !== null && { tint }),
    theme,
    accent,
    kind,
    color,
    luminance,
    veil: kind === 'image' ? background.veil / 100 : 0,
    ...(kind === 'image' && images.length > 1 && { images, rotate: background.rotate }),
  };
}

export function hexLuminance(hex: string): number {
  const channel = (start: number) => parseInt(hex.slice(start, start + 2), 16) / 255;
  return 0.2126 * channel(1) + 0.7152 * channel(3) + 0.0722 * channel(5);
}

const linear = (channel: number) =>
  channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;

/** WCAG relative luminance of a #rrggbb color, for comparing the two ground inks. */
export function relativeLuminance(hex: string): number {
  const channel = (start: number) => linear(parseInt(hex.slice(start, start + 2), 16) / 255);
  return 0.2126 * channel(1) + 0.7152 * channel(3) + 0.0722 * channel(5);
}

const contrast = (one: number, other: number) =>
  (Math.max(one, other) + 0.05) / (Math.min(one, other) + 0.05);

/** WCAG contrast between two #rrggbb colors. */
export const contrastOf = (one: string, other: string) =>
  contrast(relativeLuminance(one), relativeLuminance(other));

/** What docs/design.md asks of text, and of accents and other marks. */
export const TEXT_CONTRAST = 4.5;
export const MARK_CONTRAST = 3;

/**
 * The colors in tokens.css for what sits directly on the background, on the light ground and on the
 * dark one. A test keeps these in step.
 */
export const GROUND_COLORS = {
  light: {
    ink: '#25213b',
    inkSoft: '#423d59',
    onAccent: '#ffffff',
    surface: '#ffffff',
    accents: {
      indigo: '#3c4fa8',
      teal: '#00666a',
      green: '#03672d',
      amber: '#7c4d00',
      violet: '#6c3e98',
    },
  },
  dark: {
    ink: '#f4f2fb',
    inkSoft: '#d9d5ea',
    onAccent: '#1c1838',
    surface: '#141028',
    accents: {
      indigo: '#ccd4ff',
      teal: '#a8e3e6',
      green: '#bce3c2',
      amber: '#f1d1ac',
      violet: '#e0cdf7',
    },
  },
} as const satisfies Record<
  Scheme,
  {
    ink: string;
    inkSoft: string;
    onAccent: string;
    /** The color of the surfaces that widgets and menus sit on, without its opacity. */
    surface: string;
    accents: Record<Settings['accent'], string>;
  }
>;

/**
 * The colors in tokens.css for panels and the search bar, which another tone gives its hue. A test
 * keeps these in step.
 */
export const PANEL_COLORS = {
  light: {
    '--ink': '#25213b',
    '--ink-soft': '#5d5875',
    '--surface': '#fbfafd',
    '--surface-sunk': '#eeebf3',
    '--line': '#d6d1e0',
    '--on-accent': '#ffffff',
  },
  dark: {
    '--ink': '#ece9f7',
    '--ink-soft': '#aea8c8',
    '--surface': '#231f3a',
    '--surface-sunk': '#312c4e',
    '--line': '#474066',
    '--on-accent': '#1c1838',
  },
} as const;

/** The ground colors in the tone of the page, with soft ink that reads over any part of a photo. */
export function paletteOf({ tint, kind }: Paint, ground: Scheme) {
  const palette = GROUND_COLORS[ground];
  if (tint === undefined) return palette;
  const surface = tinted(palette.surface, tint);
  const worst = ground === 'light' ? 0 : 255;
  const under = hex(
    channelsOf(surface).map((value) => value * IMAGE_SURFACE + worst * (1 - IMAGE_SURFACE)),
  );
  const away = ground === 'light' ? '#000000' : '#ffffff';
  const soft = tinted(palette.inkSoft, tint);
  return {
    ...palette,
    ink: tinted(palette.ink, tint),
    // A little more than needed, as the surface is rounded again when it is mixed with the photo.
    inkSoft: kind === 'image' ? readableOn(soft, under, TEXT_CONTRAST + 0.1, away) : soft,
    onAccent: tinted(palette.onAccent, tint),
    surface,
  };
}

/** WCAG relative luminance of the two ground inks: dark on the light ground, light on the dark. */
export const GROUND_INK = {
  light: relativeLuminance(GROUND_COLORS.light.ink),
  dark: relativeLuminance(GROUND_COLORS.dark.ink),
} as const;

/**
 * Below this relative luminance white has more contrast than black, above it black. Either reaches
 * at least 4.58:1 on its side, so text on a solid color can always reach 4.5:1.
 */
const BLACK_OR_WHITE = Math.sqrt(1.05 * 0.05) - 0.05;

export const resolveScheme = (theme: Settings['theme'], systemDark: boolean): Scheme =>
  theme === 'system' ? (systemDark ? 'dark' : 'light') : theme;

/**
 * Whether the background, with its overlay, reads as light or dark. Anything placed directly on
 * it takes its ink from this and not from the theme. The overlay is black in dark, white in light.
 * Whichever of the two ground inks has more WCAG contrast against the background is chosen; when
 * one ink passes 4.5:1, the other cannot, so a choice that already passed never changes.
 */
export function resolveGround(paint: Paint, scheme: Scheme): Scheme {
  if (paint.luminance === null) return scheme;
  // A solid color is known exactly, and its colors are fitted to it, see groundColorsFor: the side
  // is the one where black or white can reach 4.5:1. Where one of the two inks already passes, this
  // is the same side.
  if (paint.kind === 'color') {
    return relativeLuminance(paint.color) >= BLACK_OR_WHITE ? 'light' : 'dark';
  }
  // For an image the measured average is an encoded brightness, like a gray, so it is linearized
  // before comparing contrast.
  const background = linear(veiled(paint.luminance, paint.veil, scheme));
  return contrast(background, GROUND_INK.light) >= contrast(background, GROUND_INK.dark)
    ? 'light'
    : 'dark';
}

/** The brightness of an image under its overlay, which is white in light and black in dark. */
const veiled = (luminance: number, veil: number, scheme: Scheme) =>
  luminance * (1 - veil) + (scheme === 'light' ? veil : 0);

/**
 * The overlay an image is shown with: the one chosen, or more where the image's measured brightness
 * would leave the ink, soft ink or accent of what sits straight on it short of 4.5:1 and 3:1. More
 * overlay always moves the image toward one side, so the first share that reads is the least.
 * A brightness is an average, so this cannot promise every part of a photo; text in widgets sits on
 * a surface that can, see IMAGE_SURFACE.
 */
export function veilFor(paint: Paint, scheme: Scheme): number {
  const { luminance } = paint;
  if (paint.kind !== 'image' || luminance === null) return paint.veil;
  const accent = paint.accent ?? ACCENTS[0];
  const reads = (veil: number) => {
    const palette = paletteOf(paint, resolveGround({ ...paint, veil }, scheme));
    const background = linear(veiled(luminance, veil, scheme));
    const against = (color: string) => contrast(background, relativeLuminance(color));
    return (
      against(palette.ink) >= TEXT_CONTRAST &&
      against(palette.inkSoft) >= TEXT_CONTRAST &&
      against(palette.accents[accent]) >= MARK_CONTRAST
    );
  };
  if (reads(paint.veil)) return paint.veil;
  for (let share = Math.ceil(paint.veil * 100); share < 100; share++) {
    if (reads(share / 100)) return share / 100;
  }
  return 1;
}

/**
 * How opaque the surfaces under widget text are on an image. A photo can be black or white anywhere,
 * so this is what keeps ink and soft ink at 4.5:1, and the accent at 3:1, over any part of it, on
 * both grounds. Tests check it. On the sky and on a solid color, the surface of tokens.css passes.
 */
export const IMAGE_SURFACE = 0.68;

const hex = (channels: number[]) =>
  `#${channels.map((value) => Math.round(value).toString(16).padStart(2, '0')).join('')}`;
const channelsOf = (color: string) =>
  [1, 3, 5].map((start) => parseInt(color.slice(start, start + 2), 16));

/**
 * `color`, moved toward `toward` (black or white) only as far as it takes to reach `needed`
 * contrast against `against`. A color that already reaches it comes back unchanged.
 */
export function readableOn(color: string, against: string, needed: number, toward: string): string {
  if (contrastOf(color, against) >= needed) return color;
  const from = channelsOf(color);
  const to = channelsOf(toward);
  const mix = (share: number) => hex(from.map((value, i) => value + (to[i]! - value) * share));
  let low = 0;
  let high = 1;
  for (let step = 0; step < 24; step++) {
    const middle = (low + high) / 2;
    if (contrastOf(mix(middle), against) >= needed) high = middle;
    else low = middle;
  }
  // Rounding to whole channels can land just short, so the next step out is taken if it does.
  let share = high;
  while (contrastOf(mix(share), against) < needed && share < 1)
    share = Math.min(1, share + 1 / 255);
  return mix(share);
}

/** The colors that the background can change from tokens.css. */
export const GROUND_PROPERTIES = [
  '--ground-ink',
  '--ground-ink-soft',
  '--ground-line',
  '--ground-accent',
  '--ground-on-accent',
  '--ground-surface',
] as const;

/** What changes from tokens.css: only colors that would fall short on the background. */
export type GroundColors = Partial<Record<(typeof GROUND_PROPERTIES)[number], string>>;

/**
 * The colors for what sits directly on a solid background color, which the color picker lets be
 * anything. Each one from tokens.css that falls short there is moved toward black or white until
 * it passes: 4.5:1 for ink and soft ink, 3:1 for the accent, and 4.5:1 for text on the accent.
 * Plugins get these too, as their --atria-* colors. On an image, the surfaces under widget text
 * become opaque enough to read over any part of it, see IMAGE_SURFACE. Nothing changes on the sky.
 */
export function groundColorsFor(paint: Paint, ground: Scheme): GroundColors {
  if (paint.kind === 'image') {
    const [r, g, b] = channelsOf(paletteOf(paint, ground).surface);
    return { '--ground-surface': `rgb(${r} ${g} ${b} / ${IMAGE_SURFACE})` };
  }
  if (paint.kind !== 'color') return {};
  const palette = paletteOf(paint, ground);
  const background = paint.color;
  const away = ground === 'light' ? '#000000' : '#ffffff';
  const ink = readableOn(palette.ink, background, TEXT_CONTRAST, away);
  const inkSoft = readableOn(palette.inkSoft, background, TEXT_CONTRAST, away);
  let accent = readableOn(
    palette.accents[paint.accent ?? ACCENTS[0]],
    background,
    MARK_CONTRAST,
    away,
  );
  let onAccent: string = palette.onAccent;
  if (contrastOf(onAccent, accent) < TEXT_CONTRAST) {
    // Text on the accent is the opposite of the accent: moving the accent further from the
    // background moves it away from that text too.
    accent = readableOn(accent, onAccent, TEXT_CONTRAST, away);
    onAccent = readableOn(
      onAccent,
      accent,
      TEXT_CONTRAST,
      ground === 'light' ? '#ffffff' : '#000000',
    );
  }
  const colors: GroundColors = {};
  if (ink !== palette.ink) {
    const [r, g, b] = channelsOf(ink);
    colors['--ground-ink'] = ink;
    colors['--ground-line'] = `rgb(${r} ${g} ${b} / ${ground === 'light' ? 0.22 : 0.24})`;
  }
  if (inkSoft !== palette.inkSoft) colors['--ground-ink-soft'] = inkSoft;
  if (accent !== palette.accents[paint.accent ?? ACCENTS[0]]) colors['--ground-accent'] = accent;
  if (onAccent !== palette.onAccent) colors['--ground-on-accent'] = onAccent;
  return colors;
}

export function phaseAt(hour: number): Phase {
  if (hour >= 5 && hour < 8) return 'dawn';
  if (hour >= 8 && hour < 17) return 'day';
  if (hour >= 17 && hour < 21) return 'dusk';
  return 'night';
}

let previewedHour: number | null = null;

const shownPhase = () => phaseAt(previewedHour ?? new Date().getHours());

/** Debug mode only: the sky of another hour, or of the clock again with null. */
export function previewHour(hour: number | null): void {
  previewedHour = hour;
  document.documentElement.dataset.phase = shownPhase();
}

/** Every ground color in another tone, which tokens.css does not have. */
function tonedGround(paint: Paint, ground: Scheme): GroundColors {
  if (paint.tint === undefined) return {};
  const { ink, inkSoft, onAccent, surface } = paletteOf(paint, ground);
  const see = (color: string, share: number) => `rgb(${channelsOf(color).join(' ')} / ${share})`;
  return {
    '--ground-ink': ink,
    '--ground-ink-soft': inkSoft,
    '--ground-on-accent': onAccent,
    '--ground-surface': see(surface, ground === 'light' ? 0.55 : 0.45),
    '--ground-line': see(ink, ground === 'light' ? 0.22 : 0.24),
  };
}

export function applyPaint(paint: Paint): void {
  const root = document.documentElement;
  const scheme = resolveScheme(paint.theme, matchMedia('(prefers-color-scheme: dark)').matches);
  const shown = { ...paint, luminance: shownLuminance(paint) };
  const veil = veilFor(shown, scheme);
  const ground = resolveGround({ ...shown, veil }, scheme);
  root.style.setProperty('--veil-opacity', String(veil));
  root.dataset.scheme = scheme;
  root.dataset.ground = ground;
  const { tint } = paint;
  for (const [property, value] of Object.entries(PANEL_COLORS[scheme])) {
    if (tint === undefined) root.style.removeProperty(property);
    else root.style.setProperty(property, tinted(value, tint));
  }
  const colors = { ...tonedGround(paint, ground), ...groundColorsFor(paint, ground) };
  for (const property of GROUND_PROPERTIES) {
    const value = colors[property];
    if (value) root.style.setProperty(property, value);
    else root.style.removeProperty(property);
  }
  root.dataset.background = paint.kind;
  root.dataset.accent = paint.accent ?? ACCENTS[0];
  root.dataset.phase = shownPhase();
  root.style.setProperty('--background-color', paint.color);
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

/** Anyone can write to localStorage, an older version or a broken one included, so it is checked. */
function isPaint(value: unknown): value is Paint {
  if (typeof value !== 'object' || value === null) return false;
  const paint = value as Record<string, unknown>;
  return (
    THEMES.includes(paint.theme as Paint['theme']) &&
    (paint.accent === undefined || ACCENTS.includes(paint.accent as Settings['accent'])) &&
    BACKGROUND_KINDS.includes(paint.kind as Paint['kind']) &&
    isHexColor(paint.color) &&
    (paint.tint === undefined ||
      paint.tint === 'gray' ||
      (typeof paint.tint === 'number' && paint.tint >= 0 && paint.tint < 360)) &&
    (paint.luminance === null || isShare(paint.luminance)) &&
    isShare(paint.veil) &&
    (paint.images === undefined ||
      (Array.isArray(paint.images) &&
        paint.images.length <= MAX_IMAGES &&
        paint.images.every(isShare) &&
        ROTATIONS.includes(paint.rotate as Settings['background']['rotate'])))
  );
}
