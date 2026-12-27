/** How the mouse over a plugin frame, which the page cannot see, reaches what follows it. */
export const FRAME_POINTER = 'atria:frame-pointer';

export interface FramePointer {
  /** In the page's window, or null when the mouse left the frame. */
  point: { x: number; y: number } | null;
  /** When it happened, on the clock of `performance.timeOrigin`, which all frames share. */
  at: number;
}

/**
 * Checks what a frame says, which a plugin can write itself, and places it in the page. The point
 * is held inside the frame, so no plugin can claim the mouse is elsewhere. Null when damaged.
 */
export function framePointer(
  message: { point?: unknown; at?: unknown },
  frame: { left: number; top: number; width: number; height: number },
): FramePointer | null {
  const { at } = message;
  if (typeof at !== 'number' || !Number.isFinite(at)) return null;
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
