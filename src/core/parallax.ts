import type { ParallaxStrength } from './settings.ts';

/** The furthest each edge of the opening moves from the middle, in pixels. */
export const PARALLAX_DEPTH: Record<ParallaxStrength, number> = {
  subtle: 8,
  medium: 18,
  strong: 32,
};

/** How quickly the opening follows, in milliseconds. A larger number is slower. */
export const FOLLOW_EASE = 120;
/** The same while the mouse is away, and just after it came back. */
export const AWAY_EASE = 700;

/** Each axis from -1 to 1. */
export interface Offset {
  x: number;
  y: number;
}

const clamp = (value: number) => Math.min(1, Math.max(-1, value));

/**
 * Where the opening belongs for a pointer in a window. Like a real opening with the sky far behind
 * it, it moves against the viewer, unless `follow` turns that around.
 */
export function parallaxTarget(
  pointer: Offset,
  size: { width: number; height: number },
  follow: boolean,
): Offset {
  const way = follow ? 1 : -1;
  return {
    x: clamp((pointer.x / size.width) * 2 - 1) * way,
    y: clamp((pointer.y / size.height) * 2 - 1) * way,
  };
}

/** One frame toward the target, the same at any frame rate. Arrives exactly, so that it can stop. */
export function easeToward(
  from: Offset,
  to: Offset,
  milliseconds: number,
  ease = FOLLOW_EASE,
): Offset {
  const share = 1 - Math.exp(-milliseconds / ease);
  const next = { x: from.x + (to.x - from.x) * share, y: from.y + (to.y - from.y) * share };
  return Math.abs(to.x - next.x) < 0.002 && Math.abs(to.y - next.y) < 0.002 ? to : next;
}
