import { t } from '../core/i18n.ts';
import { sameJson } from '../core/json.ts';
import { KEYS, read, remove, update, write } from '../core/storage.ts';
import type { Placement, PluginManifest, SettingValue } from '../plugin-api/types.ts';
import {
  grantFor,
  isCovered,
  maySend,
  narrowGrant,
  releaseBrowserPermissions,
  type Access,
  type Grant,
} from './permissions.ts';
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
  /** The name of the size the user chose, among those the manifest offers. */
  size?: string;
  /** Opacity of the widget's surface background, 0 to 100. Absent uses the theme default. */
  backgroundOpacity?: number;
  /** Whether the user turned on the widget's compact view. */
  compact?: boolean;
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
  const granted = grantFor(manifest);
  let previous: InstalledPlugin | undefined;
  const apply = () =>
    updateList((current) => {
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
        ...(previous?.size && { size: previous.size }),
        ...(previous?.backgroundOpacity !== undefined && {
          backgroundOpacity: previous.backgroundOpacity,
        }),
        ...(previous?.compact && { compact: true }),
      };
      return previous
        ? current.map((plugin) => (plugin === previous ? next : plugin))
        : [...current, next];
    });
  let plugins: InstalledPlugin[];
  if (source.type === 'bundled') {
    plugins = await apply();
  } else {
    const codeKey = KEYS.pluginCode(manifest.id);
    const previousCode = await read(codeKey);
    await write(codeKey, pkg.code);
    try {
      plugins = await apply();
    } catch (error) {
      // The list still describes the old version, so the new code must not stay active.
      if (previousCode === undefined) await remove(codeKey);
      else await write(codeKey, previousCode);
      throw error;
    }
  }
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

/** Chooses one of the sizes that the widget offers. */
export const setSize = (id: string, size: string) => patch(id, { size });

/** Sets the opacity (0 to 100) of the widget's surface background, or clears it to follow the theme. */
export const setBackgroundOpacity = (id: string, opacity: number | undefined) =>
  updateList((plugins) =>
    plugins.map((plugin) => {
      if (plugin.id !== id) return plugin;
      if (opacity === undefined) {
        const { backgroundOpacity: _cleared, ...rest } = plugin;
        return rest;
      }
      return { ...plugin, backgroundOpacity: Math.round(Math.min(100, Math.max(0, opacity))) };
    }),
  );

/** Turns a widget's compact view on or off. */
export const setCompact = (id: string, compact: boolean) =>
  updateList((plugins) =>
    plugins.map((plugin) => {
      if (plugin.id !== id) return plugin;
      if (compact) return { ...plugin, compact: true };
      const { compact: _cleared, ...rest } = plugin;
      return rest;
    }),
  );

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
  // Wait for saves already in flight, and for the plugin to leave the list first, so a
  // deactivate() save cannot write its keys back after they are gone.
  await navigator.locks.request(`atria:${KEYS.pluginConfig(id)}`, () =>
    navigator.locks.request(`atria:${KEYS.pluginData(id)}`, () =>
      navigator.locks.request(`atria:${KEYS.pluginNetwork(id)}`, () =>
        remove(
          KEYS.pluginCode(id),
          KEYS.pluginConfig(id),
          KEYS.pluginData(id),
          KEYS.pluginNetwork(id),
        ),
      ),
    ),
  );
  if (removed) await releaseBrowserPermissions(accessOf(removed), plugins.map(accessOf));
}

/** Gives back the browser access of plugins that are all gone from the list. */
export async function releaseAll(removed: InstalledPlugin[]): Promise<void> {
  for (const plugin of removed) await releaseBrowserPermissions(accessOf(plugin), []);
}

/** Browser access the plugin relies on, including the server a development plugin loads from. */
const accessOf = ({ granted, manifest: { sends }, source }: InstalledPlugin): Access => ({
  ...granted,
  ...(source.type === 'development' && {
    hosts: [...granted.hosts, new URL(source.url).origin],
  }),
  ...(sends && { sends }),
});

export const setConfigValue = (id: string, key: string, value: SettingValue) =>
  update(KEYS.pluginConfig(id), (current) => ({
    ...(current as object | undefined),
    [key]: value,
  }));

export interface LoadedPlugin extends PluginPackage {
  /** False when this version wants more than the user agrees to. It must not run until then. */
  approved: boolean;
  /** What the user allowed, narrowed to what the current manifest still asks for. */
  granted: Grant;
}

/** Reads the current code and manifest of an installed plugin. */
export async function load(plugin: InstalledPlugin): Promise<LoadedPlugin> {
  const pkg = await loadPackage(plugin);
  if (pkg.manifest.id !== plugin.id) {
    throw new Error(t('failure.idChanged', { id: pkg.manifest.id }));
  }
  // Bundled plugins change with Atria itself and development plugins change at any time.
  const manifestChanged = !sameJson(pkg.manifest, plugin.manifest);
  const granted = narrowGrant(pkg.manifest, plugin.granted);
  const grantChanged = !sameJson(granted, plugin.granted);
  if (manifestChanged || grantChanged || pkg.icon !== plugin.icon) {
    const plugins = await patch(plugin.id, { manifest: pkg.manifest, icon: pkg.icon, granted });
    // A manifest that no longer asks for access must not keep the browser permission either.
    if (manifestChanged || grantChanged)
      await releaseBrowserPermissions(accessOf(plugin), plugins.map(accessOf));
  }
  const approved = isCovered(pkg.manifest, granted) && (await maySend(pkg.manifest.sends));
  return { ...pkg, granted, approved };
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
