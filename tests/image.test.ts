import assert from 'node:assert/strict';
import { test } from 'node:test';
import { measureBrightness } from '../src/core/image.ts';
import { paintFrom } from '../src/core/paint.ts';
import { normalizeSettings } from '../src/core/settings.ts';

const pixels = (...values: number[][]) => new Uint8ClampedArray(values.flat());
const close = (actual: number, expected: number, message?: string) =>
  assert.ok(
    Math.abs(actual - expected) < 1e-6,
    message ?? `${actual} should be close to ${expected}`,
  );

test('opaque pixels are measured as they are', () => {
  const white = measureBrightness(pixels([255, 255, 255, 255]));
  close(white.luminance, 1);
  close(white.opacity, 1);
  close(measureBrightness(pixels([0, 0, 0, 255])).luminance, 0);
  close(measureBrightness(pixels([255, 0, 0, 255])).luminance, 0.2126);
});

test('transparent pixels count as black and let the color behind show through', () => {
  // Fully transparent pixels can hold any color. It must not count.
  const clear = measureBrightness(pixels([255, 255, 255, 0]));
  close(clear.luminance, 0);
  close(clear.opacity, 0);
  const half = measureBrightness(pixels([255, 255, 255, 255], [0, 0, 0, 0]));
  close(half.luminance, 0.5);
  close(half.opacity, 0.5);
  const partly = measureBrightness(pixels([255, 255, 255, 51]));
  close(partly.luminance, 0.2);
  close(partly.opacity, 0.2);
});

test('the page mixes the image with the current color', () => {
  const luminance = (imageLuminance: number, imageOpacity: number | undefined, color: string) =>
    paintFrom(
      normalizeSettings({
        background: { kind: 'image', imageId: 'a', imageLuminance, imageOpacity, color },
      }),
    ).luminance!;
  // A fully transparent image is as bright as the color, and follows it when the color changes.
  close(luminance(0, 0, '#ffffff'), 1);
  close(luminance(0, 0, '#000000'), 0);
  close(luminance(0, 0, '#e8e4ee'), (0.2126 * 0xe8 + 0.7152 * 0xe4 + 0.0722 * 0xee) / 255);
  // Half of it opaque white, half transparent over black.
  close(luminance(0.5, 0.5, '#000000'), 0.5);
  close(luminance(0.5, 0.5, '#ffffff'), 1);
  // An opaque image does not depend on the color.
  close(luminance(0.3, 1, '#ffffff'), 0.3);
  // Settings saved before opacity was measured keep the brightness they had.
  close(luminance(0.3, undefined, '#ffffff'), 0.3);
});
