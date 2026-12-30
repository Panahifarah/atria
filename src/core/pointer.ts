/** How the mouse over a plugin frame, which the page cannot see, reaches what follows it. */
export const FRAME_POINTER = 'atria:frame-pointer';

export interface FramePointer {
  /** In the page's window, or null when the mouse left the frame. */
  point: { x: number; y: number } | null;
  /** When it happened, on the clock of `performance.timeOrigin`, which all frames share. */
  at: number;
}

let wanted = false;
const listeners = new Set<(wanted: boolean) => void>();

/** Whether something follows the mouse now. Until then, frames do not report where it is. */
export const framePointerWanted = () => wanted;

export function wantFramePointer(next: boolean): void {
  if (next === wanted) return;
  wanted = next;
  for (const listener of listeners) listener(next);
}

export function onFramePointerWanted(listener: (wanted: boolean) => void): void {
  listeners.add(listener);
}

/**
 * Checks what a frame says, which a plugin can write itself, and places it in the page. The point
 * is held inside the frame, so no plugin can claim the mouse is elsewhere, and the time is never
 * later than `now`, so none can make later reports look old. Null when damaged.
 */
export function framePointer(
  message: { point?: unknown; at?: unknown },
  frame: { left: number; top: number; width: number; height: number },
  now = performance.timeOrigin + performance.now(),
): FramePointer | null {
  if (typeof message.at !== 'number' || !Number.isFinite(message.at)) return null;
  const at = Math.min(message.at, now);
  if (message.point === null) return { point: null, at };
  const { x, y } = (message.point ?? {}) as { x?: unknown; y?: unknown };
  if (typeof x !== 'number' || typeof y !== 'number') return null;
  if (!Number.isFinite(x) || !Number.isFinite(y)) return null;
  const within = (value: number, size: number) => Math.min(size, Math.max(0, value));
  return {
    point: { x: frame.left + within(x, frame.width), y: frame.top + within(y, frame.height) },
    at,
  };
}
