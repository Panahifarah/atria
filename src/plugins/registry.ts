import { t } from '../core/i18n.ts';
import { sameJson } from '../core/json.ts';
import { KEYS, read, remove, update, write } from '../core/storage.ts';
import type { Placement, PluginManifest, SettingValue } from '../plugin-api/types.ts';
import { grantFor, isCovered, releaseBrowserPermissions, type Grant } from './permissions.ts';
import {
  readBundledPackage,
  readPackage,
  urlReader,
  type PluginPackage,
  type PluginSource,
} from './sources.ts';

/** One installed plugin. Its code, settings and data are stored under their own keys. */
export interface InstalledPlugin {
  id: string;
  source: PluginSource;
  enabled: boolean;
  manifest: PluginManifest;
  icon?: string;
  granted: Grant;
  /** Set once the user moves the widget. Otherwise the manifest decides. */
  placement?: Placement;
  /** Set instead when the user put the widget somewhere else on the page. */
  position?: FreePosition;
}

/** From 0 to 1, as shares of the space the widget leaves free. 1 is all the way right or down. */
export interface FreePosition {
  x: number;
  y: number;
}

const asList = (value: unknown) => (Array.isArray(value) ? (value as InstalledPlugin[]) : []);

export const listInstalled = async () => asList(await read(KEYS.plugins));

const updateList = (change: (plugins: InstalledPlugin[]) => InstalledPlugin[]) =>
  update(KEYS.plugins, (current) => change(asList(current)));

const patch = (id: string, values: Partial<InstalledPlugin>) =>
  updateList((plugins) =>
    plugins.map((plugin) => (plugin.id === id ? { ...plugin, ...values } : plugin)),
  );

/**
 * Adds a plugin, or replaces the installed one with the same id. Replacing keeps its settings,
 * data and placement. Call it only after the user has reviewed the permissions.
 */
export async function install(pkg: PluginPackage, source: PluginSource): Promise<void> {
  const { manifest, icon } = pkg;
  if (source.type !== 'bundled') await write(KEYS.pluginCode(manifest.id), pkg.code);
  const granted = grantFor(manifest);
  let previous: InstalledPlugin | undefined;
  const plugins = await updateList((current) => {
    previous = current.find((plugin) => plugin.id === manifest.id);
    const next: InstalledPlugin = {
      id: manifest.id,
      source,
      enabled: true,
      manifest,
      granted,
      ...(icon && { icon }),
      ...(previous?.placement && { placement: previous.placement }),
      ...(previous?.position && { position: previous.position }),
    };
    return previous
      ? current.map((plugin) => (plugin === previous ? next : plugin))
      : [...current, next];
  });
  if (previous) await releaseBrowserPermissions(accessOf(previous), plugins.map(accessOf));
}

export const setEnabled = (id: string, enabled: boolean) => patch(id, { enabled });

/** Moves the widget to one of the fixed places. */
export const setPlacement = (id: string, placement: Placement) =>
  updateList((plugins) =>
    plugins.map((plugin) => {
      if (plugin.id !== id) return plugin;
      const { position: _position, ...rest } = plugin;
      return { ...rest, placement };
    }),
  );

/** Moves the widget anywhere. Its fixed place stays stored for versions that only know those. */
export const setPosition = (id: string, position: FreePosition) => patch(id, { position });

/** Changes a plugin's place in the list, which is also the order of the widgets. */
export const move = (id: string, index: number) =>
  updateList((plugins) => {
    const plugin = plugins.find((each) => each.id === id);
    if (!plugin) return plugins;
    return plugins.filter((each) => each !== plugin).toSpliced(index, 0, plugin);
  });

/** Removes the plugin together with everything it stored. */
export async function uninstall(id: string): Promise<void> {
  let removed: InstalledPlugin | undefined;
  const plugins = await updateList((current) => {
    removed = current.find((plugin) => plugin.id === id);
    return current.filter((plugin) => plugin.id !== id);
  });
  await remove(KEYS.pluginCode(id), KEYS.pluginConfig(id), KEYS.pluginData(id));
  if (removed) await releaseBrowserPermissions(accessOf(removed), plugins.map(accessOf));
}

/** Gives back the browser access of plugins that are all gone from the list. */
export async function releaseAll(removed: InstalledPlugin[]): Promise<void> {
  for (const plugin of removed) await releaseBrowserPermissions(accessOf(plugin), []);
}

/** Browser access the plugin relies on, including the server a development plugin loads from. */
const accessOf = ({ granted, source }: InstalledPlugin): Grant =>
  source.type === 'development'
    ? { ...granted, hosts: [...granted.hosts, new URL(source.url).origin] }
    : granted;

export const setConfigValue = (id: string, key: string, value: SettingValue) =>
  update(KEYS.pluginConfig(id), (current) => ({
    ...(current as object | undefined),
    [key]: value,
  }));

export interface LoadedPlugin extends PluginPackage {
  /** False when this version wants more than the user agreed to. It must not run until then. */
  approved: boolean;
}

/** Reads the current code and manifest of an installed plugin. */
export async function load(plugin: InstalledPlugin): Promise<LoadedPlugin> {
  const pkg = await loadPackage(plugin);
  if (pkg.manifest.id !== plugin.id) {
    throw new Error(t('failure.idChanged', { id: pkg.manifest.id }));
  }
  // Bundled plugins change with Atria itself and development plugins change at any time.
  if (!sameJson(pkg.manifest, plugin.manifest) || pkg.icon !== plugin.icon) {
    await patch(plugin.id, { manifest: pkg.manifest, icon: pkg.icon });
  }
  return { ...pkg, approved: isCovered(pkg.manifest, plugin.granted) };
}

async function loadPackage(plugin: InstalledPlugin): Promise<PluginPackage> {
  const { id, source, manifest, icon } = plugin;
  if (source.type === 'bundled') return readBundledPackage(id);
  if (globalThis.STORE_EDITION) throw new Error(t('failure.edition'));

  const stored = await read(KEYS.pluginCode(id));
  if (source.type === 'development') {
    try {
      const pkg = await readPackage(urlReader(source.url));
      if (pkg.code !== stored) await write(KEYS.pluginCode(id), pkg.code);
      return pkg;
    } catch (error) {
      // A TypeError from fetch means the server is not running: keep the last version working.
      if (!(error instanceof TypeError)) throw error;
    }
  }
  if (typeof stored !== 'string') throw new Error(t('failure.codeMissing'));
  return { manifest, code: stored, ...(icon && { icon }) };
}
