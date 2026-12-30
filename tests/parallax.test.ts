import assert from 'node:assert/strict';
import { test } from 'node:test';
import { easeToward, parallaxTarget } from '../src/core/parallax.ts';
import { framePointer } from '../src/core/pointer.ts';
import { normalizeSettings } from '../src/core/settings.ts';

const size = { width: 1000, height: 800 };

test('the opening moves against the mouse, or with it, and no further than the edge', () => {
  assert.deepEqual(parallaxTarget({ x: 1000, y: 0 }, size, false), { x: -1, y: 1 });
  assert.deepEqual(parallaxTarget({ x: 1000, y: 0 }, size, true), { x: 1, y: -1 });
  assert.deepEqual(parallaxTarget({ x: 5000, y: 400 }, size, true), { x: 1, y: 0 });
});

test('easing arrives exactly, so that the frames stop', () => {
  const to = { x: 1, y: -1 };
  let at = { x: 0, y: 0 };
  for (let frame = 0; frame < 120 && at !== to; frame++) at = easeToward(at, to, 16);
  assert.equal(at, to);
});

test('parallax is off until chosen, and damaged values fall back', () => {
  const off = { enabled: false, strength: 'medium', follow: false };
  assert.deepEqual(normalizeSettings({}).background.parallax, off);
  const damaged = { background: { parallax: { enabled: 'yes', strength: 'huge', follow: 1 } } };
  assert.deepEqual(normalizeSettings(damaged).background.parallax, off);
});

test('a frame cannot place the mouse outside itself, and damaged reports are dropped', () => {
  const frame = { left: 100, top: 50, width: 200, height: 80 };
  const far = framePointer({ point: { x: 999, y: -5 }, at: 1 }, frame);
  assert.deepEqual(far, { point: { x: 300, y: 50 }, at: 1 });
  assert.deepEqual(framePointer({ point: null, at: 2 }, frame), { point: null, at: 2 });
  assert.equal(framePointer({ point: { x: NaN, y: 0 }, at: 1 }, frame), null);
  assert.equal(framePointer({ point: { x: 0, y: 0 } }, frame), null);
});

test('a frame cannot report from the future, which would silence later reports', () => {
  const frame = { left: 0, top: 0, width: 10, height: 10 };
  assert.equal(framePointer({ point: null, at: 1e300 }, frame, 5000)?.at, 5000);
  assert.equal(framePointer({ point: { x: 1, y: 1 }, at: 1e300 }, frame, 5000)?.at, 5000);
  assert.equal(framePointer({ point: null, at: 4000 }, frame, 5000)?.at, 4000);
});
