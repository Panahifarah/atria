import type { PluginManifest } from '../plugin-api/types.ts';
import { parseManifest } from './manifest.ts';

/**
 * Where a plugin comes from. A source only has to read files by path, so a future registry is
 * one more reader here and everything after it stays the same.
 */
export type PluginSource =
  { type: 'bundled' } | { type: 'folder' } | { type: 'development'; url: string };

export interface PluginPackage {
  manifest: PluginManifest;
  code: string;
  /** Data URI. Only ever shown through an <img>, where SVG cannot run scripts. */
  icon?: string;
}

/** Resolves to null when the file does not exist. */
export type FileReader = (path: string) => Promise<Blob | null>;

export class PackageError extends Error {}

export const LIMITS = { manifest: 64 * 1024, code: 1024 * 1024, icon: 64 * 1024 };
const ICON_TYPES: Record<string, string> = {
  svg: 'image/svg+xml',
  png: 'image/png',
  webp: 'image/webp',
};

export async function readPackage(read: FileReader): Promise<PluginPackage> {
  const manifestFile = await read('plugin.json');
  if (!manifestFile) throw new PackageError('No plugin.json was found at the top of the plugin.');
  checkSize(manifestFile, LIMITS.manifest, 'plugin.json');

  let json: unknown;
  try {
    json = JSON.parse(await manifestFile.text());
  } catch {
    throw new PackageError('plugin.json is not valid JSON.');
  }
  const result = parseManifest(json);
  if (!result.ok) throw new PackageError(result.errors.join('\n'));
  const { manifest } = result;

  const code = await readCode(read, manifest.entry);
  if (!manifest.icon) return { manifest, code };

  const iconFile = await read(manifest.icon);
  if (!iconFile) throw new PackageError(`The icon ${manifest.icon} is missing.`);
  checkSize(iconFile, LIMITS.icon, manifest.icon);
  return { manifest, code, icon: await toDataUri(iconFile, manifest.icon) };
}

async function readCode(read: FileReader, entry: string): Promise<string> {
  // The store edition has its plugins built into the sandbox.
  if (globalThis.STORE_EDITION) return '';
  const file = await read(entry);
  if (!file) throw new PackageError(`The entry file ${entry} is missing.`);
  checkSize(file, LIMITS.code, entry);
  return file.text();
}

function checkSize(file: Blob, limit: number, name: string) {
  if (file.size > limit) throw new PackageError(`${name} is larger than ${limit / 1024} KB.`);
}

async function toDataUri(file: Blob, path: string): Promise<string> {
  const bytes = new Uint8Array(await file.arrayBuffer());
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return `data:${ICON_TYPES[path.split('.').at(-1) ?? '']};base64,${btoa(binary)}`;
}

/** Files picked with `<input type="file" webkitdirectory>`; paths start with the folder name. */
export function folderReader(files: Iterable<File>): FileReader {
  const byPath = new Map<string, File>();
  for (const file of files) byPath.set(file.webkitRelativePath.split('/').slice(1).join('/'), file);
  return async (path) => byPath.get(path) ?? null;
}

export const bundledReader = (id: string): FileReader =>
  urlReader(chrome.runtime.getURL(`plugins/${id}/`));

const bundledPackages = new Map<string, Promise<PluginPackage>>();

/** A plugin that comes with Atria only changes together with Atria, so a page reads it once. */
export function readBundledPackage(id: string): Promise<PluginPackage> {
  const cached = bundledPackages.get(id);
  if (cached) return cached;
  const pkg = readPackage(bundledReader(id));
  bundledPackages.set(id, pkg);
  // A failed read is not kept, so the next one tries again.
  pkg.catch(() => bundledPackages.delete(id));
  return pkg;
}

export function urlReader(base: string): FileReader {
  return async (path) => {
    const response = await fetch(new URL(path, base), { cache: 'no-store', credentials: 'omit' });
    return response.ok ? response.blob() : null;
  };
}

/** Only this computer: loading code from elsewhere on every tab would be remote control. */
export function parseDevelopmentUrl(input: string): string | null {
  const url = URL.parse(input.trim());
  if (!url || url.protocol !== 'http:') return null;
  if (url.hostname !== 'localhost' && url.hostname !== '127.0.0.1') return null;
  url.search = '';
  url.hash = '';
  url.pathname = url.pathname.replace(/plugin\.json$/, '').replace(/\/*$/, '/');
  return url.href;
}

async function listBundledIds(): Promise<string[]> {
  return (await fetch(chrome.runtime.getURL('plugins/index.json'))).json();
}

/** All plugins that come with Atria. */
export async function readBundled(): Promise<PluginPackage[]> {
  return Promise.all((await listBundledIds()).map((id) => readBundledPackage(id)));
}
