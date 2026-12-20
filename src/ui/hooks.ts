import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';
import type { LanguageSetting } from '../core/i18n.ts';
import { loadImage } from '../core/image.ts';
import { sameJson } from '../core/json.ts';
import { applyPaint, cachePaint, paintFrom, type Paint } from '../core/paint.ts';
import { normalizeSettings, type BackgroundSettings, type Settings } from '../core/settings.ts';
import { KEYS, onStorageChange, read, update } from '../core/storage.ts';
import type { PluginTheme } from '../plugin-api/types.ts';
import { listInstalled, type InstalledPlugin } from '../plugins/registry.ts';
import { FreeLayout } from './free-layout.ts';
import { PluginRuntime, type PluginStatus } from '../plugins/runtime.ts';

export type ChangeSettings = (change: (settings: Settings) => Settings) => void;

/** Current settings, shared live with every open tab. Null until the first read finishes. */
export function useSettings(): [Settings | null, ChangeSettings] {
  const [settings, setSettings] = useState<Settings | null>(null);
  const pendingWrites = useRef(0);
  const unsaved = useRef<((settings: Settings) => Settings)[]>([]);

  useEffect(() => {
    void read(KEYS.settings).then((stored) => setSettings(normalizeSettings(stored)));
    return onStorageChange((key, { newValue }) => {
      // Our own writes echo back late; applying them would make a dragged slider jump.
      if (key !== KEYS.settings || pendingWrites.current) return;
      const next = normalizeSettings(newValue);
      setSettings((current) => (sameJson(current, next) ? current : next));
    });
  }, []);

  const change = useCallback<ChangeSettings>((apply) => {
    setSettings((current) => current && apply(current));
    unsaved.current.push(apply);
    // A write that is still waiting for its turn takes this change along, so dragging a slider
    // does not build up a queue that closing the tab would cut off.
    if (unsaved.current.length > 1) return;
    pendingWrites.current += 1;
    void update(KEYS.settings, (stored) =>
      unsaved.current.splice(0).reduce((next, each) => each(next), normalizeSettings(stored)),
    ).finally(() => {
      pendingWrites.current -= 1;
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
export function useBackgroundImage({ kind, imageId }: BackgroundSettings): string | null {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    if (kind !== 'image' || !imageId) {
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
  }, [kind, imageId]);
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
): Plugins & { repaint: () => void } {
  const [installed, setInstalled] = useState<InstalledPlugin[]>([]);
  const [status, setStatus] = useState<Record<string, PluginStatus>>({});
  const runtime = useRef<PluginRuntime>(null);

  useEffect(() => {
    const slot = (place: string) => document.querySelector<HTMLElement>(`[data-slot="${place}"]`)!;
    const layout = new FreeLayout(slot('free'), document.querySelector<HTMLElement>('.search')!);
    const current = new PluginRuntime({
      slot,
      place: (frame, position) => layout.place(frame, position),
      theme: readPluginTheme,
      onStatus: (id, next) =>
        setStatus(({ [id]: _previous, ...rest }) => (next ? { ...rest, [id]: next } : rest)),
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
    },
  };
}
