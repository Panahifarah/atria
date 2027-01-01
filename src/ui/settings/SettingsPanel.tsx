import type { TargetedKeyboardEvent } from 'preact';
import { useCallback, useLayoutEffect, useRef, useState } from 'preact/hooks';
import { t } from '../../core/i18n.ts';
import type { Settings } from '../../core/settings.ts';
import type { InstalledPlugin } from '../../plugins/registry.ts';
import type { PluginStatus } from '../../plugins/runtime.ts';
import type { ChangeSettings } from '../hooks.ts';
import { CloseIcon } from '../icons.tsx';
import { AppearanceTab } from './AppearanceTab.tsx';
import { BackupTab } from './BackupTab.tsx';
import { PluginsTab } from './PluginsTab.tsx';
import { SearchTab } from './SearchTab.tsx';

const TABS = ['appearance', 'search', 'plugins', 'backup'] as const;
export type Tab = (typeof TABS)[number];
/** There is only ever one settings panel. */
const PANEL_ID = 'settings-section';
const tabId = (tab: Tab) => `settings-tab-${tab}`;

/** The sections as a tab list. Arrow keys, Home and End move between them and show each one. */
function Tabs({ selected, onSelect }: { selected: Tab; onSelect: (tab: Tab) => void }) {
  const onKeyDown = (event: TargetedKeyboardEvent<HTMLDivElement>) => {
    // With a modifier held the keys belong to the browser, such as Alt+Left for Back.
    if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    const last = TABS.length - 1;
    const index = TABS.indexOf(selected);
    // Left and right follow the direction of the text, as the order of the tabs does.
    const rtl = getComputedStyle(event.currentTarget).direction === 'rtl';
    const forward = rtl ? 'ArrowLeft' : 'ArrowRight';
    const backward = rtl ? 'ArrowRight' : 'ArrowLeft';
    const next =
      event.key === forward
        ? (index + 1) % TABS.length
        : event.key === backward
          ? (index + last) % TABS.length
          : event.key === 'Home'
            ? 0
            : event.key === 'End'
              ? last
              : null;
    if (next === null) return;
    event.preventDefault();
    onSelect(TABS[next]!);
    document.getElementById(tabId(TABS[next]!))?.focus();
  };

  return (
    <div class="tabs" role="tablist" aria-label={t('settings.sections')} onKeyDown={onKeyDown}>
      {TABS.map((name) => {
        const label = t(`tab.${name}`);
        return (
          <button
            key={name}
            type="button"
            role="tab"
            id={tabId(name)}
            aria-selected={name === selected}
            aria-controls={PANEL_ID}
            tabIndex={name === selected ? 0 : -1}
            data-label={label}
            onClick={() => onSelect(name)}
          >
            {label}
          </button>
        );
      })}
    </div>
  );
}

interface Props {
  settings: Settings;
  onChange: ChangeSettings;
  plugins: InstalledPlugin[];
  pluginStatus: Record<string, PluginStatus>;
  onArrange: () => void;
  onClose: () => void;
  /** The section to open with. */
  tab?: Tab;
  /** A plugin whose options to open in the plugins section. */
  plugin?: string | undefined;
}

/** A modal dialog without a backdrop, so every change is visible on the page behind it. */
export function SettingsPanel(props: Props) {
  const { settings, onChange, plugins, pluginStatus, onArrange, onClose } = props;
  const dialog = useRef<HTMLDialogElement>(null);
  const [tab, setTab] = useState<Tab>(props.tab ?? 'appearance');
  const [opened, setOpened] = useState(props.plugin);
  const openPlugin = (id?: string) => {
    setOpened(id);
    setTab('plugins');
    // The link goes away with its section, so the focus moves to the tab it led to.
    document.getElementById(tabId('plugins'))?.focus();
  };
  /** Whether the button of the current click went down beside the panel. */
  const pressedBeside = useRef(false);
  useLayoutEffect(() => dialog.current?.showModal(), []);
  const restoreFocus = useCallback(() => document.getElementById(tabId(tab))?.focus(), [tab]);

  return (
    <dialog
      ref={dialog}
      class="panel"
      aria-label={t('settings')}
      onClose={onClose}
      onPointerDown={(event) => (pressedBeside.current = isBeside(event))}
      onClick={(event) => {
        if (pressedBeside.current && isBeside(event)) dialog.current?.close();
      }}
    >
      <div class="panel-body">
        <header class="panel-header">
          <Tabs selected={tab} onSelect={setTab} />
          <button
            type="button"
            class="icon-button"
            aria-label={t('settings.close')}
            onClick={() => dialog.current?.close()}
          >
            <CloseIcon />
          </button>
        </header>
        <div role="tabpanel" id={PANEL_ID} aria-labelledby={tabId(tab)}>
          {tab === 'appearance' && (
            <AppearanceTab
              settings={settings}
              onChange={onChange}
              plugins={plugins}
              onOpenPlugin={openPlugin}
            />
          )}
          {tab === 'search' && <SearchTab search={settings.search} onChange={onChange} />}
          {tab === 'plugins' && (
            <PluginsTab
              plugins={plugins}
              status={pluginStatus}
              onArrange={onArrange}
              onRestoreFocus={restoreFocus}
              opened={opened}
            />
          )}
          {tab === 'backup' && (
            <BackupTab
              settings={settings}
              plugins={plugins}
              status={pluginStatus}
              onRestoreFocus={restoreFocus}
            />
          )}
        </div>
      </div>
    </dialog>
  );
}

/**
 * True for a pointer on the page beside the panel, where the invisible backdrop is. The dialog is
 * also the target of a click on the empty end of a short section, and of a click that began in a
 * field and ended beside the panel, as when selecting text. Neither of those closes it.
 */
function isBeside({ target, currentTarget, clientX, clientY }: MouseEvent): boolean {
  if (target !== currentTarget || !(currentTarget instanceof HTMLElement)) return false;
  const { left, right, top, bottom } = currentTarget.getBoundingClientRect();
  return clientX < left || clientX >= right || clientY < top || clientY >= bottom;
}
