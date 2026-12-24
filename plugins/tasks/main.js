// @ts-check
/** @import { AtriaPlugin } from '../../src/plugin-api/types.ts' */

/** @typedef {{ id: string, text: string, done: boolean }} Task */

/** Long enough for any task, short enough that hundreds stay far below 1 MB. */
export const TEXT_LIMIT = 300;

const STYLE = `
  #root { position: relative; padding: 3px; }
  [hidden] { display: none !important; }
  form input, li, .leaving {
    border-radius: var(--atria-radius);
    background: var(--atria-surface);
  }
  form input {
    display: block; width: 100%; height: 44px; padding: 0 14px; border: 0;
  }
  /* In high contrast the field has no background of its own, so it needs an edge. */
  @media (forced-colors: active) { form input { border: 1px solid CanvasText; } }
  ::placeholder { color: var(--atria-ink-soft); opacity: 1; }
  /* The column fits the widget: a task's field would hold it at about 280px, wider than a phone. */
  ul {
    display: grid; grid-template-columns: minmax(0, 1fr); gap: 4px; margin: 4px 0 0; padding: 0;
    list-style: none;
  }
  li, .leaving {
    display: flex; align-items: center; gap: 2px; min-height: 40px; padding-inline: 2px 4px;
    touch-action: none;
  }
  /* The others make room for a task that is dragged. */
  li { transition: translate var(--atria-duration) var(--atria-ease); }
  /* A removed task, fading out where it was. */
  .leaving { position: absolute; margin: 0; pointer-events: none; }
  li.dragged { position: relative; z-index: 1; transition: none; box-shadow: 0 8px 20px -10px rgb(20 14 50 / 0.5); }
  :is(li, .leaving) input[type=checkbox] { flex: none; width: 18px; height: 18px; margin: 0 6px; accent-color: var(--atria-accent); }
  :is(li, .leaving) input[type=text] {
    flex: 1; min-width: 0; height: 32px; padding: 0 4px; border: 0;
    border-radius: var(--atria-radius-inner); background: none;
  }
  :is(li, .leaving).done input[type=text] { color: var(--atria-ink-soft); text-decoration: line-through; }
  button {
    display: grid; place-items: center; flex: none; padding: 0; border: 0;
    border-radius: var(--atria-radius-inner); background: none; color: var(--atria-ink-soft);
  }
  button:hover { color: var(--atria-ink); }
  .handle { width: 20px; height: 32px; cursor: grab; }
  .remove { width: 28px; height: 28px; opacity: 0; transition: opacity var(--atria-duration) var(--atria-ease); }
  li:is(:hover, :focus-within) .remove { opacity: 1; }
  .clear { margin: 6px 0 0; margin-inline-start: auto; padding: 4px 8px; text-decoration: underline; text-underline-offset: 3px; }
  p { margin: 6px 14px 0; }
  /* At the top, so that it never adds to the height that the frame follows. */
  .visually-hidden {
    position: absolute; top: 0; width: 1px; height: 1px; margin: 0; overflow: hidden;
    clip-path: inset(50%);
  }
  .summary { margin: 6px 14px 2px; color: var(--atria-ink-soft); font-size: 13px; }
  :root[data-compact='true'] ul,
  :root[data-compact='true'] .clear { display: none; }
  :root:not([data-compact='true']) .summary { display: none; }
`;

const GRIP =
  '<svg width="10" height="16" viewBox="0 0 10 16" fill="currentColor" aria-hidden="true">' +
  '<circle cx="2" cy="2" r="1.4"/><circle cx="8" cy="2" r="1.4"/><circle cx="2" cy="8" r="1.4"/>' +
  '<circle cx="8" cy="8" r="1.4"/><circle cx="2" cy="14" r="1.4"/><circle cx="8" cy="14" r="1.4"/></svg>';
const CROSS =
  '<svg width="16" height="16" viewBox="0 0 20 20" fill="none" stroke="currentColor" ' +
  'stroke-width="1.5" stroke-linecap="round" aria-hidden="true"><path d="M6 6l8 8M14 6l-8 8"/></svg>';

const TEXTS = {
  en: {
    list: 'Tasks',
    add: 'Add a task',
    text: 'Task',
    done: 'Done: {task}',
    move: 'Move {task}',
    moved: '{task}: {place} of {count}.',
    remove: 'Remove {task}',
    clear: 'Clear done tasks ({count})',
    open: (/** @type {number} */ count) =>
      count === 0 ? 'No open tasks' : count === 1 ? '1 open task' : `${count} open tasks`,
    failed: 'Not saved.',
  },
  fa: {
    list: 'کارها',
    add: 'کاری اضافه کنید',
    text: 'کار',
    done: 'انجام شد: {task}',
    move: 'جابه‌جایی {task}',
    moved: '{task}: {place} از {count}.',
    remove: 'حذف {task}',
    clear: 'پاک کردن کارهای انجام‌شده ({count})',
    open: (/** @type {number} */ count) =>
      count === 0 ? 'کار بازی نمانده' : `${count.toLocaleString('fa')} کار باز`,
    failed: 'ذخیره نشد.',
  },
};

/** What was stored, as a list of tasks. Anything damaged is left out. */
export function asTasks(/** @type {unknown} */ value) {
  if (!Array.isArray(value)) return [];
  /** @type {Task[]} */
  const tasks = [];
  const ids = new Set();
  for (const item of value) {
    if (typeof item !== 'object' || item === null) continue;
    const { id, text, done } = /** @type {Record<string, unknown>} */ (item);
    if (typeof id !== 'string' || typeof text !== 'string' || ids.has(id)) continue;
    ids.add(id);
    tasks.push({ id, text: text.slice(0, TEXT_LIMIT), done: done === true });
  }
  return ordered(tasks);
}

/** Open tasks first, then the done ones, each in their own order. */
export const ordered = (/** @type {Task[]} */ tasks) =>
  tasks.filter(({ done }) => !done).concat(tasks.filter(({ done }) => done));

/** A new task goes after the open ones, above everything that is done. */
export function addTask(/** @type {Task[]} */ tasks, /** @type {string} */ text, id = newId()) {
  const trimmed = text.trim().slice(0, TEXT_LIMIT);
  if (!trimmed) return tasks;
  return ordered([...tasks, { id, text: trimmed, done: false }]);
}

/** Ticked, a task goes to the end; ticked off again, to the end of the open ones. */
export function setDone(/** @type {Task[]} */ tasks, /** @type {string} */ id, done = true) {
  const task = tasks.find((each) => each.id === id);
  if (!task || task.done === done) return tasks;
  return ordered([...tasks.filter((each) => each !== task), { ...task, done }]);
}

export const setText = (
  /** @type {Task[]} */ tasks,
  /** @type {string} */ id,
  /** @type {string} */ text,
) => tasks.map((task) => (task.id === id ? { ...task, text: text.slice(0, TEXT_LIMIT) } : task));

export const removeTask = (/** @type {Task[]} */ tasks, /** @type {string} */ id) =>
  tasks.filter((task) => task.id !== id);

export const clearDone = (/** @type {Task[]} */ tasks) => tasks.filter(({ done }) => !done);

/** Moves a task to another place among those that are done or not, as it is. */
export function moveTask(
  /** @type {Task[]} */ tasks,
  /** @type {string} */ id,
  /** @type {number} */ to,
) {
  const task = tasks.find((each) => each.id === id);
  if (!task) return tasks;
  const group = tasks.filter(({ done }) => done === task.done);
  const place = Math.min(Math.max(to, 0), group.length - 1);
  const others = group.filter((each) => each !== task);
  others.splice(place, 0, task);
  const open = task.done ? tasks.filter(({ done }) => !done) : others;
  return open.concat(task.done ? others : tasks.filter(({ done }) => done));
}

const newId = () => `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;

const fill = (/** @type {string} */ text, /** @type {Record<string, string | number>} */ values) =>
  text.replace(/\{(\w+)\}/g, (_, key) => String(values[key] ?? ''));

/** Writes any unsaved change right away. */
let flush = async () => {};

/** @type {AtriaPlugin} */
export default {
  async activate(atria) {
    const language = /** @type {keyof typeof TEXTS} */ (atria.language.split('-')[0]);
    const texts = TEXTS[language] ?? TEXTS.en;
    const number = new Intl.NumberFormat(atria.language);
    const root = atria.ui.registerWidget();
    const style = document.createElement('style');
    style.textContent = STYLE;
    document.head.append(style);

    let tasks = asTasks(await atria.storage.get('tasks'));
    let dragging = false;

    const form = document.createElement('form');
    const field = document.createElement('input');
    field.type = 'text';
    field.dir = 'auto';
    field.maxLength = TEXT_LIMIT;
    field.placeholder = texts.add;
    field.setAttribute('aria-label', texts.add);
    form.append(field);
    const list = document.createElement('ul');
    list.setAttribute('aria-label', texts.list);
    const clear = document.createElement('button');
    clear.type = 'button';
    clear.className = 'clear';
    const summary = document.createElement('p');
    summary.className = 'summary';
    const status = document.createElement('p');
    status.className = 'visually-hidden';
    status.setAttribute('role', 'status');
    const problem = document.createElement('p');
    problem.setAttribute('role', 'alert');
    root.append(form, summary, list, clear, status);

    // Saving: one write at a time, always of the latest list.
    let queued = false;
    let unsaved = false;
    /** @type {Promise<void> | undefined} */
    let writing;
    const save = () => {
      unsaved = true;
      queued = true;
      writing ??= (async () => {
        try {
          while (queued) {
            queued = false;
            const value = tasks;
            try {
              await atria.storage.set('tasks', value);
              problem.remove();
              if (tasks === value) unsaved = false;
            } catch (error) {
              problem.textContent = `${texts.failed} ${error instanceof Error ? error.message : error}`;
              root.append(problem);
            }
          }
        } finally {
          writing = undefined;
        }
      })();
      return writing;
    };
    flush = () => writing ?? (unsaved ? save() : Promise.resolve());

    /** Changes the list, shows it and saves it. Only a change the user made moves anything. */
    const change = (/** @type {Task[]} */ next) => {
      if (next === tasks) return;
      tasks = next;
      render({ animate: true });
      void save();
    };

    const nameOf = (/** @type {Task} */ task) => task.text || texts.text;

    /**
     * Builds the list again, and gives the focus back to the same part of the same task. Animated,
     * the tasks slide from where they were, new ones fade in and removed ones fade out.
     */
    const render = ({ animate = false } = {}) => {
      const before = animate && moves() ? where() : null;
      const active = /** @type {HTMLElement | null} */ (document.activeElement);
      const focusId = active?.closest('li')?.dataset.id;
      const focusPart = active?.dataset.part;
      const { hideDone } = atria.settings.get();
      const shown = hideDone ? tasks.filter(({ done }) => !done) : tasks;
      list.replaceChildren(...shown.map(item));
      list.hidden = shown.length === 0;
      const done = tasks.filter((task) => task.done).length;
      const open = tasks.length - done;
      summary.textContent = texts.open(open);
      clear.hidden = done === 0;
      clear.textContent = fill(texts.clear, { count: number.format(done) });
      if (focusId && focusPart) {
        const selector = `li[data-id="${CSS.escape(focusId)}"] [data-part="${focusPart}"]`;
        list.querySelector(/** @type {'input'} */ (selector))?.focus();
      }
      if (before) slide(before);
    };

    /** Each task shown, with where it is now. */
    const where = () =>
      new Map(
        [...list.children].map((li) => [
          /** @type {HTMLElement} */ (li).dataset.id ?? '',
          { li: /** @type {HTMLElement} */ (li), rect: li.getBoundingClientRect() },
        ]),
      );

    /** @param {Map<string, { li: HTMLElement, rect: DOMRect }>} before */
    const slide = (before) => {
      const { duration, easing } = timing();
      const shown = new Set();
      for (const li of /** @type {HTMLElement[]} */ ([...list.children])) {
        const id = li.dataset.id ?? '';
        shown.add(id);
        const was = before.get(id);
        if (!was) {
          li.animate([{ opacity: 0, transform: 'translateY(-6px)' }, {}], {
            duration: duration * APPEAR,
            easing,
          });
          continue;
        }
        const by = was.rect.top - li.getBoundingClientRect().top;
        if (Math.abs(by) >= 1) {
          li.animate([{ transform: `translateY(${by}px)` }, {}], { duration, easing });
        }
      }
      const origin = root.getBoundingClientRect();
      for (const [id, { li, rect }] of before) {
        if (shown.has(id) || rect.height === 0) continue;
        // Out of the list, so nothing counts it as a task while it fades.
        const leaving = document.createElement('div');
        leaving.className = `${li.className} leaving`;
        leaving.setAttribute('aria-hidden', 'true');
        leaving.inert = true;
        leaving.append(...li.childNodes);
        Object.assign(leaving.style, {
          top: `${rect.top - origin.top}px`,
          left: `${rect.left - origin.left}px`,
          width: `${rect.width}px`,
          translate: '',
        });
        root.append(leaving);
        leaving
          .animate([{}, { opacity: 0 }], { duration, easing })
          .finished.finally(() => leaving.remove());
      }
    };

    const item = (/** @type {Task} */ task) => {
      const li = document.createElement('li');
      li.dataset.id = task.id;
      li.classList.toggle('done', task.done);

      const handle = document.createElement('button');
      handle.type = 'button';
      handle.className = 'handle';
      handle.dataset.part = 'handle';
      handle.innerHTML = GRIP;
      handle.setAttribute('aria-label', fill(texts.move, { task: nameOf(task) }));
      handle.addEventListener('keydown', (event) => {
        const step = event.key === 'ArrowUp' ? -1 : event.key === 'ArrowDown' ? 1 : 0;
        if (!step || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
        event.preventDefault();
        const group = tasks.filter(({ done }) => done === task.done);
        const place = group.findIndex(({ id }) => id === task.id) + step;
        if (place < 0 || place >= group.length) return;
        change(moveTask(tasks, task.id, place));
        status.textContent = fill(texts.moved, {
          task: nameOf(task),
          place: number.format(place + 1),
          count: number.format(group.length),
        });
      });
      handle.addEventListener('pointerdown', (event) => drag(event, li, task));

      const box = document.createElement('input');
      box.type = 'checkbox';
      box.dataset.part = 'done';
      box.checked = task.done;
      box.setAttribute('aria-label', fill(texts.done, { task: nameOf(task) }));
      box.addEventListener('change', () => change(setDone(tasks, task.id, box.checked)));

      const text = document.createElement('input');
      text.type = 'text';
      text.dir = 'auto';
      text.dataset.part = 'text';
      text.maxLength = TEXT_LIMIT;
      text.value = task.text;
      text.setAttribute('aria-label', texts.text);
      text.addEventListener('input', () => {
        tasks = setText(tasks, task.id, text.value);
        void save();
      });
      // Emptied and left, a task is gone; Enter is done editing. Otherwise only the names change,
      // because building the list again here would lose a click that caused the change.
      text.addEventListener('change', () => {
        if (!text.value.trim()) return change(removeTask(tasks, task.id));
        const named = { task: text.value };
        handle.setAttribute('aria-label', fill(texts.move, named));
        box.setAttribute('aria-label', fill(texts.done, named));
        remove.setAttribute('aria-label', fill(texts.remove, named));
      });
      text.addEventListener('keydown', (event) => {
        if (event.key === 'Enter') text.blur();
      });

      const remove = document.createElement('button');
      remove.type = 'button';
      remove.className = 'remove';
      remove.dataset.part = 'remove';
      remove.innerHTML = CROSS;
      remove.setAttribute('aria-label', fill(texts.remove, { task: nameOf(task) }));
      remove.addEventListener('click', () => {
        // The focus would be lost with the task, so it goes to the next one, or to the field.
        const next = li.nextElementSibling ?? li.previousElementSibling;
        change(removeTask(tasks, task.id));
        const id = /** @type {HTMLElement | null} */ (next)?.dataset.id;
        const selector = `li[data-id="${CSS.escape(id ?? '')}"] .remove`;
        const target = id ? list.querySelector(/** @type {'button'} */ (selector)) : null;
        (target ?? field).focus();
      });

      li.append(handle, box, text, remove);
      return li;
    };

    /** Moves the task with the pointer, among the tasks that are done or not as it is. */
    const drag = (
      /** @type {PointerEvent} */ event,
      /** @type {HTMLLIElement} */ li,
      /** @type {Task} */ task,
    ) => {
      if (event.button !== 0) return;
      const handle = /** @type {HTMLElement} */ (event.currentTarget);
      const items = [...list.children].filter(
        (each) => each.classList.contains('done') === task.done,
      );
      const middles = items.map((each) => {
        const { top, height } = each.getBoundingClientRect();
        return top + height / 2;
      });
      const from = items.indexOf(li);
      const start = event.clientY;
      // How far the others move to make room: the height of the task and the space after it.
      const room = li.getBoundingClientRect().height + parseFloat(getComputedStyle(list).rowGap);
      let to = from;
      dragging = true;
      li.classList.add('dragged');
      const onMove = (/** @type {PointerEvent} */ move) => {
        const offset = move.clientY - start;
        li.style.translate = `0 ${offset}px`;
        const middle = (middles[from] ?? 0) + offset;
        to = middles.filter((each, index) => index !== from && each < middle).length;
        items.forEach((each, index) => {
          if (each === li) return;
          const shift =
            from < to && index > from && index <= to
              ? -room
              : to < from && index >= to && index < from
                ? room
                : 0;
          /** @type {HTMLElement} */ (each).style.translate = shift ? `0 ${shift}px` : '';
        });
      };
      const onEnd = (/** @type {Event} */ end) => {
        handle.removeEventListener('pointermove', onMove);
        for (const name of ENDS) handle.removeEventListener(name, onEnd);
        dragging = false;
        // Built again from where each task is now, the dropped one slides into its place.
        if (end.type === 'pointerup' && to !== from) return change(moveTask(tasks, task.id, to));
        li.classList.remove('dragged');
        for (const each of items) /** @type {HTMLElement} */ (each).style.translate = '';
      };
      handle.setPointerCapture(event.pointerId);
      handle.addEventListener('pointermove', onMove);
      for (const name of ENDS) handle.addEventListener(name, onEnd);
    };

    form.addEventListener('submit', (event) => {
      event.preventDefault();
      change(addTask(tasks, field.value));
      field.value = '';
    });
    clear.addEventListener('click', () => {
      change(clearDone(tasks));
      field.focus();
    });
    document.addEventListener('visibilitychange', flush);
    window.addEventListener('pagehide', flush);

    // Follow changes from other tabs, but not into a task that is being written or dragged.
    atria.on('storage', ({ key, value }) => {
      if (key !== 'tasks' || unsaved || dragging) return;
      if (document.activeElement?.matches('li input[type=text]')) return;
      tasks = asTasks(value);
      render();
    });
    atria.on('settings', () => render());
    render();
  },

  deactivate: () => flush(),
};

const ENDS = ['pointerup', 'pointercancel', 'lostpointercapture'];

/** Something that appears takes longer than a change of state, as on the page: 240 ms to 160. */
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
