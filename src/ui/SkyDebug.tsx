import { useState } from 'preact/hooks';
import { SKY_CONDITIONS, type SkyCondition } from '../plugin-api/types.ts';
import { previewSky } from '../plugins/sky.ts';

/**
 * Debug mode only: shows any condition in the open sky without waiting for the weather. It lasts
 * as long as the tab and writes nothing. In English, like the rest of debug mode.
 */
export function SkyDebug() {
  const [condition, setCondition] = useState<SkyCondition | ''>('');
  const [moving, setMoving] = useState(true);
  const show = (next: SkyCondition | '', move: boolean) => {
    setCondition(next);
    setMoving(move);
    previewSky(next ? { condition: next, moving: move } : null);
  };
  return (
    <fieldset class="sky-debug" lang="en" dir="ltr">
      <legend class="visually-hidden">Sky preview</legend>
      <label>
        Sky
        <select
          value={condition}
          onChange={(event) => show(event.currentTarget.value as SkyCondition | '', moving)}
        >
          <option value="">From plugins</option>
          {SKY_CONDITIONS.map((value) => (
            <option key={value} value={value}>
              {value}
            </option>
          ))}
        </select>
      </label>
      <label>
        <input
          type="checkbox"
          checked={moving}
          onChange={(event) => show(condition, event.currentTarget.checked)}
        />
        Moving
      </label>
    </fieldset>
  );
}
