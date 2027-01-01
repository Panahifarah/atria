import { useState } from 'preact/hooks';
import { previewHour } from '../core/paint.ts';
import {
  SKY_CONDITIONS,
  SKY_INTENSITIES,
  type SkyCondition,
  type SkyIntensity,
} from '../plugin-api/types.ts';
import { previewSky } from '../plugins/sky.ts';

/**
 * Debug mode only: shows any condition and hour in the open sky without waiting for them. It lasts
 * as long as the tab and writes nothing. In English, like the rest of debug mode.
 */
export function SkyDebug() {
  const [condition, setCondition] = useState<SkyCondition | ''>('');
  const [moving, setMoving] = useState(true);
  const [hour, setHour] = useState<number | null>(null);
  const turn = (next: number | null) => {
    setHour(next);
    previewHour(next);
  };
  const [intensity, setIntensity] = useState<SkyIntensity>('moderate');
  const show = (next: SkyCondition | '', move: boolean, hard = intensity) => {
    setIntensity(hard);
    setCondition(next);
    setMoving(move);
    // A storm starts out heavy, as it shows without an intensity.
    const falls = next === 'rain' || next === 'snow' || next === 'storm';
    previewSky(
      next ? { condition: next, moving: move, intensity: falls ? hard : undefined } : null,
    );
  };
  return (
    <fieldset class="sky-debug" lang="en" dir="ltr">
      <legend class="visually-hidden">Sky preview</legend>
      <label>
        Sky
        <select
          value={condition}
          onChange={(event) => {
            const next = event.currentTarget.value as SkyCondition | '';
            show(next, moving, next === 'storm' ? 'heavy' : 'moderate');
          }}
        >
          <option value="">From plugins</option>
          {SKY_CONDITIONS.map((value) => (
            <option key={value} value={value}>
              {value}
            </option>
          ))}
        </select>
      </label>
      {(condition === 'rain' || condition === 'snow' || condition === 'storm') && (
        <label>
          Intensity
          <select
            value={intensity}
            onChange={(event) => show(condition, moving, event.currentTarget.value as SkyIntensity)}
          >
            {SKY_INTENSITIES.map((value) => (
              <option key={value} value={value}>
                {value}
              </option>
            ))}
          </select>
        </label>
      )}
      <label>
        <input
          type="checkbox"
          checked={moving}
          onChange={(event) => show(condition, event.currentTarget.checked)}
        />
        Moving
      </label>
      <label>
        Time
        <input
          type="range"
          min="0"
          max="23"
          value={hour ?? new Date().getHours()}
          aria-valuetext={hour === null ? 'From clock' : `${hour}:00`}
          onInput={(event) => turn(Number(event.currentTarget.value))}
        />
        <output>{hour === null ? 'Clock' : `${String(hour).padStart(2, '0')}:00`}</output>
      </label>
      <button type="button" disabled={hour === null} onClick={() => turn(null)}>
        Use clock
      </button>
    </fieldset>
  );
}
