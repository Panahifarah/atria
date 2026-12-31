import {
  FRAME_POINTER,
  framePointer,
  framePointerWanted,
  onFramePointerWanted,
} from '../core/pointer.ts';
import { locale, t } from '../core/i18n.ts';
import { debug, traceError, traceStart } from '../core/debug.ts';
import { canonicalJson, sameJson } from '../core/json.ts';
import { moves, timing } from '../core/motion.ts';
import { KEYS, onStorageChange, read } from '../core/storage.ts';
import type { HostMessage, InitMessage, PluginMessage } from '../plugin-api/protocol.ts';
import type { Placement, PluginTheme } from '../plugin-api/types.ts';
import { handleRequest } from './broker.ts';
import { localizeManifest, resolveConfig, sizeOf, textsFor, WIDGET_WIDTH } from './manifest.ts';
import { onBrowserPermissionsChange } from './permissions.ts';
import { load, type FreePosition, type InstalledPlugin, type LoadedPlugin } from './registry.ts';
import { setSky } from './sky.ts';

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
  /** Holds the frame and its menu button, and takes the widget's place on the page. */
  widget: HTMLElement;
  /** The size the plugin was told about. Changing it needs no restart. */
  size: string | null;
  /** The surface background opacity (0 to 100) the plugin was told about. */
  backgroundOpacity: number | undefined;
  /** Whether the plugin was told to show its compact view. Changing it needs no restart. */
  compact: boolean;
  port: MessagePort;
  stop(): Promise<void>;
}

interface Options {
  slot(place: Placement | 'free'): HTMLElement;
  /** Called for widgets in the slot `free`, after they were added and whenever the list changes. */
  place(frame: HTMLElement, position: FreePosition): void;
  theme(): PluginTheme;
  onStatus(id: string, status: PluginStatus | null): void;
  /** The user pressed the menu button of a widget. */
  onMenu(id: string, button: HTMLElement): void;
}

/** Whether a plugin's compact view is active (only when its manifest offers one). */
const isCompact = (installed: InstalledPlugin, manifest: InstalledPlugin['manifest']) =>
  Boolean(installed.compact && manifest.widget?.compact);

/** The width of the widget in the size it has now. */
const widthOf = ({ manifest, size }: InstalledPlugin) =>
  sizeOf(manifest, size)?.width ?? manifest.widget?.width ?? WIDGET_WIDTH.default;

export const placementOf = (plugin: InstalledPlugin): Placement | 'free' =>
  plugin.position
    ? 'free'
    : (plugin.placement ?? plugin.manifest.widget?.placement ?? 'above-search');

/** Reads the alpha channel (0 to 100) of an `rgb(...)` / `rgba(...)` color, or null if unreadable. */
export function surfaceOpacityOf(color: string): number | null {
  const match =
    /^rgba?\(\s*\d+(?:\.\d+)?[,\s]+\d+(?:\.\d+)?[,\s]+\d+(?:\.\d+)?(?:\s*[,/]\s*(\d*(?:\.\d+)?)(%?))?\s*\)$/.exec(
      color.trim(),
    );
  if (!match) return null;
  if (match[1] === undefined) return 100;
  const value = Number(match[1]);
  if (!Number.isFinite(value)) return null;
  const percent = match[2] === '%' ? value : value * 100;
  return Math.round(Math.min(100, Math.max(0, percent)));
}

/** Replaces the alpha channel of an `rgb(...)` / `rgba(...)` color with `opacity` (0 to 100). */
export function withSurfaceOpacity(color: string, opacity: number | undefined): string {
  if (opacity === undefined) return color;
  const alpha = Math.round(Math.min(100, Math.max(0, opacity))) / 100;
  const match = /^rgba?\(\s*(\d+(?:\.\d+)?)[,\s]+(\d+(?:\.\d+)?)[,\s]+(\d+(?:\.\d+)?)/.exec(color);
  if (!match) return color;
  return `rgb(${match[1]} ${match[2]} ${match[3]} / ${alpha})`;
}

/**
 * Runs each enabled plugin in its own sandboxed frame and keeps the frames in step with the list
 * of installed plugins. A plugin that breaks takes down its own frame and nothing else.
 */
export class PluginRuntime {
  readonly #options: Options;
  readonly #running = new Map<string, Running>();
  readonly #statuses = new Set<string>();
  /** Notices standing in for widgets that failed, until the plugin starts again or goes. */
  readonly #notices = new Map<string, HTMLElement>();
  #queue: Promise<void> = Promise.resolve();
  /** The list and the language of the latest sync. */
  #plugins: InstalledPlugin[] = [];
  #locale = '';
  /** The look that the running plugins were last told about. */
  #theme = '';

  constructor(options: Options) {
    this.#options = options;
    // Allowing or taking back access starts or stops the plugins that need it, in every tab.
    onBrowserPermissionsChange(() => {
      if (this.#locale) void this.sync(this.#plugins);
    });
    onFramePointerWanted((pointer) => {
      for (const { port } of this.#running.values()) send(port, { type: 'follow', pointer });
    });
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
    if (status?.state === 'failed') traceError(id, status.message);
    else debug('status', id, status?.state ?? 'none');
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

  /** The theme as seen by one plugin, with its own surface opacity applied if chosen. */
  #themeFor(opacity: number | undefined): PluginTheme {
    const base = this.#options.theme();
    if (opacity === undefined) return base;
    return {
      ...base,
      colors: {
        ...base.colors,
        surface: withSurfaceOpacity(base.colors.surface, opacity),
      },
    };
  }

  /** Tells the running plugins about a new look. The same one again would only cost them work. */
  broadcastTheme(): void {
    const base = this.#options.theme();
    const theme = canonicalJson(base);
    if (theme === this.#theme) return;
    this.#theme = theme;
    for (const { port, frame, backgroundOpacity } of this.#running.values()) {
      const data = this.#themeFor(backgroundOpacity);
      frame.style.colorScheme = data.scheme;
      send(port, { type: 'event', name: 'theme', data });
    }
  }

  /** Starts a failed plugin again. Plugins that are running stay as they are. */
  retry(): Promise<void> {
    return this.sync(this.#plugins);
  }

  /**
   * Keeps a widget's place when its plugin fails, with the reason and a way to try again, so the
   * widget does not just vanish. Plugins that show nothing are reported in Settings only.
   */
  #showFailure(
    installed: InstalledPlugin,
    order: number,
    message: string,
    hadWidget: boolean,
  ): void {
    this.#clearFailure(installed.id);
    if (!installed.manifest.widget && !hadWidget) return;
    const { name } = localizeManifest(installed.manifest);
    const notice = document.createElement('div');
    notice.className = 'plugin-failed';
    notice.dataset.failedPlugin = installed.id;
    notice.setAttribute('role', 'status');
    // The slots keep left and right as placed, but the text reads in the user's language.
    notice.dir = locale().direction;
    notice.style.width = `${widthOf(installed)}px`;
    notice.style.order = String(order);
    const title = document.createElement('strong');
    title.textContent = t('failure.widgetStopped', { name });
    const reason = document.createElement('p');
    // Text from the plugin, so never markup.
    reason.textContent = message.slice(0, 300);
    const retry = document.createElement('button');
    retry.type = 'button';
    retry.className = 'button';
    retry.textContent = t('failure.retry');
    retry.addEventListener('click', () => void this.retry());
    notice.append(title, reason, retry);
    this.#notices.set(installed.id, notice);
    this.#options.slot(placementOf(installed)).append(notice);
    if (installed.position) this.#options.place(notice, installed.position);
  }

  #clearFailure(id: string): void {
    this.#notices.get(id)?.remove();
    this.#notices.delete(id);
  }

  async #sync(plugins: InstalledPlugin[]): Promise<void> {
    const enabled = plugins.filter((plugin) => plugin.enabled);
    const wanted = new Set(enabled.map((plugin) => plugin.id));
    for (const id of [...this.#notices.keys()]) if (!wanted.has(id)) this.#clearFailure(id);
    await Promise.all(
      [...this.#running.keys()].filter((id) => !wanted.has(id)).map((id) => this.#stop(id, true)),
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
        current.widget.style.order = String(order);
        current.widget.style.width = `${widthOf(installed)}px`;
        const size = sizeOf(plugin.manifest, installed.size)?.name ?? null;
        if (size && size !== current.size) {
          current.size = size;
          send(current.port, { type: 'event', name: 'size', data: size });
        }
        if (installed.backgroundOpacity !== current.backgroundOpacity) {
          current.backgroundOpacity = installed.backgroundOpacity;
          send(current.port, {
            type: 'event',
            name: 'theme',
            data: this.#themeFor(current.backgroundOpacity),
          });
        }
        const compact = isCompact(installed, plugin.manifest);
        if (compact !== current.compact) {
          current.compact = compact;
          send(current.port, { type: 'event', name: 'compact', data: compact });
        }
        if (installed.position) this.#options.place(current.widget, installed.position);
        return;
      }
      // A widget that starts again elsewhere keeps the focus on its menu button.
      const focused = current?.widget.querySelector('button') === document.activeElement;
      await this.#stop(id);
      this.#clearFailure(id);
      if (!plugin.approved) return this.#report(id, { state: 'needs-approval' });
      await this.#start(installed, plugin, signature, order, focused);
    } catch (error) {
      await this.#stop(id);
      this.#report(id, { state: 'failed', message: messageOf(error) });
      this.#showFailure(installed, order, messageOf(error), false);
    }
  }

  /** Stops a plugin. A widget that goes for good, turned off or removed, fades out first. */
  async #stop(id: string, leaving = false): Promise<void> {
    const running = this.#running.get(id);
    this.#running.delete(id);
    if (running) debug('stop', id);
    const { widget } = running ?? {};
    if (leaving && widget?.classList.contains('is-visible') && moves()) {
      widget.inert = true;
      await widget
        .animate([{}, { opacity: 0 }], { ...timing(), fill: 'forwards' })
        .finished.catch(() => undefined);
    }
    await running?.stop();
  }

  async #start(
    installed: InstalledPlugin,
    plugin: LoadedPlugin,
    signature: string,
    order: number,
    focused = false,
  ): Promise<void> {
    const { id } = installed;
    const { manifest, granted } = plugin;
    const settings = resolveConfig(manifest.settings, await read(KEYS.pluginConfig(id)));
    const theme = this.#themeFor(installed.backgroundOpacity);
    const { port1: port, port2: remote } = new MessageChannel();
    const began = performance.now();
    debug('start', id, manifest.version);
    followPointer();

    const frame = document.createElement('iframe');
    // The manifest already sandboxes this page. The attribute keeps that true on its own.
    frame.setAttribute('sandbox', 'allow-scripts allow-forms');
    frame.className = 'plugin-frame';
    const { name } = localizeManifest(manifest);
    // Not `title`, which would show a tooltip over the whole widget.
    frame.ariaLabel = name;
    frame.dataset.plugin = id;
    frame.style.colorScheme = theme.scheme;
    frame.src = 'sandbox.html';

    // Outside the frame, so the plugin can neither see the button nor press it.
    const menu = document.createElement('button');
    menu.type = 'button';
    menu.className = 'widget-menu-button';
    menu.dataset.widgetMenu = id;
    menu.ariaLabel = t('widget.menu', { name });
    menu.title = t('widget.menu', { name });
    menu.ariaHasPopup = 'true';
    menu.ariaExpanded = 'false';
    menu.innerHTML = MENU_ICON;
    menu.addEventListener('click', () => this.#options.onMenu(id, menu));
    const widget = document.createElement('div');
    widget.className = 'widget';
    widget.dataset.widget = id;
    widget.style.width = `${widthOf(installed)}px`;
    const size = sizeOf(manifest, installed.size)?.name ?? null;
    const compact = isCompact(installed, manifest);
    widget.style.order = String(order);
    // Hidden, so screen reader users can jump from widget to widget by heading.
    const heading = document.createElement('h2');
    heading.className = 'visually-hidden';
    heading.textContent = name;
    widget.append(heading, menu, frame);

    let stopped: (() => void) | undefined;
    const dispose = () => {
      clearTimeout(timer);
      port.close();
      setSky(id, null);
      widget.remove();
      stopped?.();
    };
    const fail = (message: string) => {
      const current = this.#running.get(id)?.port === port;
      if (current) this.#running.delete(id);
      const hadWidget = frame.classList.contains('is-visible');
      dispose();
      this.#report(id, { state: 'failed', message });
      // A frame that was already replaced belongs to an older start; its failure is history.
      if (current) this.#showFailure(installed, order, message, hadWidget);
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
        texts: textsFor(manifest),
        size,
        compact,
      };
      // A sandboxed frame has an opaque origin, which only "*" can address.
      frame.contentWindow?.postMessage(init, '*', [remote]);
    });

    port.onmessage = ({ data }: MessageEvent<PluginMessage>) => {
      // The pointer and the focus come with every move, too often to read in the console.
      if (data?.type !== 'pointer' && data?.type !== 'move' && data?.type !== 'focus') {
        debug('from', id, data?.type, ...(data?.type === 'request' ? [data.method] : []));
      }
      switch (data?.type) {
        case 'request':
          void respond(port, { id, granted, sends: manifest.sends }, data);
          break;
        case 'ready':
          clearTimeout(timer);
          traceStart(id, performance.now() - began);
          this.#report(id, { state: 'running' });
          break;
        case 'widget':
          frame.classList.add('is-visible');
          widget.classList.add('is-visible');
          if (focused && document.activeElement === document.body) menu.focus();
          break;
        case 'pointer':
          if (Number(data.at) > pointerOnPage) widget.classList.add('is-pointed');
          break;
        case 'move': {
          // A plugin can send this unasked. Measuring the frame is only worth it when wanted.
          if (!framePointerWanted()) break;
          const detail = framePointer(data, frame.getBoundingClientRect());
          if (detail) dispatchEvent(new CustomEvent(FRAME_POINTER, { detail }));
          break;
        }
        case 'focus':
          widget.classList.toggle('has-focus', data.inside === true);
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
      widget,
      size,
      backgroundOpacity: installed.backgroundOpacity,
      compact,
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
    // Waits in the port until the frame listens. Later changes reach it as they happen.
    if (framePointerWanted()) send(port, { type: 'follow', pointer: true });
    this.#options.slot(placementOf(installed)).append(widget);
    if (installed.position) this.#options.place(widget, installed.position);
  }
}

/** When the pointer was last over the page itself, as a time that frames can compare with. */
let pointerOnPage = 0;

/**
 * Frames report the pointer coming in. Any pointer move on the page means it left them again,
 * unless it is over a widget's own menu button.
 */
let following = false;
function followPointer(): void {
  if (following) return;
  following = true;
  // Not `pointerover`: back from a frame, the pointer can be over the element it left.
  document.addEventListener('pointermove', ({ target, timeStamp }) => {
    pointerOnPage = performance.timeOrigin + timeStamp;
    for (const widget of document.querySelectorAll('.widget.is-pointed')) {
      if (!(target instanceof Node && widget.contains(target))) {
        widget.classList.remove('is-pointed');
      }
    }
  });
}

/** Three dots, drawn like the icons in icons.tsx. Fixed markup, nothing from the plugin. */
const MENU_ICON =
  '<svg width="20" height="20" viewBox="0 0 20 20" fill="currentColor" aria-hidden="true">' +
  '<circle cx="4.5" cy="10" r="1.5"/><circle cx="10" cy="10" r="1.5"/>' +
  '<circle cx="15.5" cy="10" r="1.5"/></svg>';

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
