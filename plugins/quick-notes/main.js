// @ts-check
/** @import { AtriaPlugin } from '../../src/plugin-api/types.ts' */

const STYLE = `
  #root { padding: 3px; }
  textarea {
    display: block; width: 100%; min-height: 96px; max-height: 320px; padding: 12px 14px;
    field-sizing: content; resize: none; border: 0; border-radius: var(--atria-radius);
    background: var(--atria-surface);
  }
  textarea::placeholder { color: var(--atria-ink-soft); opacity: 1; }
  :root[data-compact='true'] textarea { min-height: 44px; max-height: 64px; padding: 10px 12px; }
  p { margin: 6px 14px 0; }
  /* In high contrast the field has no background of its own, so it needs an edge. */
  @media (forced-colors: active) { textarea { border: 1px solid CanvasText; } }
`;
const TEXTS = {
  en: { label: 'Quick note', placeholder: 'Write a note', failed: 'Not saved.' },
  fa: { label: 'یادداشت سریع', placeholder: 'یادداشتی بنویسید', failed: 'ذخیره نشد.' },
};

/** Writes any unsaved text right away. */
let flush = async () => {};

/** @type {AtriaPlugin} */
export default {
  async activate(atria) {
    const language = /** @type {keyof typeof TEXTS} */ (atria.language.split('-')[0]);
    const texts = TEXTS[language] ?? TEXTS.en;
    const root = atria.ui.registerWidget();
    const style = document.createElement('style');
    style.textContent = STYLE;
    document.head.append(style);

    const field = document.createElement('textarea');
    field.placeholder = texts.placeholder;
    field.setAttribute('aria-label', texts.label);
    // An empty field with "auto" would always start on the left.
    const follow = () => (field.dir = field.value ? 'auto' : '');
    field.value = String((await atria.storage.get('note')) ?? '');
    follow();
    const problem = document.createElement('p');
    problem.setAttribute('role', 'alert');
    root.append(field);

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
            const value = field.value;
            try {
              await atria.storage.set('note', value);
              problem.remove();
              if (field.value === value) unsaved = false;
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
    flush = () => {
      if (writing) return writing;
      if (unsaved) return save();
      return Promise.resolve();
    };
    field.addEventListener('input', () => {
      follow();
      void save();
    });
    field.addEventListener('blur', flush);
    document.addEventListener('visibilitychange', flush);
    window.addEventListener('pagehide', flush);

    // Follow edits from other tabs, but never replace text while it is being written.
    atria.on('storage', ({ key, value }) => {
      if (key !== 'note' || document.hasFocus()) return;
      field.value = String(value ?? '');
      follow();
    });
  },

  deactivate: () => flush(),
};
