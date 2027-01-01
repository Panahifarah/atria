import assert from 'node:assert/strict';
import { test } from 'node:test';
import { particlesFor, positionAt } from '../src/core/particles.ts';
import { skyFor, skyIntensity } from '../plugins/weather/main.js';
import { currentSky, onSkyChange, previewSky, setSky } from '../src/plugins/sky.ts';

test('the latest change wins, and each plugin takes back only its own', () => {
  let changes = 0;
  const stop = onSkyChange(() => changes++);
  setSky('a', 'rain');
  setSky('b', 'snow');
  setSky('a', 'rain');
  assert.equal(currentSky()?.condition ?? null, 'snow');
  setSky('b', null);
  assert.equal(currentSky()?.condition ?? null, 'rain');
  setSky('a', null);
  setSky('a', null);
  assert.equal(currentSky()?.condition ?? null, null);
  assert.equal(changes, 4);
  stop();
});

test('the sky refuses anything but its conditions', () => {
  for (const value of ['hail', undefined, 1, { sky: 'rain' }]) {
    assert.throws(() => setSky('a', value));
  }
  assert.equal(currentSky()?.condition ?? null, null);
});

test('weather codes map to what the sky can show', () => {
  assert.deepEqual([0, 2, 3, 45, 55, 82, 75, 86, 95, 1234].map(skyFor), [
    'clear',
    'partly',
    'cloudy',
    'fog',
    'rain',
    'rain',
    'snow',
    'snow',
    'storm',
    'cloudy',
  ]);
});

test('a preview from debug mode goes over the plugins until it is taken away', () => {
  setSky('a', 'fog');
  previewSky({ condition: 'snow', moving: true });
  assert.deepEqual(currentSky(), { condition: 'snow', moving: true });
  previewSky(null);
  assert.deepEqual(currentSky(), { condition: 'fog', moving: false });
  setSky('a', null);
});

test('particles fall, and stay inside the sky', () => {
  for (const kind of ['rain', 'snow'] as const) {
    const [particle] = particlesFor(kind, true, 100_000);
    for (const seconds of [0, 1, 3600]) {
      const { x, y } = positionAt(particle!, kind, seconds, 400, 250);
      assert.ok(x >= 0 && x < 400 && y >= 0 && y < 250, `${kind} at ${x}, ${y}`);
    }
  }
  assert.ok(
    particlesFor('rain', false, 100_000, 'heavy').length >
      particlesFor('rain', false, 100_000).length,
  );
});

test('rain and snow take a known intensity, from the weather code or a plugin', () => {
  assert.deepEqual([53, 61, 63, 65].map(skyIntensity), ['drizzle', 'light', undefined, 'heavy']);
  setSky('a', 'rain', true, 'heavy');
  assert.equal(currentSky()?.intensity, 'heavy');
  setSky('a', 'rain', true, 'biblical');
  assert.equal(currentSky()?.intensity, undefined);
  setSky('a', null);
});
