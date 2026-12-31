import { isDebug } from '../core/debug.ts';
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';
import { markFirstRun } from '../core/first-run.ts';
import { setLanguage, t } from '../core/i18n.ts';
import { SkyDebug } from './SkyDebug.tsx';
import { Arrange } from './Arrange.tsx';
import { Background } from './Background.tsx';
import { usePaint, usePlugins, useSettings } from './hooks.ts';
import { SearchBar } from './SearchBar.tsx';
import { SettingsPanel, type Tab } from './settings/SettingsPanel.tsx';
import { SettingsIcon } from './icons.tsx';
import { Welcome } from './Welcome.tsx';
import { WhatsNew } from './WhatsNew.tsx';
import { currentVersion, newsFor } from '../core/news.ts';
import { WidgetMenu } from './WidgetMenu.tsx';
import { ONE_COLUMN, PageLayout } from './page-layout.ts';

interface OpenMenu {
  id: string;
  button: HTMLElement;
}

export function App() {
  const [settings, changeSettings] = useSettings();
  // Before anything below renders, so that all of it is in one language.
  if (settings) setLanguage(settings.language);
  const [menu, setMenu] = useState<OpenMenu | null>(null);
  // The same button again closes the menu.
  const toggleMenu = useCallback(
    (id: string, button: HTMLElement) =>
      setMenu((current) => (current?.id === id ? null : { id, button })),
    [],
  );
  const { installed, status, repaint } = usePlugins(settings?.language, toggleMenu);
  const [panelOpen, setPanelOpen] = useState<Tab | false>(false);
  const [arranging, setArranging] = useState(false);
  /** The plugin whose widget menu led to the settings or to arranging. */
  const [fromWidget, setFromWidget] = useState<string | undefined>();
  const searchInput = useRef<HTMLInputElement>(null);
  const hadPanelOpen = useRef(false);
  const wasArranging = useRef(false);
  /** The Settings button, when it was used from the keyboard: closing goes back there. */
  const returnTo = useRef<HTMLElement | null>(null);
  const page = useRef<HTMLElement>(null);
  const layout = useRef<PageLayout>(null);
  const menuPlugin = menu && installed.find(({ id }) => id === menu.id);
  useEffect(() => {
    if (menu && !menuPlugin) setMenu(null);
  }, [menu, menuPlugin]);
  /** Back to the widget's menu button, which may belong to a newer frame by now. */
  const focusWidget = (id: string | undefined) => {
    const button = id && document.querySelector<HTMLElement>(`[data-widget-menu="${id}"]`);
    if (!button) return false;
    button.focus();
    return true;
  };
  usePaint(settings, repaint);
  useTypeToSearch(searchInput);
  const welcome = settings?.welcome === true;
  const closeWelcome = useCallback(
    () => void changeSettings((current) => ({ ...current, welcome: false })),
    [changeSettings],
  );
  // Until this answers, empty storage reads as an update from an old version.
  const [firstRun, setFirstRun] = useState<boolean | null>(null);
  useEffect(() => void markFirstRun().then(setFirstRun, console.error), []);
  const news =
    settings && firstRun === false && !welcome
      ? newsFor(settings.seenVersion, currentVersion())
      : null;
  const closeNews = useCallback(
    () => void changeSettings((current) => ({ ...current, seenVersion: currentVersion() })),
    [changeSettings],
  );
  useEffect(() => {
    if (!news) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !document.querySelector('dialog[open]')) closeNews();
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [news, closeNews]);
  // Once there is a plugin, the page is no longer new, in this tab or another.
  useEffect(() => {
    if (welcome && installed.length > 0) closeWelcome();
  }, [welcome, installed.length, closeWelcome]);
  useEffect(() => {
    if (!welcome) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !document.querySelector('dialog[open]')) closeWelcome();
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [welcome, closeWelcome]);

  // Before the first paint, so a small window never shows the wide layout first.
  useLayoutEffect(() => {
    const current = new PageLayout(page.current!);
    layout.current = current;
    return () => current.stop();
  }, []);
  useLayoutEffect(() => {
    if (layout.current) layout.current.arranging = arranging;
  }, [arranging]);

  // Opened with the keyboard, the panel gives the focus back to the Settings button, so the next Tab
  // goes on from there. Opened with a click, the focus goes to the search bar, so typing searches.
  // Layout timing moves it before the closed panel can be observed.
  useLayoutEffect(() => {
    if (panelOpen) {
      hadPanelOpen.current = true;
      return;
    }
    if (!hadPanelOpen.current) return;
    hadPanelOpen.current = false;
    // Unless the user already put the focus somewhere else, such as into a widget.
    const active = document.activeElement;
    const restored =
      !active || active === document.body || active.matches('.settings-button, [data-widget-menu]');
    // On to arranging, which comes back here when it closes.
    if (restored && !arranging && !focusWidget(fromWidget)) {
      if (returnTo.current) returnTo.current.focus();
      else searchInput.current?.focus();
    }
    if (!arranging) returnTo.current = null;
    setFromWidget(undefined);
  }, [panelOpen]);

  useLayoutEffect(() => {
    if (arranging) {
      wasArranging.current = true;
      return;
    }
    if (!wasArranging.current) return;
    wasArranging.current = false;
    if (!focusWidget(fromWidget)) returnTo.current?.focus();
    returnTo.current = null;
    setFromWidget(undefined);
  }, [arranging]);

  return (
    <>
      {settings && <Background settings={settings.background} />}
      {isDebug() && settings?.background.kind === 'default' && <SkyDebug />}
      <main class="page" ref={page}>
        {/* For moving around by headings with a screen reader. Each widget has its own below it. */}
        <h1 class="visually-hidden">{t('page.title')}</h1>
        <div class="slot slot-top-left" data-slot="top-left" />
        <div class="slot slot-top-right" data-slot="top-right" />
        <div class="slot slot-above" data-slot="above-search" />
        <SearchBar inputRef={searchInput} search={settings?.search ?? null} />
        <div class="slot slot-below" data-slot="below-search" />
        {welcome && !arranging && !panelOpen && (
          <Welcome
            onClose={closeWelcome}
            onChoosePlugins={() => {
              closeWelcome();
              setPanelOpen('plugins');
            }}
          />
        )}
        <div class="slot slot-free" data-slot="free" />
        <div class="slot slot-bottom-left" data-slot="bottom-left" />
        <div class="slot slot-bottom-right" data-slot="bottom-right" />
      </main>
      {news && !arranging && !panelOpen && <WhatsNew version={news} onClose={closeNews} />}
      <button
        type="button"
        class="settings-button"
        data-quiet={settings?.interface.quietSettingsButton}
        aria-label={t('settings')}
        title={t('settings')}
        onClick={(event) => {
          // Reached with Tab, the button shows its focus ring; clicked, it does not.
          const button = event.currentTarget;
          returnTo.current = button.matches(':focus-visible') ? button : null;
          setFromWidget(undefined);
          setPanelOpen('appearance');
        }}
      >
        <SettingsIcon />
      </button>
      {panelOpen && settings && (
        <SettingsPanel
          settings={settings}
          onChange={changeSettings}
          plugins={installed}
          pluginStatus={status}
          onArrange={() => {
            setPanelOpen(false);
            setArranging(true);
          }}
          onClose={() => setPanelOpen(false)}
          tab={panelOpen}
          plugin={fromWidget}
        />
      )}
      {arranging && (
        <Arrange plugins={installed} selected={fromWidget} onClose={() => setArranging(false)} />
      )}
      {menu && menuPlugin && (
        <WidgetMenu
          key={menu.id}
          plugin={menuPlugin}
          button={menu.button}
          onOptions={() => {
            setMenu(null);
            setFromWidget(menu.id);
            setPanelOpen('plugins');
          }}
          onMove={
            matchMedia(ONE_COLUMN).matches
              ? null
              : () => {
                  setMenu(null);
                  setFromWidget(menu.id);
                  setArranging(true);
                }
          }
          onClose={() => setMenu(null)}
        />
      )}
    </>
  );
}

/** Typing anywhere on the page goes to the search bar; "/" only moves the focus there. */
function useTypeToSearch(input: { current: HTMLInputElement | null }): void {
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.ctrlKey || event.metaKey || event.altKey || event.key.length !== 1) return;
      if (document.activeElement !== document.body || document.querySelector('dialog[open]'))
        return;
      if (event.key === '/') event.preventDefault();
      input.current?.focus();
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [input]);
}
