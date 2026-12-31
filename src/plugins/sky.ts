import { SKY_CONDITIONS, type SkyCondition } from '../plugin-api/types.ts';

export interface Sky {
  condition: SkyCondition;
  /** Whether rain and snow fall, or are drawn still. */
  moving: boolean;
}

/** What running plugins ask the sky to show. Kept in memory only: it ends with the plugin. */
const asked = new Map<string, Sky>();
const listeners = new Set<() => void>();
/** Set from debug mode, over whatever plugins ask. */
let preview: Sky | null = null;

/** The latest request wins, and taking it away brings back the one before. */
export const currentSky = (): Sky | null => preview ?? [...asked.values()].at(-1) ?? null;

const changed = () => {
  for (const listener of listeners) listener();
};

export function setSky(id: string, condition: unknown, moving?: unknown): void {
  if (condition === null) {
    if (asked.delete(id)) changed();
    return;
  }
  if (!SKY_CONDITIONS.includes(condition as SkyCondition)) {
    throw new Error(`The sky shows ${SKY_CONDITIONS.join(', ')} or null.`);
  }
  const next = { condition: condition as SkyCondition, moving: moving === true };
  const before = asked.get(id);
  // Saying the same again keeps its turn, so a plugin that refreshes does not take over.
  if (before?.condition === next.condition && before.moving === next.moving) return;
  asked.delete(id);
  asked.set(id, next);
  changed();
}

export function previewSky(sky: Sky | null): void {
  preview = sky;
  changed();
}

export function onSkyChange(listener: () => void): () => void {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}
