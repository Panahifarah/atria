import { locale, t } from '../core/i18n.ts';
import { canonicalJson, sameJson } from '../core/json.ts';
import { KEYS, onStorageChange, read } from '../core/storage.ts';
import type { HostMessage, InitMessage, PluginMessage } from '../plugin-api/protocol.ts';
import type { Placement, PluginTheme } from '../plugin-api/types.ts';
import { handleRequest } from './broker.ts';
import { localizeManifest, resolveConfig, WIDGET_WIDTH } from './manifest.ts';
import { load, type FreePosition, type InstalledPlugin, type LoadedPlugin } from './registry.ts';

export type PluginStatus =
  { state: 'running' } | { state: 'needs-approval' } | { state: 'failed'; message: string };

const START_TIMEOUT = 5000;
export const STOP_TIMEOUT = 500;
const MAX_HEIGHT = 480;

interface Running {
  plugin: LoadedPlugin;
  /** Changes whenever the frame has to be rebuilt. */
  signature: string;
  frame: HTMLIFrameElement;
  port: MessagePort;
  stop(): Promise<void>;
}

interface Options {
  slot(place: Placement | 'free'): HTMLElement;
  /** Called for widgets in the slot `free`, after they were added and whenever the list changes. */
  place(frame: HTMLElement, position: FreePosition): void;
  theme(): PluginTheme;
  onStatus(id: string, status: PluginStatus | null): void;
}

export const placementOf = (plugin: InstalledPlugin): Placement | 'free' =>
  plugin.position
    ? 'free'
    : (plugin.placement ?? plugin.manifest.widget?.placement ?? 'above-search');

/**
 * Runs each enabled plugin in its own sandboxed frame and keeps the frames in step with the list
 * of installed plugins. A plugin that breaks takes down its own frame and nothing else.
 */
export class PluginRuntime {
  readonly #options: Options;
  readonly #running = new Map<string, Running>();
  readonly #statuses = new Set<string>();
  #queue: Promise<void> = Promise.resolve();
  /** The list and the language of the latest sync. */
  #plugins: InstalledPlugin[] = [];
  #locale = '';
  /** The look that the running plugins were last told about. */
  #theme = '';

  constructor(options: Options) {
    this.#options = options;
    onStorageChange((key, { oldValue, newValue }) => {
      for (const [id, running] of this.#running) {
        if (key === KEYS.pluginConfig(id)) {
          const data = resolveConfig(running.plugin.manifest.settings, newValue);
          send(running.port, { type: 'event', name: 'settings', data });
        } else if (key === KEYS.pluginData(id)) {
          forwardDataChanges(running.port, oldValue, newValue);
        }
      }
    });
  }

  /** Passes a status on, and remembers who has one so that removing the plugin can clear it. */
  #report(id: string, status: PluginStatus | null): void {
    if (status) this.#statuses.add(id);
    else this.#statuses.delete(id);
    this.#options.onStatus(id, status);
  }

  /** Starts, restarts and stops plugins until they match the list. Calls run one at a time. */
  sync(plugins: InstalledPlugin[]): Promise<void> {
    this.#plugins = plugins;
    this.#locale = canonicalJson(locale());
    this.#queue = this.#queue
      .then(() => this.#sync(plugins))
      .catch((error: unknown) => console.error('The plugins could not be synced.', error));
    return this.#queue;
  }

  /**
   * Plugins learn their language when they start, so this restarts those that started in another
   * one. Before the first sync, or in the language of the last one, there is nothing to do.
   */
  relocalize(): Promise<void> {
    if (!this.#locale || this.#locale === canonicalJson(locale())) return this.#queue;
    return this.sync(this.#plugins);
  }

  /** Tells the running plugins about a new look. The same one again would only cost them work. */
  broadcastTheme(): void {
    const data = this.#options.theme();
    const theme = canonicalJson(data);
    if (theme === this.#theme) return;
    this.#theme = theme;
    for (const { port, frame } of this.#running.values()) {
      frame.style.colorScheme = data.scheme;
      send(port, { type: 'event', name: 'theme', data });
    }
  }

  async #sync(plugins: InstalledPlugin[]): Promise<void> {
    const enabled = plugins.filter((plugin) => plugin.enabled);
    const wanted = new Set(enabled.map((plugin) => plugin.id));
    await Promise.all(
      [...this.#running.keys()].filter((id) => !wanted.has(id)).map((id) => this.#stop(id)),
    );
    for (const { id } of plugins) if (!wanted.has(id)) this.#report(id, null);
    const installedIds = new Set(plugins.map((plugin) => plugin.id));
    for (const id of [...this.#statuses]) if (!installedIds.has(id)) this.#report(id, null);
    await Promise.all(enabled.map((plugin, order) => this.#ensure(plugin, order)));
  }

  async #ensure(installed: InstalledPlugin, order: number): Promise<void> {
    const { id } = installed;
    try {
      const plugin = await load(installed);
      const signature = canonicalJson([
        plugin.code,
        plugin.manifest,
        plugin.approved,
        plugin.granted,
        placementOf(installed),
        locale(),
      ]);
      const current = this.#running.get(id);
      if (current?.signature === signature) {
        current.frame.style.order = String(order);
        if (installed.position) this.#options.place(current.frame, installed.position);
        return;
      }
      await this.#stop(id);
      if (!plugin.approved) return this.#report(id, { state: 'needs-approval' });
      await this.#start(installed, plugin, signature, order);
    } catch (error) {
      await this.#stop(id);
      this.#report(id, { state: 'failed', message: messageOf(error) });
    }
  }

  async #stop(id: string): Promise<void> {
    const running = this.#running.get(id);
    this.#running.delete(id);
    await running?.stop();
  }

  async #start(
    installed: InstalledPlugin,
    plugin: LoadedPlugin,
    signature: string,
    order: number,
  ): Promise<void> {
    const { id } = installed;
    const { manifest, granted } = plugin;
    const settings = resolveConfig(manifest.settings, await read(KEYS.pluginConfig(id)));
    const theme = this.#options.theme();
    const { port1: port, port2: remote } = new MessageChannel();

    const frame = document.createElement('iframe');
    // The manifest already sandboxes this page. The attribute keeps that true on its own.
    frame.setAttribute('sandbox', 'allow-scripts allow-forms');
    frame.className = 'plugin-frame';
    // Not `title`, which would show a tooltip over the whole widget.
    frame.ariaLabel = localizeManifest(manifest).name;
    frame.dataset.plugin = id;
    frame.style.width = `${manifest.widget?.width ?? WIDGET_WIDTH.default}px`;
    frame.style.order = String(order);
    frame.style.colorScheme = theme.scheme;
    frame.src = 'sandbox.html';

    let stopped: (() => void) | undefined;
    const dispose = () => {
      clearTimeout(timer);
      port.close();
      frame.remove();
      stopped?.();
    };
    const fail = (message: string) => {
      if (this.#running.get(id)?.port === port) this.#running.delete(id);
      dispose();
      this.#report(id, { state: 'failed', message });
    };
    const timer = setTimeout(() => fail(t('failure.timeout')), START_TIMEOUT);

    let loads = 0;
    frame.addEventListener('load', () => {
      loads += 1;
      // A second load means the plugin tried to navigate away. It loses its connection.
      if (loads > 1) return fail(t('failure.leftFrame'));
      const { name, version } = manifest;
      const init: InitMessage = {
        type: 'atria:init',
        plugin: { id, name, version },
        code: plugin.code,
        theme,
        settings,
        locale: locale(),
      };
      // A sandboxed frame has an opaque origin, which only "*" can address.
      frame.contentWindow?.postMessage(init, '*', [remote]);
    });

    port.onmessage = ({ data }: MessageEvent<PluginMessage>) => {
      switch (data?.type) {
        case 'request':
          void respond(port, { id, granted }, data);
          break;
        case 'ready':
          clearTimeout(timer);
          this.#report(id, { state: 'running' });
          break;
        case 'widget':
          frame.classList.add('is-visible');
          break;
        case 'resize': {
          const height = Number(data.height);
          if (height >= 0) frame.style.height = `${Math.min(height, MAX_HEIGHT)}px`;
          break;
        }
        case 'error':
          fail(String(data.message).slice(0, 500));
          break;
        case 'deactivated':
          stopped?.();
          break;
      }
    };

    this.#running.set(id, {
      plugin,
      signature,
      frame,
      port,
      stop: async () => {
        send(port, { type: 'deactivate' });
        await new Promise<void>((resolve) => {
          stopped = resolve;
          setTimeout(resolve, STOP_TIMEOUT);
        });
        dispose();
      },
    });
    this.#options.slot(placementOf(installed)).append(frame);
    if (installed.position) this.#options.place(frame, installed.position);
  }
}

const send = (port: MessagePort, message: HostMessage) => port.postMessage(message);

const messageOf = (error: unknown) => (error instanceof Error ? error.message : String(error));

async function respond(
  port: MessagePort,
  caller: Parameters<typeof handleRequest>[0],
  request: Extract<PluginMessage, { type: 'request' }>,
): Promise<void> {
  const { id } = request;
  try {
    const result = await handleRequest(caller, request.method, request.params);
    send(port, { type: 'response', id, ok: true, result });
  } catch (error) {
    send(port, { type: 'response', id, ok: false, error: messageOf(error) });
  }
}

function forwardDataChanges(port: MessagePort, oldValue: unknown, newValue: unknown): void {
  const before = (oldValue ?? {}) as Record<string, unknown>;
  const after = (newValue ?? {}) as Record<string, unknown>;
  for (const key of new Set([...Object.keys(before), ...Object.keys(after)])) {
    if (sameJson(before[key], after[key])) continue;
    send(port, { type: 'event', name: 'storage', data: { key, value: after[key] } });
  }
}
