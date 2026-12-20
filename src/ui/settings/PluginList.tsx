import type { CSSProperties, TargetedPointerEvent } from 'preact';
import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';
import { t } from '../../core/i18n.ts';
import { localizeManifest } from '../../plugins/manifest.ts';
import { move, type InstalledPlugin } from '../../plugins/registry.ts';
import type { PluginStatus } from '../../plugins/runtime.ts';
import type { PluginPackage } from '../../plugins/sources.ts';
import { GripIcon } from '../icons.tsx';
import { PluginItem } from './PluginItem.tsx';

interface Props {
  plugins: InstalledPlugin[];
  status: Record<string, PluginStatus>;
  onReview: (plugin: InstalledPlugin, pkg: PluginPackage) => void;
}

interface Drag {
  from: number;
  to: number;
  /** How far the item is from its place, in pixels. */
  offset: number;
}

/** The installed plugins, in the order their widgets have on the page. */
export function PluginList({ plugins, status, onReview }: Props) {
  /** The order the user just chose, until storage has caught up with it. */
  const [chosen, setChosen] = useState<string[] | null>(null);
  const pendingMoves = useRef(0);
  /** Orders that storage passes through on its way to the chosen one. */
  const passing = useRef(new Set<string>());
  const shown = chosen ? plugins.toSorted(byPlaceIn(chosen)) : plugins;
  const [drag, setDrag] = useState<Drag | null>(null);
  const [message, setMessage] = useState('');
  const list = useRef<HTMLUListElement>(null);
  const movedByKey = useRef<string | null>(null);
  useEffect(() => {
    if (!chosen) return;
    const order = plugins.map(({ id }) => id).join();
    const caughtUp = order === chosen.join() && !pendingMoves.current;
    // A list from before or between quick moves can still arrive after the last one was saved.
    // Showing it would move the plugins back for a moment. Any other order is someone else's.
    if (!caughtUp && (order === chosen.join() || passing.current.has(order))) return;
    passing.current.clear();
    setChosen(null);
  }, [plugins]);

  // The browser drops the focus when an element changes its place in the document.
  useLayoutEffect(() => {
    if (!movedByKey.current) return;
    list.current?.querySelector<HTMLElement>(`[data-handle="${movedByKey.current}"]`)?.focus();
    movedByKey.current = null;
  }, [chosen]);

  const moveTo = (from: number, to: number) => {
    const plugin = shown[from];
    if (!plugin || from === to || to < 0 || to >= shown.length) return false;
    const ids = shown.map(({ id }) => id);
    passing.current.add(ids.join());
    setChosen(ids.toSpliced(from, 1).toSpliced(to, 0, plugin.id));
    setMessage(t('plugin.moved', { name: nameOf(plugin), place: to + 1, count: shown.length }));
    pendingMoves.current += 1;
    move(plugin.id, to)
      .catch((error: unknown) => {
        console.error(error);
        passing.current.clear();
        setChosen(null);
      })
      .finally(() => {
        pendingMoves.current -= 1;
      });
    return true;
  };

  const onKeyDown = (event: KeyboardEvent, index: number) => {
    const step = event.key === 'ArrowUp' ? -1 : event.key === 'ArrowDown' ? 1 : 0;
    // With a modifier held the keys belong to the browser, as in the tab list.
    if (!step || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    event.preventDefault();
    if (moveTo(index, index + step)) movedByKey.current = shown[index]!.id;
  };

  const onPointerDown = (event: TargetedPointerEvent<HTMLButtonElement>, from: number) => {
    if (event.button !== 0 || drag) return;
    const handle = event.currentTarget;
    const items = [...list.current!.children] as HTMLElement[];
    // Measured once and within the list, so neither scrolling nor the moving items matter.
    const middles = items.map((item) => item.offsetTop + item.offsetHeight / 2);
    const top = () => list.current!.getBoundingClientRect().top - list.current!.offsetTop;
    const start = event.clientY - top();
    let to = from;

    const onMove = ({ clientY }: PointerEvent) => {
      const y = clientY - top();
      to = middles.filter((middle, index) => index !== from && middle < y).length;
      setDrag({ from, to, offset: y - start });
    };
    const end = ({ type }: Event) => {
      handle.removeEventListener('pointermove', onMove);
      for (const name of ENDS) handle.removeEventListener(name, end);
      setDrag(null);
      if (type === 'pointerup') moveTo(from, to);
    };
    handle.setPointerCapture(event.pointerId);
    handle.addEventListener('pointermove', onMove);
    for (const name of ENDS) handle.addEventListener(name, end);
    setDrag({ from, to, offset: 0 });
  };

  /** The dragged item follows the pointer and the ones it passed make room. */
  const styleOf = (index: number): CSSProperties | undefined => {
    if (!drag) return undefined;
    if (index === drag.from) return { transform: `translateY(${drag.offset}px)` };
    const passedDown = index > drag.from && index <= drag.to;
    const passedUp = index < drag.from && index >= drag.to;
    if (!passedDown && !passedUp) return undefined;
    const room = `(${heightOf(list.current, drag.from)}px + var(--plugin-gap))`;
    return { transform: `translateY(calc(${passedDown ? -1 : 1} * ${room}))` };
  };

  const canMove = shown.length > 1;
  return (
    <>
      {canMove && <p class="hint">{t('plugins.orderHint')}</p>}
      <ul ref={list} class="plugin-list" data-dragging={drag ? '' : undefined}>
        {shown.map((plugin, index) => (
          <PluginItem
            key={plugin.id}
            plugin={plugin}
            status={status[plugin.id]}
            onReview={(pkg) => onReview(plugin, pkg)}
            style={styleOf(index)}
            dragged={drag?.from === index}
            handle={
              canMove && (
                <button
                  type="button"
                  class="drag-handle"
                  data-handle={plugin.id}
                  aria-label={t('plugin.move', { name: nameOf(plugin) })}
                  onKeyDown={(event) => onKeyDown(event, index)}
                  onPointerDown={(event) => onPointerDown(event, index)}
                >
                  <GripIcon />
                </button>
              )
            }
          />
        ))}
      </ul>
      <p class="visually-hidden" role="status">
        {message}
      </p>
    </>
  );
}

const nameOf = ({ manifest }: InstalledPlugin) => localizeManifest(manifest).name;

/** Plugins that were added in the meantime go last. */
const byPlaceIn = (ids: string[]) => (a: InstalledPlugin, b: InstalledPlugin) => {
  const place = ({ id }: InstalledPlugin) => (ids.includes(id) ? ids.indexOf(id) : ids.length);
  return place(a) - place(b);
};

const ENDS = ['pointerup', 'pointercancel', 'lostpointercapture'] as const;

const heightOf = (list: HTMLElement | null, index: number) =>
  (list?.children[index] as HTMLElement | undefined)?.offsetHeight ?? 0;
