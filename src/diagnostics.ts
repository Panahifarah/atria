import { startTimes, traced, type Trace } from './core/debug.ts';
import { locale, type Locale } from './core/i18n.ts';
import { currentVersion } from './core/news.ts';
import type { Settings } from './core/settings.ts';
import { readUsage, type Usage } from './core/usage.ts';
import { sizeOf } from './plugins/manifest.ts';
import type { InstalledPlugin } from './plugins/registry.ts';
import { placementOf, type PluginStatus } from './plugins/runtime.ts';

/**
 * What the details for a bug report are made from. Each field is named here, so that nothing else
 * can get in: never notes, tasks, bookmarks, places, images, search text, a custom search address,
 * or any plugin's options or data.
 */
export interface DetailsInput {
  version: string;
  edition: 'Chromium' | 'Firefox';
  store: boolean;
  userAgent: string;
  settings: Settings;
  locale: Locale;
  window: { width: number; height: number; ratio: number };
  /** The media features the system asks for, such as `reduced motion`. */
  media: string[];
  plugins: InstalledPlugin[];
  status: Record<string, PluginStatus>;
  starts: ReadonlyMap<string, number>;
  traces: readonly Trace[];
  usage: Usage | null;
}

/** Kilobytes, in Latin digits, so the details read the same in every language. */
const kB = (bytes: number) => `${Math.ceil(bytes / 1024)} kB`;

const stateOf = (status: PluginStatus | undefined) =>
  !status ? 'not started' : status.state === 'failed' ? `failed: ${status.message}` : status.state;

function pluginLine(
  plugin: InstalledPlugin,
  status: PluginStatus | undefined,
  start: number | undefined,
): string {
  const { manifest } = plugin;
  // A development plugin's address can be private, so only its kind.
  const parts = [`${manifest.id} ${manifest.version}`, plugin.source.type];
  if (!plugin.enabled) return `- ${[...parts, 'off'].join(', ')}`;
  parts.push(stateOf(status), placementOf(plugin));
  const size = sizeOf(manifest, plugin.size)?.name;
  if (size) parts.push(`size ${size}`);
  if (plugin.compact && manifest.widget?.compact) parts.push('compact');
  if (plugin.backgroundOpacity !== undefined) parts.push(`opacity ${plugin.backgroundOpacity}`);
  if (manifest.permissions.length) parts.push(`asks for ${manifest.permissions.join(' ')}`);
  if (start !== undefined) parts.push(`started in ${start} ms`);
  return `- ${parts.join(', ')}`;
}

/** Plain text in English, to paste into a bug report as it is. */
export function formatDetails(input: DetailsInput): string {
  const { settings, locale, window, usage } = input;
  const edition = `${input.edition}${input.store ? ', store edition' : ''}`;
  const lines = [
    `Atria ${input.version} (${edition})`,
    `Browser: ${input.userAgent}`,
    `Language: ${settings.language}, showing ${locale.language} ${locale.direction}, formats ${locale.format}`,
    `Theme: ${settings.theme}, accent ${settings.accent}, background ${settings.background.kind}`,
    // Only which engine: a custom address can hold anything.
    `Search: ${settings.search.engine}${settings.search.newTab ? ', in a new tab' : ''}`,
    `Window: ${window.width} × ${window.height}, zoom ${Math.round(window.ratio * 100)} %`,
    `System asks for: ${input.media.length ? input.media.join(', ') : 'nothing special'}`,
    '',
    `Plugins: ${input.plugins.length || 'none'}`,
    ...input.plugins.map((plugin) =>
      pluginLine(plugin, input.status[plugin.id], input.starts.get(plugin.id)),
    ),
    '',
    `Errors in this tab: ${input.traces.length || 'none'}`,
    ...input.traces.map(
      ({ time, source, text }) =>
        `- ${new Date(time).toISOString().slice(11, 19)} UTC ${source}: ${text}`,
    ),
  ];
  if (usage) {
    const quota = usage.quota ? ` of ${kB(usage.quota)}` : '';
    lines.push(
      '',
      `Storage: settings ${kB(usage.settings)}, images ${kB(usage.image)}, plugin code ${kB(usage.code)}, plugin data ${kB(usage.data)}; ${kB(usage.stored)}${quota} used apart from images`,
    );
  }
  return lines.join('\n');
}

const MEDIA = [
  ['(prefers-reduced-motion: reduce)', 'reduced motion'],
  ['(forced-colors: active)', 'forced colors'],
  ['(prefers-contrast: more)', 'more contrast'],
  ['(prefers-reduced-transparency: reduce)', 'reduced transparency'],
  ['(prefers-color-scheme: dark)', 'dark colors'],
] as const;

/** The details of this tab, as `formatDetails` writes them. */
export async function collectDetails(
  settings: Settings,
  plugins: InstalledPlugin[],
  status: Record<string, PluginStatus>,
): Promise<string> {
  const usage = await readUsage().catch((error: unknown) => {
    console.error(error);
    return null;
  });
  return formatDetails({
    version: currentVersion(),
    edition: chrome.runtime.getURL('').startsWith('moz-extension:') ? 'Firefox' : 'Chromium',
    store: Boolean(globalThis.STORE_EDITION),
    userAgent: navigator.userAgent,
    settings,
    locale: locale(),
    window: { width: innerWidth, height: innerHeight, ratio: devicePixelRatio },
    media: MEDIA.filter(([query]) => matchMedia(query).matches).map(([, name]) => name),
    plugins,
    status,
    starts: startTimes(),
    traces: traced(),
    usage,
  });
}
