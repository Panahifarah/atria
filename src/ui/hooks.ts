import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';
import type { LanguageSetting } from '../core/i18n.ts';
import { loadImage } from '../core/image.ts';
import { sameJson } from '../core/json.ts';
import { applyPaint, cachePaint, paintFrom, type Paint } from '../core/paint.ts';
import { normalizeSettings, type Settings } from '../core/settings.ts';
import { KEYS, onStorageChange, read, update } from '../core/storage.ts';
import type { PluginTheme } from '../plugin-api/types.ts';
import { listInstalled, type InstalledPlugin } from '../plugins/registry.ts';
import { FreeLayout } from './free-layout.ts';
import { PluginRuntime, type PluginStatus } from '../plugins/runtime.ts';

/** Resolves true once the change is stored, or false if the write failed. */
export type ChangeSettings = (change: (settings: Settings) => Settings) => Promise<boolean>;

interface PendingChange {
  apply: (settings: Settings) => Settings;
  resolve: (saved: boolean) => void;
}

/** Current settings, shared live with every open tab. Null until the first read finishes. */
export function useSettings(): [Settings | null, ChangeSettings] {
  const [settings, setSettings] = useState<Settings | null>(null);
  const writing = useRef(false);
  const unsaved = useRef<PendingChange[]>([]);
  const revision = useRef(0);
  const alive = useRef(true);

  const show = (stored: unknown) => {
    const next = normalizeSettings(stored);
    setSettings((current) => (sameJson(current, next) ? current : next));
  };

  // Reads the committed value after local writes settle, and after any external change.
  const resync = () => {
    if (writing.current) return;
    const startedAt = revision.current;
    void read(KEYS.settings).then(
      (stored) => {
        if (!alive.current || writing.current || revision.current !== startedAt) return;
        show(stored);
      },
      (error: unknown) => console.error('The settings could not be read.', error),
    );
  };

  useEffect(() => {
    alive.current = true;
    const startedAt = revision.current;
    void read(KEYS.settings).then(
      (stored) => {
        if (!alive.current || revision.current !== startedAt) return;
        setSettings((current) => current ?? normalizeSettings(stored));
      },
      (error: unknown) => console.error('The settings could not be read.', error),
    );
    const stop = onStorageChange((key) => {
      if (key !== KEYS.settings) return;
      // Our own writes echo back, possibly late; always re-read what is actually stored.
      if (writing.current) return;
      revision.current += 1;
      resync();
    });
    return () => {
      alive.current = false;
      stop();
    };
  }, []);

  const change = useCallback<ChangeSettings>((apply) => {
    revision.current += 1;
    setSettings((current) => current && apply(current));
    return new Promise<boolean>((resolve) => {
      unsaved.current.push({ apply, resolve });
      // A write that is still waiting for its turn takes this change along, so dragging a slider
      // does not build up a queue that closing the tab would cut off.
      if (writing.current) return;
      writing.current = true;
      void (async () => {
        let batch: PendingChange[] = [];
        try {
          while (unsaved.current.length) {
            batch = unsaved.current.splice(0);
            await update(KEYS.settings, (stored) =>
              batch.reduce((next, item) => item.apply(next), normalizeSettings(stored)),
            );
            for (const item of batch) item.resolve(true);
            batch = [];
          }
        } catch (error) {
          for (const item of batch) item.resolve(false);
          for (const item of unsaved.current.splice(0)) item.resolve(false);
          console.error('The settings could not be saved.', error);
        } finally {
          writing.current = false;
          if (alive.current) resync();
        }
      })();
    });
  }, []);

  return [settings, change];
}

/** Applies theme and background to the document, and follows the system theme and the clock. */
export function usePaint(settings: Settings | null, onPainted: () => void): void {
  // As text, so that a change to anything else in the settings does not paint the page again.
  const json = settings ? JSON.stringify(paintFrom(settings)) : null;
  useLayoutEffect(() => {
    if (!json) return;
    const paint = JSON.parse(json) as Paint;
    const apply = () => {
      applyPaint(paint);
      onPainted();
    };
    apply();
    cachePaint(paint);

    const system = matchMedia('(prefers-color-scheme: dark)');
    const clock = setInterval(apply, 5 * 60_000);
    system.addEventListener('change', apply);
    return () => {
      clearInterval(clock);
      system.removeEventListener('change', apply);
    };
  }, [json, onPainted]);
}

/** Object URL of the background image, or null while there is none to show. */
/** An address for the stored image with this id, once it can be drawn; null for none. */
export function useBackgroundImage(imageId: string | null): string | null {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    if (!imageId) {
      setUrl(null);
      return;
    }
    let cancelled = false;
    loadImage(imageId)
      .then(async (blob) => {
        if (cancelled) return;
        if (!blob) return setUrl(null);
        const next = URL.createObjectURL(blob);
        // Shown once it can be drawn, so the image it replaces stays until then.
        await decoded(next);
        if (cancelled) URL.revokeObjectURL(next);
        else setUrl(next);
      })
      .catch((error: unknown) => console.error('The background image could not be loaded.', error));
    return () => {
      cancelled = true;
    };
  }, [imageId]);
  // An address is given back once another one has taken its place.
  useEffect(
    () => () => {
      if (url) URL.revokeObjectURL(url);
    },
    [url],
  );
  return url;
}

/** Resolves when the image is ready to be drawn, or when it never will be. */
async function decoded(url: string): Promise<void> {
  const image = new Image();
  image.src = url;
  await image.decode().catch(() => undefined);
}

export interface Plugins {
  installed: InstalledPlugin[];
  status: Record<string, PluginStatus>;
}

/** Keeps running plugins in step with storage. The slots must exist before this mounts. */
export function usePlugins(
  language: LanguageSetting | undefined,
  onMenu: (id: string, button: HTMLElement) => void,
): Plugins & { repaint: () => void } {
  const [installed, setInstalled] = useState<InstalledPlugin[]>([]);
  const menu = useRef(onMenu);
  menu.current = onMenu;
  const [status, setStatus] = useState<Record<string, PluginStatus>>({});
  const runtime = useRef<PluginRuntime>(null);

  useEffect(() => {
    const slot = (place: string) => document.querySelector<HTMLElement>(`[data-slot="${place}"]`)!;
    const layout = new FreeLayout(slot('free'), document.querySelector<HTMLElement>('.search')!);
    const current = new PluginRuntime({
      slot,
      place: (frame, position) => layout.place(frame, position),
      theme: readPluginTheme,
      font: readPluginFont,
      onStatus: (id, next) =>
        setStatus(({ [id]: _previous, ...rest }) => (next ? { ...rest, [id]: next } : rest)),
      onMenu: (id, button) => menu.current(id, button),
    });
    runtime.current = current;
    const refresh = async () => {
      const plugins = await listInstalled();
      setInstalled(plugins);
      await current.sync(plugins);
    };
    void refresh();
    return onStorageChange((key) => {
      if (key === KEYS.plugins) void refresh();
    });
  }, []);

  useEffect(() => {
    if (language) void runtime.current?.relocalize();
  }, [language]);

  const repaint = useCallback(() => runtime.current?.broadcastTheme(), []);
  return { installed, status, repaint };
}

function readPluginFont(): string {
  return document.documentElement.style.getPropertyValue('--atria-font').trim();
}

/** Plugins sit on the background, so they get the colors that are readable there. */
function readPluginTheme(): PluginTheme {
  const style = getComputedStyle(document.documentElement);
  const color = (name: string) => style.getPropertyValue(name).trim();
  return {
    scheme: document.documentElement.dataset.ground === 'dark' ? 'dark' : 'light',
    colors: {
      ink: color('--ground-ink'),
      inkSoft: color('--ground-ink-soft'),
      surface: color('--ground-surface'),
      line: color('--ground-line'),
      accent: color('--ground-accent'),
      onAccent: color('--ground-on-accent'),
    },
  };
}
