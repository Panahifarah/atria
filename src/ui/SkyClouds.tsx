import { useMemo } from 'preact/hooks';

const SIZE = 256;

/** Noise in several octaves that repeats at its edges, so that it can be tiled and drift forever. */
function cloudTile(cover: number): string {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = SIZE;
  const context = canvas.getContext('2d')!;
  const image = context.createImageData(SIZE, SIZE);
  const octaves = [4, 8, 16, 32, 64].map((cells) => ({
    cells,
    values: Float32Array.from({ length: cells * cells }, Math.random),
  }));
  const ease = (t: number) => t * t * (3 - 2 * t);
  for (let y = 0; y < SIZE; y++) {
    for (let x = 0; x < SIZE; x++) {
      let sum = 0;
      let weight = 0.5;
      for (const { cells, values } of octaves) {
        const gx = (x / SIZE) * cells;
        const gy = (y / SIZE) * cells;
        const left = Math.floor(gx);
        const top = Math.floor(gy);
        const tx = ease(gx - left);
        const ty = ease(gy - top);
        const at = (dx: number, dy: number) =>
          values[((top + dy) % cells) * cells + ((left + dx) % cells)]!;
        const above = at(0, 0) + (at(1, 0) - at(0, 0)) * tx;
        const below = at(0, 1) + (at(1, 1) - at(0, 1)) * tx;
        sum += (above + (below - above) * ty) * weight;
        weight /= 2;
      }
      // Below the cover is open sky. Above it the cloud thickens softly.
      const density = Math.min(1, Math.max(0, (sum / 0.97 - cover) / 0.28));
      image.data[(y * SIZE + x) * 4 + 3] = ease(density) * 255;
    }
  }
  context.putImageData(image, 0, 0);
  return `url(${canvas.toDataURL()})`;
}

/**
 * Two sheets of cloud, new in every tab, the higher one finer and slower. `cover` is from 0 to 1:
 * the lower it is, the more of the sky they take. They drift only when the sky may move.
 */
export function SkyClouds({ cover, moving }: { cover: number; moving: boolean }) {
  const sheets = useMemo(() => [cloudTile(cover + 0.04), cloudTile(cover)], [cover]);
  return (
    <div class="clouds" data-moving={moving || undefined}>
      {sheets.map((tile, index) => (
        <div class="cloud-sheet" style={{ maskImage: tile }} key={index} />
      ))}
    </div>
  );
}
