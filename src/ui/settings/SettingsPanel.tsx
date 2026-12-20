import type { TargetedKeyboardEvent } from 'preact';
import { useLayoutEffect, useRef, useState } from 'preact/hooks';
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
type Tab = (typeof TABS)[number];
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
  onClose: () => void;
}

/** A modal dialog without a backdrop, so every change is visible on the page behind it. */
export function SettingsPanel({ settings, onChange, plugins, pluginStatus, onClose }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [tab, setTab] = useState<(typeof TABS)[number]>('appearance');
  useLayoutEffect(() => dialog.current?.showModal(), []);

  return (
    <dialog
      ref={dialog}
      class="panel"
      aria-label={t('settings')}
      onClose={onClose}
      onClick={(event) => {
        if (event.target === dialog.current) dialog.current?.close();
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
          {tab === 'appearance' && <AppearanceTab settings={settings} onChange={onChange} />}
          {tab === 'search' && <SearchTab search={settings.search} onChange={onChange} />}
          {tab === 'plugins' && <PluginsTab plugins={plugins} status={pluginStatus} />}
          {tab === 'backup' && <BackupTab />}
        </div>
      </div>
    </dialog>
  );
}
