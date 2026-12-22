import { t } from './i18n.ts';

/**
 * User-imported color palettes. Each file is a self-contained JSON document with light and dark
 * color tokens, validated strictly as hex colors before anything is stored or applied.
 */
export const PALETTE_FORMAT = 'atria-palette';
export const PALETTE_VERSION = 1;
export const PALETTE_FILE_LIMIT = 64 * 1024;
export const MAX_CUSTOM_PALETTES = 20;

export const BUILTIN_PALETTES = ['default', 'winter', 'spring', 'summer'] as const;
export type BuiltinPalette = (typeof BUILTIN_PALETTES)[number];

export interface PaletteWalls {
  top: string;
  right: string;
  bottom: string;
  left: string;
}

export interface PaletteSky {
  day: [string, string];
  dawn: [string, string];
  dusk: [string, string];
  night: [string, string];
}

export interface PaletteColors {
  ink: string;
  inkSoft: string;
  surface: string;
  surfaceSunk: string;
  line: string;
  onAccent: string;
  groundInk: string;
  groundInkSoft: string;
  groundOnAccent: string;
  walls: PaletteWalls;
  sky: PaletteSky;
}

export interface CustomPalette {
  id: string;
  name: string;
  light: PaletteColors;
  dark: PaletteColors;
}

export class PaletteError extends Error {}

const PALETTE_ID = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const HEX_COLOR = /^#[0-9a-f]{6}$/i;

type Raw = Record<string, unknown>;
const isObject = (value: unknown): value is Raw =>
  typeof value === 'object' && value !== null && !Array.isArray(value);
const isHex = (value: unknown): value is string =>
  typeof value === 'string' && HEX_COLOR.test(value);

const normalizeHex = (value: unknown): string | null => (isHex(value) ? value.toLowerCase() : null);

function parsePair(value: unknown): [string, string] | null {
  if (!Array.isArray(value) || value.length !== 2) return null;
  const high = normalizeHex(value[0]);
  const low = normalizeHex(value[1]);
  return high && low ? [high, low] : null;
}

function parsePaletteColors(value: unknown): PaletteColors | null {
  if (!isObject(value) || !isObject(value.walls) || !isObject(value.sky)) return null;
  const ink = normalizeHex(value.ink);
  const inkSoft = normalizeHex(value.inkSoft);
  const surface = normalizeHex(value.surface);
  const surfaceSunk = normalizeHex(value.surfaceSunk);
  const line = normalizeHex(value.line);
  const onAccent = normalizeHex(value.onAccent);
  const groundInk = normalizeHex(value.groundInk);
  const groundInkSoft = normalizeHex(value.groundInkSoft);
  const groundOnAccent = normalizeHex(value.groundOnAccent);
  const top = normalizeHex(value.walls.top);
  const right = normalizeHex(value.walls.right);
  const bottom = normalizeHex(value.walls.bottom);
  const left = normalizeHex(value.walls.left);
  const day = parsePair(value.sky.day);
  const dawn = parsePair(value.sky.dawn);
  const dusk = parsePair(value.sky.dusk);
  const night = parsePair(value.sky.night);
  if (
    !ink ||
    !inkSoft ||
    !surface ||
    !surfaceSunk ||
    !line ||
    !onAccent ||
    !groundInk ||
    !groundInkSoft ||
    !groundOnAccent ||
    !top ||
    !right ||
    !bottom ||
    !left ||
    !day ||
    !dawn ||
    !dusk ||
    !night
  ) {
    return null;
  }
  return {
    ink,
    inkSoft,
    surface,
    surfaceSunk,
    line,
    onAccent,
    groundInk,
    groundInkSoft,
    groundOnAccent,
    walls: { top, right, bottom, left },
    sky: { day, dawn, dusk, night },
  };
}

/** Validates a stored or untrusted custom palette object. Returns null if damaged. */
export function normalizeCustomPalette(raw: unknown): CustomPalette | null {
  if (!isObject(raw)) return null;
  const id = typeof raw.id === 'string' ? raw.id.trim().toLowerCase() : '';
  const name = typeof raw.name === 'string' ? raw.name.trim() : '';
  if (!id || id.length > 40 || !PALETTE_ID.test(id)) return null;
  if ((BUILTIN_PALETTES as readonly string[]).includes(id)) return null;
  if (!name || name.length > 40) return null;
  const light = parsePaletteColors(raw.light);
  const dark = parsePaletteColors(raw.dark);
  if (!light || !dark) return null;
  return { id, name, light, dark };
}

/** Normalizes a list of stored custom palettes, dropping damaged or duplicate entries. */
export function normalizeCustomPalettes(stored: unknown): CustomPalette[] {
  if (!Array.isArray(stored)) return [];
  const result: CustomPalette[] = [];
  const seen = new Set<string>();
  for (const item of stored) {
    const palette = normalizeCustomPalette(item);
    if (!palette || seen.has(palette.id)) continue;
    seen.add(palette.id);
    result.push(palette);
    if (result.length >= MAX_CUSTOM_PALETTES) break;
  }
  return result;
}

/** Parses and validates an untrusted `.json` palette file. Throws PaletteError on any issue. */
export function parsePaletteFile(text: string): CustomPalette {
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    throw new PaletteError(t('palette.notPalette'));
  }
  if (!isObject(json) || json.format !== PALETTE_FORMAT || typeof json.version !== 'number') {
    throw new PaletteError(t('palette.notPalette'));
  }
  if (json.version > PALETTE_VERSION) {
    throw new PaletteError(t('palette.newer'));
  }
  const id = typeof json.id === 'string' ? json.id.trim().toLowerCase() : '';
  if ((BUILTIN_PALETTES as readonly string[]).includes(id)) {
    throw new PaletteError(t('palette.idReserved', { id }));
  }
  const palette = normalizeCustomPalette(json);
  if (!palette) {
    throw new PaletteError(t('palette.damaged'));
  }
  return palette;
}

/** Serializes a palette as a portable JSON file. */
export function createPaletteFile(palette: CustomPalette): Blob {
  const content = {
    format: PALETTE_FORMAT,
    version: PALETTE_VERSION,
    ...palette,
  };
  return new Blob([JSON.stringify(content, null, 2)], { type: 'application/json' });
}

/** Translucent `rgb(r g b / a)` derived from a validated `#rrggbb` color. */
export function hexAlpha(hex: string, alpha: number): string {
  const r = parseInt(hex.slice(1, 3), 16);
  const g = parseInt(hex.slice(3, 5), 16);
  const b = parseInt(hex.slice(5, 7), 16);
  return `rgb(${r} ${g} ${b} / ${alpha})`;
}

/** CSS custom properties written on `:root` when a custom palette is active. */
export const CUSTOM_PALETTE_PROPS = [
  '--ink',
  '--ink-soft',
  '--surface',
  '--surface-sunk',
  '--line',
  '--on-accent',
  '--ground-ink',
  '--ground-ink-soft',
  '--ground-surface',
  '--ground-line',
  '--ground-on-accent',
  '--wall-top',
  '--wall-right',
  '--wall-bottom',
  '--wall-left',
  '--sky-high',
  '--sky-low',
] as const;
