import type { Ref } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import { ENGINES } from '../core/engines.ts';
import { t } from '../core/i18n.ts';
import { submitSearch } from '../core/navigate.ts';
import type { Settings } from '../core/settings.ts';
import { ArrowIcon } from './icons.tsx';

interface Props {
  inputRef: Ref<HTMLInputElement>;
  /** Null until settings are loaded. The field already accepts typing. */
  search: Settings['search'] | null;
}

export function SearchBar({ inputRef, search }: Props) {
  const [text, setText] = useState('');
  const [error, setError] = useState('');
  const ringed = useKeyboardArrival();

  // Takes the text from the field, because `text` is only current after the next render.
  const submit = async (value: string, newTab: boolean) => {
    if (!search) return;
    setError('');
    try {
      await submitSearch(value, search, newTab);
    } catch (cause) {
      console.error(cause);
      setError(t('search.failed'));
    }
  };

  const engine = search && ENGINES[search.engine].name;
  const placeholder = engine ? t('search.placeholderNamed', { engine }) : t('search.placeholder');

  return (
    <form
      class="search"
      data-ring={ringed.shown}
      role="search"
      onSubmit={(event) => {
        event.preventDefault();
        void submit(String(new FormData(event.currentTarget).get('text')), false);
      }}
    >
      <input
        ref={inputRef}
        class="search-input"
        type="text"
        name="text"
        // An empty field with "auto" would always start on the left.
        dir={text ? 'auto' : undefined}
        value={text}
        placeholder={placeholder}
        aria-label={placeholder}
        autofocus
        autocomplete="off"
        autocapitalize="off"
        spellcheck={false}
        enterkeyhint="go"
        onFocus={ringed.onFocus}
        onBlur={ringed.onBlur}
        onInput={(event) => setText(event.currentTarget.value)}
        onKeyDown={(event) => {
          // While an input method composes text, Enter and Escape accept or cancel its suggestion.
          if (event.isComposing) return;
          if (event.key === 'Enter' && (event.ctrlKey || event.metaKey || event.altKey)) {
            event.preventDefault();
            void submit(event.currentTarget.value, true);
          }
          if (event.key === 'Escape') setText('');
        }}
      />
      {/* Hidden, never disabled: a disabled button would also stop Enter from working. */}
      <button
        type="submit"
        class="search-submit"
        aria-label={t('search.go')}
        data-empty={!text.trim()}
      >
        <ArrowIcon />
      </button>
      {error && (
        <p class="search-error" role="alert">
          {error}
        </p>
      )}
    </form>
  );
}

/**
 * Whether the field was reached on purpose with the keyboard, with Tab or "/", and so shows the
 * focus ring. A text field always matches :focus-visible, also when the page puts the focus there
 * itself or a letter typed anywhere goes into it, and then the ring would only distract.
 */
function useKeyboardArrival() {
  const [shown, setShown] = useState(false);
  const moving = useRef(false);
  useEffect(() => {
    // Before the page's own handler for "/", which moves the focus while the key is down.
    const onKeyDown = (event: KeyboardEvent) => {
      moving.current = event.key === 'Tab' || event.key === '/';
    };
    const onPointerDown = () => {
      moving.current = false;
    };
    document.addEventListener('keydown', onKeyDown, true);
    document.addEventListener('pointerdown', onPointerDown, true);
    return () => {
      document.removeEventListener('keydown', onKeyDown, true);
      document.removeEventListener('pointerdown', onPointerDown, true);
    };
  }, []);
  return {
    shown,
    onFocus: () => setShown(moving.current),
    onBlur: () => setShown(false),
  };
}
