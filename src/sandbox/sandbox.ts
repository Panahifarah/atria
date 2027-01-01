import { included } from 'atria:included-plugins';
import type { HostMessage, InitMessage, PluginMessage } from '../plugin-api/protocol.ts';
import {
  API_VERSION,
  type AtriaApi,
  type AtriaEvents,
  type AtriaPlugin,
  type PluginTheme,
} from '../plugin-api/types.ts';
import { makeText } from './text.ts';

/**
 * Runs inside every plugin frame. It shares a realm with the plugin, so nothing here is a
 * security boundary: the frame's opaque origin, its CSP and the page's broker are.
 */
type Listeners = { [K in keyof AtriaEvents]: Set<(data: AtriaEvents[K]) => void> };

window.addEventListener('message', (event: MessageEvent<InitMessage>) => {
  const [port] = event.ports;
  if (event.source === parent && event.data?.type === 'atria:init' && port) {
    void start(port, event.data);
  }
});

async function start(port: MessagePort, init: InitMessage): Promise<void> {
  const send = (message: PluginMessage) => port.postMessage(message);
  const fail = (error: unknown) =>
    send({ type: 'error', message: error instanceof Error ? error.message : String(error) });

  // The page sees neither the pointer over this frame nor the focus in it, and shows the widget's
  // menu button by them. Registered before the plugin runs, and only for events a plugin cannot
  // fake. The page itself notices the pointer leaving, when it is over the page again.
  // Once per element the pointer moves onto, which is rare enough to send each time. With the
  // time, because the page may have seen the pointer leave before this arrives.
  window.addEventListener(
    'pointerover',
    (event) => {
      if (event.isTrusted) send({ type: 'pointer', at: performance.timeOrigin + event.timeStamp });
    },
    true,
  );
  // For what follows the mouse across the page: at most one position a frame, and when it leaves.
  // Only while the page asks, which it does while something there follows the mouse.
  let following = false;
  let moved: PointerEvent | undefined;
  const time = (event: Event) => performance.timeOrigin + event.timeStamp;
  window.addEventListener(
    'pointermove',
    (event) => {
      if (!following || !event.isTrusted || event.pointerType !== 'mouse') return;
      if (!moved) {
        requestAnimationFrame(() => {
          if (!moved) return;
          const { clientX: x, clientY: y } = moved;
          send({ type: 'move', point: { x, y }, at: time(moved) });
          moved = undefined;
        });
      }
      moved = event;
    },
    true,
  );
  window.addEventListener('pointerout', (event) => {
    if (!following || !event.isTrusted || event.pointerType !== 'mouse') return;
    if (event.relatedTarget) return;
    moved = undefined;
    send({ type: 'move', point: null, at: time(event) });
  });
  for (const [name, inside] of [
    ['focus', true],
    ['blur', false],
  ] as const) {
    window.addEventListener(name, (event) => {
      if (event.isTrusted && event.target === window) send({ type: 'focus', inside });
    });
  }

  const pending = new Map<number, PromiseWithResolvers<unknown>>();
  const listeners: Listeners = {
    settings: new Set(),
    theme: new Set(),
    storage: new Set(),
    size: new Set(),
    compact: new Set(),
  };
  let { settings, theme, size, compact } = init;
  let nextId = 0;
  let plugin: AtriaPlugin | undefined;

  const call = <T>(method: string, ...params: unknown[]): Promise<T> => {
    const deferred = Promise.withResolvers<unknown>();
    const id = nextId++;
    pending.set(id, deferred);
    send({ type: 'request', id, method, params });
    return deferred.promise as Promise<T>;
  };

  const emit = <K extends keyof AtriaEvents>(name: K, data: AtriaEvents[K]) => {
    for (const listener of listeners[name]) {
      try {
        listener(data);
      } catch (error) {
        console.error(error);
      }
    }
  };

  port.onmessage = async ({ data }: MessageEvent<HostMessage>) => {
    switch (data.type) {
      case 'response': {
        const deferred = pending.get(data.id);
        pending.delete(data.id);
        if (data.ok) deferred?.resolve(data.result);
        else deferred?.reject(new Error(data.error));
        break;
      }
      case 'event':
        if (data.name === 'settings') settings = data.data;
        if (data.name === 'theme') applyTheme((theme = data.data));
        if (data.name === 'size') size = data.data;
        if (data.name === 'compact') applyCompact((compact = data.data));
        emit(data.name, data.data as never);
        break;
      case 'follow':
        following = data.pointer;
        if (!following) moved = undefined;
        break;
      case 'deactivate':
        try {
          await plugin?.deactivate?.();
        } catch (error) {
          console.error(error);
        }
        send({ type: 'deactivated' });
        break;
    }
  };

  const atria: AtriaApi = {
    apiVersion: API_VERSION,
    plugin: init.plugin,
    language: init.locale.format,
    text: makeText(init),
    ui: {
      registerWidget() {
        const root = document.getElementById('root')!;
        const report = () => send({ type: 'resize', height: Math.ceil(root.offsetHeight) });
        new ResizeObserver(report).observe(root);
        send({ type: 'widget' });
        return root;
      },
    },
    settings: { get: () => settings },
    widget: {
      get size() {
        return size;
      },
      get compact() {
        return compact;
      },
    },
    theme: { get: () => theme },
    storage: {
      get: (key) => call('storage.get', key),
      set: (key, value) => call('storage.set', key, value),
      remove: (key) => call('storage.remove', key),
      keys: () => call('storage.keys'),
    },
    network: { fetch: (url, request) => call('network.fetch', url, request) },
    bookmarks: { list: () => call('bookmarks.list') },
    links: { open: (url, options) => call('links.open', url, options) },
    sky: {
      set: (condition, options) => call('sky.set', condition, options?.moving, options?.intensity),
    },
    on(event, listener) {
      listeners[event].add(listener);
      return () => void listeners[event].delete(listener);
    },
  };

  document.documentElement.lang = init.locale.language;
  document.documentElement.dir = init.locale.direction;
  applyTheme(theme);
  applyCompact(compact);
  try {
    const module: { default?: AtriaPlugin } = globalThis.STORE_EDITION
      ? await included[init.plugin.id]!()
      : await importCode(init.code);
    if (typeof module.default?.activate !== 'function') {
      throw new Error('The entry file must export default an object with an activate function.');
    }
    plugin = module.default;
    await plugin.activate(atria);
    send({ type: 'ready' });
  } catch (error) {
    fail(error);
  }
}

async function importCode(code: string): Promise<object> {
  const url = URL.createObjectURL(new Blob([code], { type: 'text/javascript' }));
  try {
    return await import(url);
  } finally {
    URL.revokeObjectURL(url);
  }
}

function applyTheme({ scheme, colors }: PluginTheme): void {
  const { style, dataset } = document.documentElement;
  dataset.scheme = scheme;
  style.colorScheme = scheme;
  style.setProperty('--atria-ink', colors.ink);
  style.setProperty('--atria-ink-soft', colors.inkSoft);
  style.setProperty('--atria-surface', colors.surface);
  style.setProperty('--atria-line', colors.line);
  style.setProperty('--atria-accent', colors.accent);
  style.setProperty('--atria-on-accent', colors.onAccent);
}

function applyCompact(compact: boolean): void {
  document.documentElement.dataset.compact = String(compact);
}
