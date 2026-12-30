import type { ComponentChildren } from 'preact';
import { useEffect, useId, useLayoutEffect, useRef } from 'preact/hooks';
import { t } from '../../core/i18n.ts';

export function Section({ title, children }: { title: string; children: ComponentChildren }) {
  return (
    <section class="section">
      <h3>{title}</h3>
      {children}
    </section>
  );
}

interface Option<T extends string> {
  value: T;
  label: string;
}

/** A single choice shown as a row of options. */
export function Choice<T extends string>(props: {
  label: string;
  /** For a choice whose section heading already says the same. */
  hideLabel?: boolean;
  value: T;
  options: readonly Option<T>[];
  onChange: (value: T) => void;
}) {
  const name = useId();
  const row = useRef<HTMLDivElement>(null);
  const moving = useRef(0);
  // The mark covers the chosen option, measured inside the 3px padding of the row.
  useLayoutEffect(() => {
    const element = row.current!;
    const place = () => {
      const chosen = element.querySelector<HTMLElement>(':checked + span');
      if (!chosen) return element.style.removeProperty('--mark-left');
      // Measured on the screen: each option is placed within its own label.
      const row = element.getBoundingClientRect();
      const option = chosen.getBoundingClientRect();
      element.style.setProperty('--mark-left', `${option.left - row.left - 3}px`);
      element.style.setProperty('--mark-right', `${row.right - option.right - 3}px`);
    };
    place();
    const observer = new ResizeObserver(place);
    observer.observe(element);
    return () => observer.disconnect();
    // Placed after every render: a change of language mirrors the options without resizing the row.
  });
  useEffect(() => () => clearTimeout(moving.current), []);

  return (
    <fieldset class="field">
      <legend class={props.hideLabel ? 'visually-hidden' : undefined}>{props.label}</legend>
      <div class="choice" ref={row}>
        {props.options.map(({ value, label }) => (
          <label key={value}>
            <input
              type="radio"
              name={name}
              checked={value === props.value}
              onChange={() => {
                // Only a choice made here slides the mark; one from another tab shows at once.
                const element = row.current!;
                element.dataset.moving = '';
                clearTimeout(moving.current);
                moving.current = window.setTimeout(() => delete element.dataset.moving, 500);
                props.onChange(value);
              }}
            />
            <span>{label}</span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}

export function Select<T extends string>(props: {
  label: string;
  value: T;
  options: readonly Option<T>[];
  onChange: (value: T) => void;
}) {
  return (
    <label class="field field-row">
      <span>{props.label}</span>
      <select
        value={props.value}
        onChange={(event) => props.onChange(event.currentTarget.value as T)}
      >
        {props.options.map(({ value, label }) => (
          <option key={value} value={value}>
            {label}
          </option>
        ))}
      </select>
    </label>
  );
}

export function Toggle(props: {
  label: string;
  hint?: string;
  checked: boolean;
  disabled?: boolean;
  onChange: (checked: boolean) => void;
}) {
  return (
    <label class="field field-row">
      <span>
        {props.label}
        {props.hint && <small>{props.hint}</small>}
      </span>
      <input
        type="checkbox"
        role="switch"
        class="switch"
        checked={props.checked}
        disabled={props.disabled}
        onChange={(event) => props.onChange(event.currentTarget.checked)}
      />
    </label>
  );
}

/** How long a step button is held before it repeats, and how fast it repeats then. */
const HOLD = 400;
const REPEAT = 70;

/**
 * A number with a button on each side to step it by one. A held button repeats, the number can
 * be typed, and the arrow keys step it. A number out of range becomes the nearest allowed one, and
 * an empty box gets the last value back, so it always shows what is saved.
 */
export function NumberField(props: {
  label: string;
  hint?: string;
  value: number;
  min?: number;
  max?: number;
  onChange: (value: number) => void;
}) {
  const id = useId();
  const { min = -Infinity, max = Infinity } = props;
  const fit = (value: number) => Math.min(max, Math.max(min, value));
  // The value as last set here, so that a held button counts on before the next render.
  const latest = useRef(props.value);
  latest.current = props.value;
  const timer = useRef(0);
  // A held button has stepped already, so the click when it is let go does not step again.
  const held = useRef(false);
  const stop = () => clearTimeout(timer.current);
  useEffect(() => stop, []);

  const step = (by: number) => {
    const next = fit(latest.current + by);
    if (next === latest.current) return false;
    latest.current = next;
    props.onChange(next);
    return true;
  };
  const button = (by: number) => {
    const limit = by < 0 ? props.value <= min : props.value >= max;
    return (
      <button
        type="button"
        aria-label={t(by < 0 ? 'field.decrease' : 'field.increase')}
        // Still focusable at the limit, so the focus stays where a held button left it.
        aria-disabled={limit ? 'true' : undefined}
        onPointerDown={(event) => {
          if (event.button !== 0) return;
          held.current = false;
          const repeat = (delay: number) => {
            timer.current = window.setTimeout(() => {
              held.current = true;
              if (step(by)) repeat(REPEAT);
            }, delay);
          };
          repeat(HOLD);
        }}
        onPointerUp={stop}
        onPointerLeave={stop}
        onPointerCancel={stop}
        onClick={() => {
          if (held.current) held.current = false;
          else step(by);
        }}
      >
        <svg viewBox="0 0 16 16" aria-hidden="true">
          <path d={by < 0 ? 'M3 8h10' : 'M3 8h10M8 3v10'} />
        </svg>
      </button>
    );
  };

  return (
    <div class="field field-row">
      <label for={id}>
        {props.label}
        {props.hint && <small>{props.hint}</small>}
      </label>
      <div class="stepper">
        {button(-1)}
        <input
          id={id}
          type="number"
          min={props.min}
          max={props.max}
          value={props.value}
          onChange={({ currentTarget }) => {
            const entered = currentTarget.valueAsNumber;
            const next = Number.isNaN(entered) ? props.value : fit(entered);
            currentTarget.value = String(next);
            if (next !== props.value) props.onChange(next);
          }}
        />
        {button(1)}
      </div>
    </div>
  );
}
