import type { TargetedPointerEvent } from 'preact';
import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';
import { t } from '../core/i18n.ts';
import { sameJson } from '../core/json.ts';
import { localizeManifest } from '../plugins/manifest.ts';
import { setPosition, type InstalledPlugin } from '../plugins/registry.ts';
import {
  keepClear,
  pageSize,
  positionOf,
  snapTo,
  type Guides,
  type Rect,
  type Size,
} from './free-layout.ts';

interface Props {
  plugins: InstalledPlugin[];
  onClose: () => void;
}

const SAVE_DELAY = 200;
/** The same limits as in page.css, where small windows put everything in one column. */
export const ONE_COLUMN = '(max-width: 760px), (max-height: 520px)';

const DIRECTIONS: Record<string, [x: number, y: number]> = {
  ArrowLeft: [-1, 0],
  ArrowRight: [1, 0],
  ArrowUp: [0, -1],
  ArrowDown: [0, 1],
};

/** Lets the user put every widget anywhere. Covers the page, because frames swallow the pointer. */
export function Arrange({ plugins, onClose }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [boxes, setBoxes] = useState<Record<string, Rect>>({});
  const [guides, setGuides] = useState<Guides>({});
  /** Where the user moved widgets to. Storage and restarting plugins follow a moment later. */
  const moved = useRef(new Map<string, Rect>());
  const unsaved = useRef(new Map<string, number>());

  useLayoutEffect(() => {
    dialog.current?.showModal();
    let request = 0;
    const follow = () => {
      setBoxes((current) => {
        const next = { ...current, ...measure(moved.current) };
        return sameJson(current, next) ? current : next;
      });
      request = requestAnimationFrame(follow);
    };
    follow();
    return () => cancelAnimationFrame(request);
  }, []);

  useEffect(() => {
    const oneColumn = matchMedia(ONE_COLUMN);
    const close = () => dialog.current?.close();
    // The widgets have moved along with the page, so the places from before no longer fit.
    const forget = () => moved.current.clear();
    oneColumn.addEventListener('change', close);
    window.addEventListener('resize', forget);
    return () => {
      oneColumn.removeEventListener('change', close);
      window.removeEventListener('resize', forget);
      for (const id of unsaved.current.keys()) save(id);
    };
  }, []);

  const save = (id: string) => {
    clearTimeout(unsaved.current.get(id));
    unsaved.current.delete(id);
    const rect = moved.current.get(id);
    if (!rect) return;
    const position = positionOf({ ...rect, ...sizeOf(id, rect) }, pageSize());
    void setPosition(id, position).catch(console.error);
  };

  const moveTo = (id: string, box: Rect, left: number, top: number) => {
    const search = document.querySelector('.search')!.getBoundingClientRect();
    moved.current.set(id, keepClear({ ...sizeOf(id, box), left, top }, pageSize(), search));
  };

  const onKeyDown = (event: KeyboardEvent, id: string, box: Rect) => {
    const direction = DIRECTIONS[event.key];
    if (!direction || event.altKey || event.ctrlKey || event.metaKey) return;
    event.preventDefault();
    const step = event.shiftKey ? 64 : 8;
    const from = moved.current.get(id) ?? box;
    const [x, y] = direction;
    moveTo(id, from, from.left + x * step, from.top + y * step);
    const now = moved.current.get(id)!;
    // The search bar is in the way, so go past it.
    if (y && Math.abs(now.top - from.top) < 1) {
      const { top, height } = document.querySelector('.search')!.getBoundingClientRect();
      moveTo(id, from, from.left, y > 0 ? top + height : top - from.height);
    }
    clearTimeout(unsaved.current.get(id));
    unsaved.current.set(
      id,
      window.setTimeout(() => save(id), SAVE_DELAY),
    );
  };

  const onPointerDown = (event: TargetedPointerEvent<HTMLButtonElement>, id: string, box: Rect) => {
    if (event.button !== 0) return;
    const handle = event.currentTarget;
    const { clientX, clientY, pointerId } = event;
    const before = moved.current.get(id);
    const others = Object.entries(boxes).flatMap(([other, rect]) => (other === id ? [] : [rect]));
    const onMove = (move: PointerEvent) => {
      const left = box.left + move.clientX - clientX;
      const top = box.top + move.clientY - clientY;
      // Ctrl places it freely. Alt+drag would move the whole window on some systems.
      if (move.ctrlKey || move.metaKey) {
        setGuides({});
        return moveTo(id, box, left, top);
      }
      const search = document.querySelector('.search')!.getBoundingClientRect();
      const snapped = snapTo({ ...sizeOf(id, box), left, top }, others, pageSize(), search);
      moveTo(id, box, snapped.rect.left, snapped.rect.top);
      // Kept clear of the search bar, the widget may have left a line again.
      const now = moved.current.get(id)!;
      setGuides({
        ...(Math.abs(now.left - snapped.rect.left) < 0.5 && { x: snapped.guides.x }),
        ...(Math.abs(now.top - snapped.rect.top) < 0.5 && { y: snapped.guides.y }),
      });
    };
    const onEnd = ({ type }: Event) => {
      handle.removeEventListener('pointermove', onMove);
      for (const name of ENDS) handle.removeEventListener(name, onEnd);
      setGuides({});
      const now = moved.current.get(id);
      if (!now || now === before) return;
      if (type === 'pointerup') save(id);
      else if (before) moved.current.set(id, before);
      else moved.current.set(id, box);
    };
    handle.setPointerCapture(pointerId);
    handle.addEventListener('pointermove', onMove);
    for (const name of ENDS) handle.addEventListener(name, onEnd);
  };

  return (
    <dialog ref={dialog} class="arrange" aria-label={t('arrange')} onClose={onClose}>
      {plugins.map(({ id, enabled, manifest }) => {
        const box = boxes[id];
        if (!enabled || !box) return null;
        const { name } = localizeManifest(manifest);
        return (
          <button
            key={id}
            type="button"
            class="arrange-box"
            style={{
              left: `${box.left}px`,
              top: `${box.top}px`,
              width: `${box.width}px`,
              height: `${box.height}px`,
            }}
            aria-label={t('plugin.move', { name })}
            aria-describedby="arrange-hint"
            onKeyDown={(event) => onKeyDown(event, id, box)}
            onPointerDown={(event) => onPointerDown(event, id, box)}
          />
        );
      })}
      {guides.x !== undefined && (
        <div class="arrange-guide arrange-guide-x" style={{ left: `${guides.x}px` }} />
      )}
      {guides.y !== undefined && (
        <div class="arrange-guide arrange-guide-y" style={{ top: `${guides.y}px` }} />
      )}
      <div class="arrange-bar">
        <p id="arrange-hint">{t('arrange.hint')}</p>
        <button type="button" class="button button-primary" onClick={() => dialog.current?.close()}>
          {t('arrange.done')}
        </button>
      </div>
    </dialog>
  );
}

const ENDS = ['pointerup', 'pointercancel', 'lostpointercapture'] as const;

const frameOf = (id: string) =>
  document.querySelector<HTMLElement>(`.plugin-frame.is-visible[data-plugin="${id}"]`);

/** The current size, because a widget can grow at any time. While it starts it has none. */
function sizeOf(id: string, { width, height }: Size): Size {
  const frame = frameOf(id);
  return frame?.offsetHeight
    ? { width: frame.offsetWidth, height: frame.offsetHeight }
    : { width, height };
}

/**
 * Where the visible widgets are. Those that were moved are put in their new place first, whatever
 * their frame is doing: it starts again when a widget leaves one of the fixed places.
 */
function measure(moved: Map<string, Rect>): Record<string, Rect> {
  const boxes: Record<string, Rect> = {};
  for (const frame of document.querySelectorAll<HTMLElement>('.plugin-frame.is-visible')) {
    const id = frame.dataset.plugin!;
    const { left, top, width, height } = frame.getBoundingClientRect();
    const target = moved.get(id);
    if (target) {
      const [x = 0, y = 0] = frame.style.translate.split(' ').map(parseFloat);
      const [byX, byY] = [target.left - left, target.top - top];
      if (Math.abs(byX) > 0.1 || Math.abs(byY) > 0.1) {
        frame.style.translate = `${(x || 0) + byX}px ${(y || 0) + byY}px`;
      }
    }
    boxes[id] = { left: target?.left ?? left, top: target?.top ?? top, width, height };
  }
  return boxes;
}
