import type { FreePosition } from '../plugins/registry.ts';

export interface Size {
  width: number;
  height: number;
}
export interface Rect extends Size {
  left: number;
  top: number;
}

/** Space that stays free around the search bar. */
const MARGIN = 16;
/** How far the fixed places are from the edges of the page, see page.css. */
const EDGE = 24;
/** How close to a line a dragged widget has to come to snap to it, in pixels. */
const SNAP = 6;
const clamp = (value: number, max: number) => Math.min(Math.max(value, 0), Math.max(max, 0));

/**
 * The nearest place inside the page that does not cover the search bar. Above or below it if the
 * widget fits there, else beside it. A widget too large for any of these ends up behind the bar.
 */
export function keepClear(rect: Rect, page: Size, search: Rect): Rect {
  const { width, height } = rect;
  const left = clamp(rect.left, page.width - width);
  const top = clamp(rect.top, page.height - height);
  const free = { left, top, width, height };

  const above = search.top - MARGIN - height;
  const below = search.top + search.height + MARGIN;
  const before = search.left - MARGIN - width;
  const after = search.left + search.width + MARGIN;
  if (top <= above || top >= below || left <= before || left >= after) return free;

  const nearest = (options: number[], max: number, from: number) =>
    options
      .filter((option) => option >= 0 && option <= max)
      .sort((a, b) => Math.abs(a - from) - Math.abs(b - from))[0];
  const row = nearest([above, below], page.height - height, top);
  if (row !== undefined) return { ...free, top: row };
  const column = nearest([before, after], page.width - width, left);
  return column === undefined ? free : { ...free, left: column };
}

/** Lines that a widget lines up with, where to draw them while it is dragged. */
export interface Guides {
  x?: number;
  y?: number;
}

/**
 * Moves a widget onto a line it comes close to: the middle of the page, the margins of the fixed
 * places, the sides of the search bar, or an edge or the middle of another widget.
 */
export function snapTo(rect: Rect, others: Rect[], page: Size, search: Rect) {
  const nearest = (lines: number[], start: number, size: number) => {
    let best: { line: number; by: number } | undefined;
    for (const line of lines) {
      for (const edge of [start, start + size / 2, start + size]) {
        const by = line - edge;
        if (Math.abs(by) <= SNAP && (!best || Math.abs(by) < Math.abs(best.by))) {
          best = { line, by };
        }
      }
    }
    return best;
  };
  const across = (each: Rect) => [each.left, each.left + each.width / 2, each.left + each.width];
  const down = (each: Rect) => [each.top, each.top + each.height / 2, each.top + each.height];
  const x = nearest(
    [EDGE, page.width / 2, page.width - EDGE, search.left, search.left + search.width].concat(
      others.flatMap(across),
    ),
    rect.left,
    rect.width,
  );
  const y = nearest([EDGE, page.height - EDGE].concat(others.flatMap(down)), rect.top, rect.height);
  const guides: Guides = {};
  if (x) guides.x = x.line;
  if (y) guides.y = y.line;
  return {
    rect: { ...rect, left: rect.left + (x?.by ?? 0), top: rect.top + (y?.by ?? 0) },
    guides,
  };
}

/** Shares of the space that is left over, so that a widget stays inside a page of any size. */
export function positionOf({ left, top, width, height }: Rect, page: Size): FreePosition {
  const share = (value: number, space: number) =>
    space > 0 ? Math.round(clamp(value / space, 1) * 1e4) / 1e4 : 0;
  return { x: share(left, page.width - width), y: share(top, page.height - height) };
}

export const rectAt = ({ x, y }: FreePosition, { width, height }: Size, page: Size): Rect => ({
  left: x * (page.width - width),
  top: y * (page.height - height),
  width,
  height,
});

export const pageSize = (): Size => ({
  width: document.documentElement.clientWidth,
  height: window.innerHeight,
});

/** Keeps freely placed widgets where they belong while the page and the widgets change size. */
export class FreeLayout {
  readonly #positions = new Map<HTMLElement, FreePosition>();
  readonly #search: HTMLElement;
  readonly #observer = new ResizeObserver(() => this.#update());

  /** `area` is an element that covers the whole page. */
  constructor(area: HTMLElement, search: HTMLElement) {
    this.#search = search;
    this.#observer.observe(area);
    this.#observer.observe(search);
  }

  place(frame: HTMLElement, position: FreePosition): void {
    this.#positions.set(frame, position);
    this.#observer.observe(frame);
    this.#apply(frame, position);
    // Arranging moves a widget with this until its new position is saved.
    frame.style.translate = '';
  }

  #update(): void {
    for (const [frame, position] of this.#positions) {
      if (frame.isConnected) this.#apply(frame, position);
      else {
        this.#positions.delete(frame);
        this.#observer.unobserve(frame);
      }
    }
  }

  #apply(frame: HTMLElement, position: FreePosition): void {
    const page = pageSize();
    const size = { width: frame.offsetWidth, height: frame.offsetHeight };
    const { left, top } = keepClear(
      rectAt(position, size, page),
      page,
      this.#search.getBoundingClientRect(),
    );
    frame.style.left = `${left}px`;
    frame.style.top = `${top}px`;
  }
}
