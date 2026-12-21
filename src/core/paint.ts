import type { Settings } from './settings.ts';

export type Scheme = 'light' | 'dark';
export type Phase = 'dawn' | 'day' | 'dusk' | 'night';

/** The few facts that decide how the page looks, small enough to apply before the first paint. */
export interface Paint {
  theme: Settings['theme'];
  kind: Settings['background']['kind'];
  color: string;
  /** Brightness of the background on its own, or null when it follows the theme. */
  luminance: number | null;
  veil: number;
}

const CACHE_KEY = 'atria:paint';

export function paintFrom({ theme, background }: Settings): Paint {
  const { kind, color, imageLuminance, imageOpacity } = background;
  // The color shows through where the image is transparent, so a new color changes the ink too.
  const behind = (1 - imageOpacity) * hexLuminance(color);
  const luminance =
    kind === 'image' ? imageLuminance + behind : kind === 'color' ? hexLuminance(color) : null;
  return { theme, kind, color, luminance, veil: kind === 'image' ? background.veil / 100 : 0 };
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
  root.dataset.scheme = scheme;
  root.dataset.ground = resolveGround(paint, scheme);
  root.dataset.background = paint.kind;
  root.dataset.phase = phaseAt(new Date().getHours());
  root.style.setProperty('--background-color', paint.color);
}

/** localStorage is the only store that can be read before the first paint. */
export function cachePaint(paint: Paint): void {
  localStorage.setItem(CACHE_KEY, JSON.stringify(paint));
}

export function cachedPaint(): Paint | null {
  try {
    return JSON.parse(localStorage.getItem(CACHE_KEY) ?? 'null') as Paint | null;
  } catch {
    return null;
  }
}
