import assert from 'node:assert/strict';
import { test } from 'node:test';
import { averageLuminance } from '../src/core/image.ts';

const pixels = (...values: number[][]) => new Uint8ClampedArray(values.flat());
const close = (actual: number, expected: number, message?: string) =>
  assert.ok(
    Math.abs(actual - expected) < 1e-6,
    message ?? `${actual} should be close to ${expected}`,
  );

test('opaque pixels do not depend on the background color', () => {
  close(averageLuminance(pixels([255, 255, 255, 255]), '#000000'), 1);
  close(averageLuminance(pixels([0, 0, 0, 255]), '#ffffff'), 0);
  close(averageLuminance(pixels([255, 0, 0, 255]), '#2e4a66'), 0.2126);
});

test('fully transparent pixels take the background color', () => {
  const clear = pixels([0, 0, 0, 0]);
  close(averageLuminance(clear, '#ffffff'), 1);
  close(averageLuminance(clear, '#000000'), 0);
  close(averageLuminance(clear, '#2e4a66'), (0.2126 * 0x2e + 0.7152 * 0x4a + 0.0722 * 0x66) / 255);
});

test('partly transparent pixels blend with the background color', () => {
  const halfBlack = pixels([0, 0, 0, 128]);
  close(averageLuminance(halfBlack, '#ffffff'), 127 / 255);
  close(averageLuminance(pixels([255, 255, 255, 128]), '#000000'), 128 / 255);
});
