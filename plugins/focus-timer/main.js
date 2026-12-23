// @ts-check
/** @import { AtriaPlugin } from '../../src/plugin-api/types.ts' */

/**
 * @typedef {'work' | 'short' | 'long'} Mode
 * @typedef {{ work: number, short: number, long: number, longEvery: number }} Lengths
 *   Minutes for each mode, and after how many work sessions the long break comes.
 * @typedef {Partial<Record<Mode, number>>} Kept
 * @typedef {{ mode: Mode, endsAt: number | null, left: number | null, kept: Kept, sessions: number, day: string }} State
 *   `endsAt` while running; `left`, in milliseconds, while paused; neither when not started.
 *   `kept` holds what is left of the other modes, left midway. `sessions` counts the work sessions
 *   finished on `day`.
 */

export const MODES = /** @type {const} */ (['work', 'short', 'long']);
const MINUTE = 60_000;

/** @type {State} */
export const START = { mode: 'work', endsAt: null, left: null, kept: {}, sessions: 0, day: '' };

/** A local calendar day, so that the count starts again each morning. */
export const dayOf = (/** @type {number} */ time) => {
  const date = new Date(time);
  return `${date.getFullYear()}-${date.getMonth() + 1}-${date.getDate()}`;
};

const isTime = (/** @type {unknown} */ value) =>
  typeof value === 'number' && Number.isFinite(value) && value >= 0;

/**
 * The stored state, checked, or the start when there is none or it is damaged.
 * @param {unknown} value
 * @returns {State}
 */
export function asState(value) {
  if (typeof value !== 'object' || value === null) return START;
  const { mode, endsAt, left, kept, sessions, day } = /** @type {Record<string, unknown>} */ (
    value
  );
  /** @type {Kept} */
  const modesLeft = {};
  if (typeof kept === 'object' && kept !== null) {
    for (const each of MODES) {
      const time = /** @type {Record<string, unknown>} */ (kept)[each];
      if (isTime(time) && /** @type {number} */ (time) > 0)
        modesLeft[each] = /** @type {number} */ (time);
    }
  }
  return {
    mode: MODES.includes(/** @type {Mode} */ (mode)) ? /** @type {Mode} */ (mode) : 'work',
    endsAt: isTime(endsAt) ? /** @type {number} */ (endsAt) : null,
    left: isTime(left) && !isTime(endsAt) ? /** @type {number} */ (left) : null,
    kept: modesLeft,
    sessions:
      typeof sessions === 'number' && Number.isInteger(sessions) && sessions >= 0 ? sessions : 0,
    day: typeof day === 'string' ? day : '',
  };
}

/**
 * The lengths from the settings, in whole minutes within the limits of the manifest.
 * @param {Record<string, unknown>} settings
 * @returns {Lengths}
 */
export function lengthsFrom(settings) {
  /** @type {(key: string, fallback: number, max: number) => number} */
  const minutes = (key, fallback, max) => {
    const value = settings[key];
    return typeof value === 'number' && Number.isFinite(value)
      ? Math.min(max, Math.max(1, Math.round(value)))
      : fallback;
  };
  return {
    work: minutes('work', 25, 180),
    short: minutes('short', 5, 60),
    long: minutes('long', 15, 60),
    longEvery: minutes('longEvery', 4, 12),
  };
}

/**
 * Milliseconds left: counted from the end time, never by ticks, which background tabs slow down.
 * @param {State} state
 * @param {Lengths} lengths
 * @param {number} now
 */
export const remaining = (state, lengths, now) =>
  state.endsAt !== null
    ? Math.max(0, state.endsAt - now)
    : (state.left ?? lengths[state.mode] * MINUTE);

/** Sessions finished today; yesterday's do not count. */
export const sessionsToday = (/** @type {State} */ state, /** @type {number} */ now) =>
  state.day === dayOf(now) ? state.sessions : 0;

/** @type {(state: State, lengths: Lengths, now: number) => State} */
export const start = (state, lengths, now) =>
  state.endsAt !== null
    ? state
    : { ...state, endsAt: now + remaining(state, lengths, now), left: null };

/** @type {(state: State, now: number) => State} */
export const pause = (state, now) =>
  state.endsAt === null ? state : { ...state, endsAt: null, left: Math.max(0, state.endsAt - now) };

/** Back to the full length of the current mode, from the settings as they are now. */
export const reset = (/** @type {State} */ state) => ({ ...state, endsAt: null, left: null });

/**
 * The kept times without one mode's.
 * @param {Kept} kept
 * @param {Mode} mode
 * @returns {Kept}
 */
const without = (kept, mode) => {
  const rest = { ...kept };
  delete rest[mode];
  return rest;
};

/**
 * Another mode. The one left midway keeps what is left of it, paused, and the chosen one goes on
 * from where it was left, or starts in full.
 * @param {State} state
 * @param {Mode} mode
 * @param {number} now
 * @returns {State}
 */
export function choose(state, mode, now) {
  if (mode === state.mode) return state;
  const left = state.endsAt !== null ? Math.max(0, state.endsAt - now) : state.left;
  const kept = without(state.kept, mode);
  if (left) kept[state.mode] = left;
  return { ...state, mode, endsAt: null, left: state.kept[mode] ?? null, kept };
}

/**
 * What follows a finished interval: after work a break, the long one every so many sessions, and
 * after a break work again, waiting to be started. Only the stored state decides the result, so
 * every open tab that notices the end writes the same thing, and a session is counted once.
 * @param {State} state
 * @param {Lengths} lengths
 * @returns {State}
 */
export function finish(state, lengths) {
  if (state.endsAt === null) return state;
  // The next interval starts in full, even if it was left midway before.
  if (state.mode !== 'work') {
    return { ...state, mode: 'work', endsAt: null, left: null, kept: without(state.kept, 'work') };
  }
  const day = dayOf(state.endsAt);
  const sessions = (state.day === day ? state.sessions : 0) + 1;
  const mode = sessions % lengths.longEvery === 0 ? 'long' : 'short';
  return { mode, endsAt: null, left: null, kept: without(state.kept, mode), sessions, day };
}

/**
 * Whether another tab saved the end of the interval this tab shows. The tab that notices an end
 * first may be one in the background, so the others say it too.
 * @param {State} before what this tab had
 * @param {State} after what another tab saved
 * @param {Lengths} lengths
 * @param {number} now
 */
export function endedElsewhere(before, after, lengths, now) {
  if (before.endsAt === null || before.endsAt > now) return false;
  const finished = finish(before, lengths);
  return (
    after.mode === finished.mode &&
    after.endsAt === null &&
    after.left === null &&
    MODES.every((mode) => after.kept[mode] === finished.kept[mode]) &&
    after.sessions === finished.sessions &&
    after.day === finished.day
  );
}

const STYLE = `
  #root { padding: 12px 14px 14px; border-radius: var(--atria-radius); background: var(--atria-surface); }
  .modes {
    position: relative; isolation: isolate; display: flex; gap: 2px; padding: 2px;
    border-radius: var(--atria-radius); background: var(--atria-surface);
  }
  /* The mark under the chosen mode, cut out of one layer so that it can slide to another. */
  .modes::before {
    content: ''; position: absolute; inset: 2px; z-index: -1; background: var(--atria-accent);
    clip-path: inset(0 var(--mark-end, 100%) 0 var(--mark-start, 0) round var(--atria-radius-inner));
  }
  .modes[data-moving]::before { transition: clip-path var(--atria-duration) var(--atria-ease); }
  .modes button {
    flex: 1; padding: 5px 4px; border: 0; border-radius: var(--atria-radius-inner); background: none;
    color: var(--atria-ink-soft); font-size: 13px; transition: color var(--atria-duration) var(--atria-ease);
  }
  .modes button:hover { color: var(--atria-ink); }
  .modes button[aria-pressed=true] { color: var(--atria-on-accent); }
  /* In high contrast the mark is drawn in the user's highlight, which would otherwise be dropped. */
  @media (forced-colors: active) {
    .modes::before { forced-color-adjust: none; background: Highlight; }
    .modes button[aria-pressed=true] { forced-color-adjust: none; color: HighlightText; }
  }
  .time {
    margin: 10px 0 8px; font-size: 52px; font-weight: 300; line-height: 1; text-align: center;
    font-variant-numeric: tabular-nums; unicode-bidi: isolate; direction: ltr;
  }
  .actions { display: flex; justify-content: center; gap: 8px; }
  .actions button {
    min-width: 84px; padding: 7px 14px; border: 1px solid var(--atria-line); border-radius: var(--atria-radius);
    background: none; color: var(--atria-ink);
  }
  .actions button.primary { border-color: transparent; background: var(--atria-accent); color: var(--atria-on-accent); }
  .actions button:hover { border-color: var(--atria-ink-soft); }
  .actions button.primary:hover { border-color: transparent; }
  p { margin: 10px 0 0; color: var(--atria-ink-soft); font-size: 13px; text-align: center; }
  /* At the top, so that it never adds to the height that the frame follows. */
  .visually-hidden {
    position: absolute; top: 0; width: 1px; height: 1px; margin: 0; overflow: hidden;
    clip-path: inset(50%);
  }
  :root[data-compact='true'] #root {
    display: flex; align-items: center; justify-content: space-between; gap: 10px;
    padding: 8px 12px;
  }
  :root[data-compact='true'] .modes,
  :root[data-compact='true'] .reset,
  :root[data-compact='true'] .sessions { display: none; }
  :root[data-compact='true'] .time { margin: 0; font-size: 26px; text-align: start; }
  :root[data-compact='true'] .actions button { min-width: 72px; padding: 5px 12px; }
`;

const TEXTS = {
  en: {
    modes: 'Interval',
    work: 'Focus',
    short: 'Short break',
    long: 'Long break',
    start: 'Start',
    resume: 'Resume',
    pause: 'Pause',
    reset: 'Reset',
    timeLeft: 'Time left',
    sessions: (/** @type {number} */ count) =>
      count === 0
        ? 'No focus sessions yet today'
        : count === 1
          ? '1 focus session today'
          : `${count} focus sessions today`,
    workDone: 'Focus session done. Time for a break.',
    breakDone: 'Break over. Ready to focus again.',
  },
  fa: {
    modes: 'بازه',
    work: 'تمرکز',
    short: 'استراحت کوتاه',
    long: 'استراحت بلند',
    start: 'شروع',
    resume: 'ادامه',
    pause: 'توقف',
    reset: 'از نو',
    timeLeft: 'زمان باقی‌مانده',
    sessions: (/** @type {number} */ count) =>
      count === 0
        ? 'امروز هنوز جلسهٔ تمرکزی نبوده'
        : `${count.toLocaleString('fa')} جلسهٔ تمرکز امروز`,
    workDone: 'جلسهٔ تمرکز تمام شد. وقت استراحت است.',
    breakDone: 'استراحت تمام شد. آمادهٔ تمرکز دوباره.',
  },
};

/** A soft two-note chime, made on the spot: a plugin cannot load a sound file from anywhere. */
function chime(/** @type {AudioContext} */ audio) {
  const now = audio.currentTime;
  for (const [index, frequency] of [660, 880].entries()) {
    const tone = audio.createOscillator();
    const volume = audio.createGain();
    tone.type = 'sine';
    tone.frequency.value = frequency;
    const at = now + index * 0.22;
    volume.gain.setValueAtTime(0, at);
    volume.gain.linearRampToValueAtTime(0.12, at + 0.02);
    volume.gain.exponentialRampToValueAtTime(0.001, at + 0.9);
    tone.connect(volume).connect(audio.destination);
    tone.start(at);
    tone.stop(at + 1);
  }
}

/** @type {AtriaPlugin} */
export default {
  async activate(atria) {
    const language = /** @type {keyof typeof TEXTS} */ (atria.language.split('-')[0]);
    const texts = TEXTS[language] ?? TEXTS.en;
    const two = new Intl.NumberFormat(atria.language, { minimumIntegerDigits: 2 });
    const root = atria.ui.registerWidget();
    const style = document.createElement('style');
    style.textContent = STYLE;
    document.head.append(style);

    root.innerHTML = `
      <div class="modes" role="group" aria-label="${texts.modes}">
        ${MODES.map((mode) => `<button type="button" data-mode="${mode}">${texts[mode]}</button>`).join('')}
      </div>
      <div class="time" role="timer" aria-label="${texts.timeLeft}"></div>
      <div class="actions">
        <button type="button" class="primary toggle"></button>
        <button type="button" class="reset">${texts.reset}</button>
      </div>
      <p class="sessions"></p>
      <p class="visually-hidden announce" role="status"></p>`;
    const $ = (/** @type {string} */ selector) =>
      /** @type {HTMLElement} */ (root.querySelector(selector));
    const time = $('.time');
    const toggle = $('.toggle');
    const modes = $('.modes');
    let moving = 0;

    let state = asState(await atria.storage.get('timer'));
    const lengths = () => lengthsFrom(atria.settings.get());
    /** Made on the first click, as browsers allow sound only after one. */
    /** @type {AudioContext | null} */
    let audio = null;

    const format = (/** @type {number} */ ms) => {
      const seconds = Math.ceil(ms / 1000);
      return `${two.format(Math.floor(seconds / 60))}:${two.format(seconds % 60)}`;
    };

    /** The mark covers the chosen mode, measured inside the 2px padding of the group. */
    function placeMark() {
      const chosen = /** @type {HTMLElement} */ (root.querySelector(`[data-mode="${state.mode}"]`));
      const end = modes.clientWidth - chosen.offsetLeft - chosen.offsetWidth - 2;
      modes.style.setProperty('--mark-start', `${chosen.offsetLeft - 2}px`);
      modes.style.setProperty('--mark-end', `${end}px`);
    }
    // The widget gets its width after it first draws, and the buttons change with the language.
    new ResizeObserver(placeMark).observe(modes);

    function render() {
      const now = Date.now();
      const left = remaining(state, lengths(), now);
      const shown = format(left);
      if (time.textContent !== shown) time.textContent = shown;
      for (const button of root.querySelectorAll('[data-mode]')) {
        button.setAttribute(
          'aria-pressed',
          String(button.getAttribute('data-mode') === state.mode),
        );
      }
      placeMark();
      toggle.textContent =
        state.endsAt !== null ? texts.pause : state.left !== null ? texts.resume : texts.start;
      $('.sessions').textContent = texts.sessions(sessionsToday(state, now));
    }

    /** @param {State} next */
    async function save(next) {
      state = next;
      render();
      await atria.storage.set('timer', next);
    }

    /** When the end has passed: on to the next interval, saying so. */
    function check() {
      if (state.endsAt === null || state.endsAt > Date.now()) return;
      const ended = state.endsAt;
      const wasWork = state.mode === 'work';
      void save(finish(state, lengths()));
      announce(wasWork, ended);
    }

    /**
     * Says that an interval ended, with the chime if it just ended and this tab is in view.
     * @param {boolean} wasWork
     * @param {number} ended
     */
    function announce(wasWork, ended) {
      $('.announce').textContent = wasWork ? texts.workDone : texts.breakDone;
      // Not for an end long past, such as when a tab is opened the next morning.
      const fresh = Date.now() - ended < 5000;
      if (fresh && atria.settings.get().sound !== false && !document.hidden) {
        // After a reload there was no click here yet; the browser may then keep it silent.
        audio ??= new AudioContext();
        void audio.resume().then(() => chime(/** @type {AudioContext} */ (audio)));
      }
    }

    toggle.addEventListener('click', () => {
      audio ??= new AudioContext();
      void audio.resume();
      const now = Date.now();
      void save(state.endsAt !== null ? pause(state, now) : start(state, lengths(), now));
    });
    $('.reset').addEventListener('click', () => {
      // The time fades into the full length, as for another mode.
      const now = Date.now();
      if (moves() && remaining(state, lengths(), now) !== remaining(reset(state), lengths(), now)) {
        const { duration, easing } = timing();
        time.animate([{ opacity: 0 }, {}], { duration: duration * APPEAR, easing });
      }
      void save(reset(state));
    });
    for (const button of root.querySelectorAll('[data-mode]')) {
      button.addEventListener('click', () => {
        const mode = /** @type {Mode} */ (button.getAttribute('data-mode'));
        // Only a choice made here moves the mark and fades in the new time.
        if (mode !== state.mode && moves()) {
          const { duration, easing } = timing();
          modes.dataset.moving = '';
          clearTimeout(moving);
          moving = window.setTimeout(() => delete modes.dataset.moving, duration * 2);
          time.animate([{ opacity: 0 }, {}], { duration: duration * APPEAR, easing });
        }
        void save(choose(state, mode, Date.now()));
      });
    }

    // Another tab started, paused or finished the timer.
    atria.on('storage', ({ key, value }) => {
      if (key !== 'timer') return;
      const before = state;
      state = asState(value);
      if (endedElsewhere(before, state, lengths(), Date.now())) {
        announce(before.mode === 'work', /** @type {number} */ (before.endsAt));
      }
      render();
    });
    atria.on('settings', render);

    check();
    render();
    setInterval(() => {
      check();
      render();
    }, 250);
  },
};

/** How much longer appearing takes than a change of state. */
const APPEAR = 1.5;

/** Whether things may move: not when the system asks for reduced motion. */
const moves = () => !matchMedia('(prefers-reduced-motion: reduce)').matches;

/** The page's duration and curve for a change of state, which plugins get as variables. */
function timing() {
  const style = getComputedStyle(document.documentElement);
  const value = style.getPropertyValue('--atria-duration').trim();
  const duration = value.endsWith('ms') ? parseFloat(value) : parseFloat(value) * 1000;
  const easing = style.getPropertyValue('--atria-ease').trim() || 'ease-out';
  return { duration: Number.isFinite(duration) ? duration : 160, easing };
}
