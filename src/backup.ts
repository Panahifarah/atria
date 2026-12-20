import { t } from './core/i18n.ts';
import { loadImage, prepareImage, putImage, removeImage, replaceImages } from './core/image.ts';
import { normalizeSettings, type Settings } from './core/settings.ts';
import { KEYS, read, replaceAll, update, write } from './core/storage.ts';
import { PLACEMENTS, type Placement, type PluginManifest } from './plugin-api/types.ts';
import { STORAGE_KEY, STORAGE_LIMIT } from './plugins/broker.ts';
import { isValidValue, parseManifest } from './plugins/manifest.ts';
import {
  listInstalled,
  releaseAll,
  type FreePosition,
  type InstalledPlugin,
} from './plugins/registry.ts';
import { STOP_TIMEOUT } from './plugins/runtime.ts';
import { LIMITS, type PluginPackage } from './plugins/sources.ts';

/**
 * One JSON file with everything the user set up. What it must not contain is a permission: a file
 * from somewhere else could claim any, so a restored plugin always has to ask again.
 */
const FORMAT = 'atria-backup';
const VERSION = 1;
export const BACKUP_LIMIT = 64 * 1024 * 1024;

type Values = Record<string, unknown>;

interface RestoredPlugin {
  manifest: PluginManifest;
  icon?: string;
  /** Null for a plugin that comes with Atria. */
  code: string | null;
  enabled: boolean;
  placement?: Placement;
  position?: FreePosition;
  config: Values;
  data: Values;
}

export interface Backup {
  created: Date | null;
  settings: Settings;
  image: Blob | null;
  plugins: RestoredPlugin[];
  /** Names of plugins that this edition or version of Atria cannot run. */
  skipped: string[];
}

export class BackupError extends Error {}

export async function createBackup(): Promise<Blob> {
  const settings = normalizeSettings(await read(KEYS.settings));
  const { imageId } = settings.background;
  const image = imageId ? await loadImage(imageId) : undefined;
  const plugins = (
    await Promise.all(
      (await listInstalled()).map(
        async ({ id, source, manifest, icon, enabled, placement, position }) => ({
          id,
          bundled: source.type === 'bundled',
          enabled,
          placement,
          position,
          config: await read(KEYS.pluginConfig(id)),
          data: await read(KEYS.pluginData(id)),
          // A plugin under development comes back as a copy of the code that ran last.
          ...(source.type !== 'bundled' && {
            manifest,
            icon,
            code: await read(KEYS.pluginCode(id)),
          }),
        }),
      ),
    )
  ).filter((plugin) => plugin.bundled || typeof plugin.code === 'string');
  const content = {
    format: FORMAT,
    version: VERSION,
    created: new Date().toISOString(),
    settings,
    image: image ? await toDataUri(image) : null,
    plugins,
  };
  return new Blob([JSON.stringify(content, null, 2)], { type: 'application/json' });
}

const isObject = (value: unknown): value is Values =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** Checks an untrusted file. Throws before anything is changed if the file is not usable. */
export function parseBackup(text: string, bundled: PluginPackage[]): Backup {
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    throw new BackupError(t('backup.notBackup'));
  }
  if (!isObject(json) || json.format !== FORMAT || typeof json.version !== 'number') {
    throw new BackupError(t('backup.notBackup'));
  }
  if (json.version > VERSION) {
    throw new BackupError(t('backup.newer'));
  }
  if (!Array.isArray(json.plugins)) throw new BackupError(t('backup.listDamaged'));

  const plugins: RestoredPlugin[] = [];
  const skipped: string[] = [];
  const seen = new Set<string>();
  for (const raw of json.plugins as unknown[]) {
    if (!isObject(raw) || typeof raw.id !== 'string' || seen.has(raw.id)) {
      throw new BackupError(t('backup.listDamaged'));
    }
    seen.add(raw.id);
    const plugin = parsePlugin(raw, raw.id, bundled);
    if (plugin) plugins.push(plugin);
    else skipped.push(nameOf(raw, raw.id));
  }

  const created = new Date(typeof json.created === 'string' ? json.created : NaN);
  return {
    created: Number.isNaN(created.getTime()) ? null : created,
    settings: normalizeSettings(json.settings),
    image: json.image === null || json.image === undefined ? null : fromDataUri(json.image),
    plugins,
    skipped,
  };
}

const isPosition = (value: unknown): value is FreePosition =>
  isObject(value) &&
  [value.x, value.y].every((share) => typeof share === 'number' && share >= 0 && share <= 1);

function nameOf(raw: Values, id: string): string {
  const name = isObject(raw.manifest) ? raw.manifest.name : undefined;
  return (typeof name === 'string' ? name : id).slice(0, 60);
}

/** Null when the plugin is fine but cannot run here. */
function parsePlugin(raw: Values, id: string, bundled: PluginPackage[]): RestoredPlugin | null {
  const included = bundled.find(({ manifest }) => manifest.id === id);
  let manifest: PluginManifest;
  let icon: string | undefined;
  let code: string | null = null;

  if (raw.bundled === true) {
    if (!included) return null;
    ({ manifest, icon } = included);
  } else {
    if (globalThis.STORE_EDITION) return null;
    const damaged = new BackupError(t('backup.pluginDamaged', { name: nameOf(raw, id) }));
    const result = parseManifest(raw.manifest);
    if (!result.ok || result.manifest.id !== id || included) throw damaged;
    if (typeof raw.code !== 'string' || raw.code.length > LIMITS.code) throw damaged;
    ({ manifest } = result);
    ({ code } = raw as { code: string });
    if (raw.icon !== undefined) {
      if (typeof raw.icon !== 'string' || !ICON.test(raw.icon)) throw damaged;
      if (raw.icon.length > LIMITS.icon * 1.5) throw damaged;
      ({ icon } = raw as { icon: string });
    }
  }

  const config = isObject(raw.config) ? raw.config : {};
  const data = isObject(raw.data) ? raw.data : {};
  if (
    Object.keys(data).some((key) => !STORAGE_KEY.test(key)) ||
    JSON.stringify(data).length > STORAGE_LIMIT
  ) {
    throw new BackupError(t('backup.dataDamaged', { name: manifest.name }));
  }
  return {
    manifest,
    code,
    enabled: raw.enabled !== false,
    config: Object.fromEntries(
      manifest.settings
        .filter((field) => Object.hasOwn(config, field.key))
        .filter((field) => isValidValue(field, config[field.key]))
        .map(({ key }) => [key, config[key]]),
    ),
    data,
    ...(icon && { icon }),
    ...(PLACEMENTS.includes(raw.placement as Placement) && {
      placement: raw.placement as Placement,
    }),
    ...(isPosition(raw.position) && {
      position: { x: raw.position.x, y: raw.position.y },
    }),
  };
}

/** Replaces everything with the backup. If it cannot be stored, the old setup stays. */
export async function restoreBackup({ settings, image, plugins }: Backup): Promise<void> {
  const prepared = image && (await prepareImage(image));
  const imageId = prepared ? crypto.randomUUID() : null;
  const background = {
    ...settings.background,
    imageId,
    ...(prepared && { imageLuminance: prepared.luminance }),
  };
  const values: Values = {
    // Once more, because an image background without an image has to fall back.
    [KEYS.settings]: normalizeSettings({ ...settings, background }),
    [KEYS.plugins]: plugins.map(toInstalled),
  };
  for (const { manifest, code, config, data } of plugins) {
    if (code !== null) values[KEYS.pluginCode(manifest.id)] = code;
    values[KEYS.pluginConfig(manifest.id)] = config;
    values[KEYS.pluginData(manifest.id)] = data;
  }

  const previous = await listInstalled();
  // Plugins may save once more while they stop. Wait for that, or it would land on top.
  await update(KEYS.plugins, () => []);
  await new Promise((done) => setTimeout(done, STOP_TIMEOUT + 300));
  try {
    if (prepared && imageId) await putImage(imageId, prepared.blob);
    await replaceAll(values);
  } catch (error) {
    try {
      await write(KEYS.plugins, previous);
    } finally {
      if (imageId) {
        await removeImage(imageId).catch((cleanupError: unknown) =>
          console.warn('The new background image could not be removed.', cleanupError),
        );
      }
    }
    throw error;
  }
  // Everything is in place by now, so cleanup failures must not look like a failed restore.
  try {
    await replaceImages(prepared && imageId ? { id: imageId, blob: prepared.blob } : null);
  } catch (error) {
    console.warn('The old background images could not be cleaned up.', error);
  }
  await releaseAll(previous).catch((error: unknown) => console.warn(error));
}

const toInstalled = (plugin: RestoredPlugin): InstalledPlugin => ({
  id: plugin.manifest.id,
  source: { type: plugin.code === null ? 'bundled' : 'folder' },
  enabled: plugin.enabled,
  manifest: plugin.manifest,
  granted: { permissions: [], hosts: [] },
  ...(plugin.icon && { icon: plugin.icon }),
  ...(plugin.placement && { placement: plugin.placement }),
  ...(plugin.position && { position: plugin.position }),
});

const ICON = /^data:image\/(?:svg\+xml|png|webp);base64,[A-Za-z0-9+/]+=*$/;

function toDataUri(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as string);
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}

/** Only unpacks the file. Whether it is an image shows when it is decoded. */
function fromDataUri(value: unknown): Blob {
  const damaged = new BackupError(t('backup.imageDamaged'));
  if (typeof value !== 'string') throw damaged;
  const comma = value.indexOf(',');
  const type = /^data:(image\/[\w.+-]+);base64$/.exec(value.slice(0, Math.max(comma, 0)))?.[1];
  if (!type) throw damaged;
  try {
    const binary = atob(value.slice(comma + 1));
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    return new Blob([bytes], { type });
  } catch {
    throw damaged;
  }
}
