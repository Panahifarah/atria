/**
 * Rain and snow as numbers: where each particle is at a given time. A position follows from the
 * time alone, so a still picture and a moving one are drawn the same way.
 */

export type Precipitation = 'rain' | 'snow';

export interface Particle {
  /** Where it starts, from 0 to 1 across and down. */
  x: number;
  y: number;
  /** In pixels: the length of a drop, the radius of a flake. */
  size: number;
  /** Pixels a second. */
  speed: number;
  /** From 0 to 1. */
  alpha: number;
  /** Where a flake is in its sway. */
  phase: number;
}

/** The same numbers on every run, so the sky does not jump when it is drawn again. */
function random(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Square pixels of sky for each particle. */
const ROOM = { rain: 2400, snow: 2800 } as const;

/** `near` particles are fewer, larger, faster and clearer than far ones. */
export function particlesFor(
  kind: Precipitation,
  near: boolean,
  area: number,
  heavy = false,
): Particle[] {
  const count = Math.min(
    400,
    Math.round((area / ROOM[kind]) * (near ? 0.35 : 0.65) * (heavy ? 1.6 : 1)),
  );
  const next = random(near ? 7 : 11);
  const between = (from: number, to: number) => from + next() * (to - from);
  return Array.from({ length: count }, () => ({
    x: next(),
    y: next(),
    size:
      kind === 'rain'
        ? between(near ? 12 : 6, near ? 22 : 11)
        : between(near ? 1.4 : 0.7, near ? 2.8 : 1.4),
    speed:
      kind === 'rain'
        ? between(near ? 520 : 320, near ? 700 : 430)
        : between(near ? 34 : 18, near ? 55 : 30),
    alpha: between(near ? 0.55 : 0.3, near ? 0.95 : 0.65),
    phase: between(0, Math.PI * 2),
  }));
}

/** Sideways pixels for each pixel a drop falls. */
export const SLANT = 0.18;

const wrap = (value: number, size: number) => ((value % size) + size) % size;

export function positionAt(
  particle: Particle,
  kind: Precipitation,
  seconds: number,
  width: number,
  height: number,
) {
  const fallen = particle.speed * seconds;
  const drift =
    kind === 'rain'
      ? -fallen * SLANT
      : Math.sin(seconds * 0.8 + particle.phase) * particle.size * 5;
  return {
    x: wrap(particle.x * width + drift, width),
    y: wrap(particle.y * height + fallen, height),
  };
}
