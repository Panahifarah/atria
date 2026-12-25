import { loadImage } from './image.ts';
import { normalizeSettings } from './settings.ts';
import { formatOf, locale } from './i18n.ts';
import { KEYS } from './storage.ts';

/** What one plugin may store, measured as `dataSize` measures it. */
export const STORAGE_LIMIT = 1024 * 1024;
/** From here on a plugin's options warn that its storage is filling up. */
export const NEARLY_FULL = 0.8;
/** Less than this left and the next save will most likely not fit. */
const FULL_MARGIN = 1024;

/** The size the 1 MB limit is checked against: the stored value as JSON. */
export const dataSize = (value: unknown): number =>
  value === undefined ? 0 : (JSON.stringify(value)?.length ?? 0);

export type Fullness = 'fine' | 'nearly' | 'full';

export function fullnessOf(size: number, limit = STORAGE_LIMIT): Fullness {
  if (size > limit - FULL_MARGIN) return 'full';
  return size >= limit * NEARLY_FULL ? 'nearly' : 'fine';
}

export interface Usage {
  /** Settings, the list of plugins, their options and the sites they contacted. */
  settings: number;
  /** The background images, which IndexedDB keeps apart from the rest. */
  image: number;
  code: number;
  data: number;
  /** What extension storage holds: everything but the image. */
  stored: number;
  /** How much extension storage the browser allows, where it says. */
  quota: number | null;
}

/**
 * Measures each stored value as Chromium's `getBytesInUse` does, key and JSON together, so the
 * numbers are the same in every browser.
 */
export function measure(values: Record<string, unknown>, image: number): Usage {
  const usage: Usage = { settings: 0, image, code: 0, data: 0, stored: 0, quota: null };
  for (const [key, value] of Object.entries(values)) {
    const size = key.length + dataSize(value);
    usage.stored += size;
    if (key.startsWith(KEYS.pluginCode(''))) usage.code += size;
    else if (key.startsWith(KEYS.pluginData(''))) usage.data += size;
    else usage.settings += size;
  }
  return usage;
}

export async function readUsage(): Promise<Usage> {
  const values: Record<string, unknown> = await chrome.storage.local.get(null);
  const { imageId, more } = normalizeSettings(values[KEYS.settings]).background;
  const ids = imageId ? [imageId, ...more.map(({ id }) => id)] : [];
  const sizes = await Promise.all(ids.map(async (id) => (await loadImage(id))?.size ?? 0));
  const image = sizes.reduce((sum, size) => sum + size, 0);
  // Chromium's 10 MB. Firefox gives no number.
  const quota = (chrome.storage.local as { QUOTA_BYTES?: unknown }).QUOTA_BYTES;
  return { ...measure(values, image), quota: typeof quota === 'number' ? quota : null };
}

/**
 * Whole kilobytes, rounded up so that a little is never 0. From 1000 KB on, megabytes with one
 * decimal, so that a full megabyte never reads as 1,024 KB.
 */
export function formatSize(bytes: number): string {
  const language = formatOf(locale().language);
  if (bytes < 1000 * 1024) {
    const format = new Intl.NumberFormat(language, { style: 'unit', unit: 'kilobyte' });
    return format.format(Math.ceil(bytes / 1024));
  }
  const format = new Intl.NumberFormat(language, {
    style: 'unit',
    unit: 'megabyte',
    maximumFractionDigits: 1,
  });
  return format.format(Math.round((bytes / 1024 / 1024) * 10) / 10);
}
